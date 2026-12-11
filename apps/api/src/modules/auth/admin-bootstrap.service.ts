import { BadRequestException, ConflictException, ForbiddenException, Injectable, Logger, UnauthorizedException } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { OtpPurpose, UserRole } from "@prisma/client";
import type { Prisma, PrismaClient } from "@prisma/client";
import { PrismaService } from "../../database/prisma.service";
import { auditAuth } from "./auth-audit";
import { isEmailShape, isVerifiablePhone, normalizeEmail, normalizePhoneKey } from "./identity";
import { checkPasswordStrength, hashPasswordArgon2id } from "./password";
import { OtpService } from "./otp.service";

export interface BootstrapInput {
  email: string;
  phone: string;
  password: string;
  name?: string;
  /** OTP code sent to `phone` for purpose ADMIN_LOGIN. */
  phoneOtpCode: string;
}

export interface BootstrapResult {
  created: boolean;
  userId: string;
  email: string;
  superAdmin: boolean;
  message: string;
}

/**
 * One-time production bootstrap for the first Super Admin.
 *
 * Safety shape (see docs/authentication/admin-provisioning.md):
 * - Production only, and only with ALLOW_INITIAL_ADMIN_SEED=true set by the
 *   operator for this single run.
 * - The whole check-and-create runs in one transaction behind a PostgreSQL
 *   advisory lock, so two concurrent runs cannot both create a super admin.
 * - An existing account (customer, seller, admin) is never promoted or reset.
 * - The phone must be proven live with a one-time SMS code before the
 *   account is created, so a typo cannot lock the founder out and a stolen
 *   terminal cannot mint an admin to a number the operator does not own.
 * - The password is hashed with Argon2id and written with an audit row in
 *   the same transaction. There is no HTTP route to this service.
 */
@Injectable()
export class AdminBootstrapService {
  private readonly logger = new Logger(AdminBootstrapService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly config: ConfigService,
    private readonly otp: OtpService,
  ) {}

  private env(name: string): string | undefined {
    const raw = this.config.get<string>(name) ?? process.env[name];
    if (raw === undefined || raw === null) return undefined;
    const trimmed = String(raw).trim();
    return trimmed.length > 0 ? trimmed : undefined;
  }

  private get production(): boolean {
    return (this.env("NODE_ENV") ?? "development") === "production";
  }

  /** Fail closed when the deployment did not explicitly authorize this run. */
  private assertAuthorized(): void {
    if (!this.production) {
      auditAuth(this.logger, "admin.bootstrap", "denied", { reason: "not-production" });
      throw new ForbiddenException(
        "Super admin bootstrap runs only in production. In development use `pnpm admin:create --bootstrap`.",
      );
    }
    if (this.env("ALLOW_INITIAL_ADMIN_SEED") !== "true") {
      auditAuth(this.logger, "admin.bootstrap", "denied", { reason: "production-not-authorized" });
      throw new ForbiddenException(
        "Super admin bootstrap is disabled. Set ALLOW_INITIAL_ADMIN_SEED=true on the server for this one run, then remove it.",
      );
    }
  }

  async bootstrap(input: BootstrapInput): Promise<BootstrapResult> {
    this.assertAuthorized();

    const email = normalizeEmail(input.email);
    if (!isEmailShape(email)) {
      throw new BadRequestException("Enter a valid email address.");
    }
    const phone = normalizePhoneKey(input.phone);
    if (!isVerifiablePhone(phone)) {
      throw new BadRequestException("Enter a valid mobile number that can receive SMS, for example 01712345678.");
    }
    const strength = checkPasswordStrength(input.password, email);
    if (!strength.ok) {
      throw new BadRequestException(strength.message);
    }
    if (!/^\d{6}$/.test(input.phoneOtpCode.trim())) {
      throw new BadRequestException("Enter the 6-digit code sent to your mobile number.");
    }

    // Prove the phone first. `consume` throws for a wrong, expired or
    // replayed code, and burns the attempt, so this cannot be brute-forced.
    // In an unconfigured production deployment (no SMS provider) the request
    // step fails, so the bootstrap fails closed instead of skipping proof.
    try {
      await this.otp.consume(phone, OtpPurpose.ADMIN_LOGIN, input.phoneOtpCode.trim());
    } catch (error) {
      auditAuth(this.logger, "admin.bootstrap", "denied", { reason: "phone-not-verified" });
      throw new BadRequestException(
        error instanceof Error && error.message.includes("not configured") || error instanceof Error && error.message.includes("unavailable")
          ? "SMS verification is not available. Configure the SMS provider (BulkSMSBD) on the server, then try again."
          : "The mobile code is wrong or expired. Request a new code and try again.",
      );
    }

    const passwordHash = await hashPasswordArgon2id(input.password);
    const now = new Date();

    // One transaction, one advisory lock: the "no super admin exists" check
    // and the insert can never interleave with a second bootstrap run.
    return this.prisma.$transaction(async (tx: Prisma.TransactionClient) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(727001)`;

      const existingSuperAdmin = await tx.user.findFirst({
        where: { role: UserRole.ADMIN, isSuperAdmin: true },
        select: { id: true, email: true },
      });
      if (existingSuperAdmin) {
        if (existingSuperAdmin.email?.toLowerCase() === email) {
          auditAuth(this.logger, "admin.bootstrap", "denied", { reason: "already-provisioned" });
          throw new ConflictException(
            "This super admin already exists and bootstrap is now disabled. Sign in with it, or use `pnpm admin:create` to add another administrator.",
          );
        }
        auditAuth(this.logger, "admin.bootstrap", "denied", { reason: "super-admin-exists" });
        throw new ConflictException(
          "A super admin already exists. Bootstrap is disabled. Use `pnpm admin:create` with that account to manage administrators.",
        );
      }

      const byEmail = await tx.user.findUnique({ where: { normalizedEmail: email }, select: { id: true, role: true } });
      const byPhone = await tx.user.findUnique({ where: { normalizedPhone: phone }, select: { id: true, role: true } });
      const clash = byEmail ?? byPhone;
      if (clash) {
        auditAuth(this.logger, "admin.bootstrap", "denied", { reason: "identity-in-use", role: clash.role });
        throw new ConflictException(
          "This email or mobile number already belongs to an account. Bootstrap never promotes an existing account. Use different details, or sign in and use `pnpm admin:create`.",
        );
      }

      const user = await tx.user.create({
        data: {
          email,
          normalizedEmail: email,
          phone,
          normalizedPhone: phone,
          name: input.name?.trim() || "ANAN Founder",
          role: UserRole.ADMIN,
          isSuperAdmin: true,
          isActive: true,
          // The operator proved both identities for this run: the email by
          // controlling the server, the phone by the live SMS code above.
          emailVerifiedAt: now,
          phoneVerifiedAt: now,
          passwordHash,
        },
        select: { id: true },
      });

      await tx.adminAuditLog.create({
        data: {
          actorUserId: user.id,
          action: "ADMIN_PROVISION_BOOTSTRAP",
          targetType: "User",
          targetId: user.id,
          metadata: { email, via: "admin:bootstrap", self: true, superAdmin: true, phoneVerified: true },
        },
      });

      auditAuth(this.logger, "admin.bootstrap", "success", { reason: "created", userId: user.id });
      return {
        created: true,
        userId: user.id,
        email,
        superAdmin: true,
        message:
          "Super admin created. Sign in at /admin/login with this email and password, then complete the mobile code step if asked. Remove ALLOW_INITIAL_ADMIN_SEED from the server now.",
      } satisfies BootstrapResult;
    });
  }

  /**
   * Ask for the bootstrap SMS code. The caller is the operator on the server,
   * never the public internet. The generic answer never reveals whether the
   * number already belongs to an account.
   */
  async requestPhoneCode(phoneInput: string): Promise<{ message: string }> {
    this.assertAuthorized();
    const phone = normalizePhoneKey(phoneInput);
    if (!isVerifiablePhone(phone)) {
      throw new BadRequestException("Enter a valid mobile number that can receive SMS, for example 01712345678.");
    }
    // No super admin yet is the only state where this may send. If one exists,
    // the answer stays generic and nothing is sent.
    const existing = await (this.prisma as unknown as PrismaClient).user.findFirst({
      where: { role: UserRole.ADMIN, isSuperAdmin: true },
      select: { id: true },
    });
    if (existing) {
      auditAuth(this.logger, "admin.bootstrap.code", "denied", { reason: "super-admin-exists" });
      return { message: "If this number can receive messages, a verification code has been sent." };
    }
    await this.otp.request(phone, OtpPurpose.ADMIN_LOGIN);
    return { message: "If this number can receive messages, a verification code has been sent." };
  }
}
