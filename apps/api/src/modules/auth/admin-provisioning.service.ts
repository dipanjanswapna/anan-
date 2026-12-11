import { BadRequestException, ConflictException, ForbiddenException, Injectable, Logger, UnauthorizedException } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { UserRole } from "@prisma/client";
import { PrismaService } from "../../database/prisma.service";
import { auditAuth } from "./auth-audit";
import { checkPasswordStrength, hashPasswordArgon2id, verifyDummyPassword, verifyPassword } from "./password";

export interface ProvisionResult {
  created: boolean;
  userId: string;
  email: string;
  superAdmin: boolean;
  message: string;
}

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

function normalizeEmail(value: string): string {
  return value.trim().toLowerCase();
}

/**
 * Creates administrator accounts.
 *
 * Two paths only:
 * - `provisionInitialAdmin`: the founder bootstrap, driven by environment
 *   values in the seed. Creates the first SUPER_ADMIN and never promotes an
 *   existing customer or vendor.
 * - `createAdmin`: later administrators, created by an authenticated
 *   SUPER_ADMIN through the CLI. Every call writes an AdminAuditLog row.
 *
 * There is no public route that reaches this service, so registration can
 * never mint an administrator.
 */
@Injectable()
export class AdminProvisioningService {
  private readonly logger = new Logger(AdminProvisioningService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly config: ConfigService,
  ) {}

  private env(name: string): string | undefined {
    const raw = this.config.get<string>(name);
    if (raw === undefined || raw === null) return undefined;
    const trimmed = String(raw).trim();
    return trimmed.length > 0 ? trimmed : undefined;
  }

  private get production(): boolean {
    return (this.env("NODE_ENV") ?? process.env.NODE_ENV) === "production";
  }

  private assertEmail(email: string): string {
    const normalized = normalizeEmail(email);
    if (!EMAIL_PATTERN.test(normalized)) {
      throw new BadRequestException("Enter a valid email address.");
    }
    return normalized;
  }

  private async assertPassword(password: string, email: string): Promise<void> {
    const check = checkPasswordStrength(password, email);
    if (!check.ok) throw new BadRequestException(check.message);
  }

  /**
   * Seed/bootstrap path for the founder account.
   *
   * Safe to run repeatedly:
   * - a matching SUPER_ADMIN is left untouched (the password is not reset);
   * - an existing account with another role is refused, never promoted;
   * - a different existing SUPER_ADMIN stops the run and points to the CLI.
   * In production it also needs `ALLOW_INITIAL_ADMIN_SEED=true`.
   */
  async provisionInitialAdmin(input: { email: string; password: string; name?: string }): Promise<ProvisionResult> {
    if (this.production && this.env("ALLOW_INITIAL_ADMIN_SEED") !== "true") {
      auditAuth(this.logger, "admin.bootstrap", "denied", { reason: "production-not-authorized" });
      throw new ForbiddenException(
        "Initial admin provisioning is disabled. Set ALLOW_INITIAL_ADMIN_SEED=true for this one run.",
      );
    }
    const email = this.assertEmail(input.email);

    const existingSuperAdmin = await this.prisma.user.findFirst({
      where: { role: UserRole.ADMIN, isSuperAdmin: true },
      select: { id: true, email: true },
    });
    if (existingSuperAdmin) {
      if (existingSuperAdmin.email?.toLowerCase() === email) {
        auditAuth(this.logger, "admin.bootstrap", "success", { reason: "already-provisioned" });
        return {
          created: false,
          userId: existingSuperAdmin.id,
          email,
          superAdmin: true,
          message: "The initial super admin already exists. The password was not changed.",
        };
      }
      throw new ConflictException(
        "A super admin already exists. Use `pnpm admin:create` with that account to add another administrator.",
      );
    }

    const existing = await this.prisma.user.findUnique({
      where: { email },
      select: { id: true, role: true },
    });
    if (existing) {
      auditAuth(this.logger, "admin.bootstrap", "denied", { reason: "email-in-use", role: existing.role });
      throw new ConflictException(
        "This email already belongs to a customer or seller account. Use a different email for the founder admin.",
      );
    }

    await this.assertPassword(input.password, email);
    const passwordHash = await hashPasswordArgon2id(input.password);
    const now = new Date();
    const user = await this.prisma.user.create({
      data: {
        email,
        normalizedEmail: email,
        name: input.name ?? "ANAN Founder",
        role: UserRole.ADMIN,
        isSuperAdmin: true,
        isActive: true,
        emailVerifiedAt: now,
        passwordHash,
      },
      select: { id: true, email: true },
    });
    // Bootstrap has no earlier actor. The new account is recorded as the actor
    // and `self: true` says plainly that this was the first provisioning.
    await this.prisma.adminAuditLog
      .create({
        data: {
          actorUserId: user.id,
          action: "ADMIN_PROVISION_BOOTSTRAP",
          targetType: "User",
          targetId: user.id,
          metadata: { email, via: "seed", self: true, superAdmin: true },
        },
      })
      .catch(() => undefined);
    auditAuth(this.logger, "admin.bootstrap", "success", { reason: "created", userId: user.id });
    return {
      created: true,
      userId: user.id,
      email,
      superAdmin: true,
      message: "Super admin created. Sign in at /admin/login with this email and password.",
    };
  }

  /**
   * Authorized path for another administrator. The actor must be an active
   * SUPER_ADMIN; the target email must be unused. The new account is a normal
   * ADMIN, never a super admin.
   */
  async createAdmin(input: {
    actorUserId: string;
    email: string;
    password: string;
    name?: string;
  }): Promise<ProvisionResult> {
    const email = this.assertEmail(input.email);
    const actor = await this.prisma.user.findUnique({
      where: { id: input.actorUserId },
      select: { id: true, role: true, isActive: true, isSuperAdmin: true, email: true },
    });
    if (!actor || !actor.isActive || actor.role !== UserRole.ADMIN) {
      throw new ForbiddenException("Only an active administrator can create another administrator.");
    }
    if (!actor.isSuperAdmin) {
      throw new ForbiddenException("Only a super admin can create another administrator.");
    }
    if (actor.email && actor.email.toLowerCase() === email) {
      throw new ConflictException("This email is already your administrator account.");
    }
    const existing = await this.prisma.user.findUnique({ where: { email }, select: { id: true, role: true } });
    if (existing) {
      throw new ConflictException(
        existing.role === UserRole.ADMIN
          ? "An administrator with this email already exists."
          : "This email already belongs to a customer or seller account. Pick another email.",
      );
    }
    await this.assertPassword(input.password, email);
    const passwordHash = await hashPasswordArgon2id(input.password);
    const user = await this.prisma.user.create({
      data: {
        email,
        normalizedEmail: email,
        name: input.name ?? "ANAN Administrator",
        role: UserRole.ADMIN,
        isSuperAdmin: false,
        isActive: true,
        emailVerifiedAt: new Date(),
        passwordHash,
      },
      select: { id: true, email: true },
    });
    await this.prisma.adminAuditLog.create({
      data: {
        actorUserId: actor.id,
        action: "ADMIN_PROVISION_CREATE",
        targetType: "User",
        targetId: user.id,
        metadata: { email, via: "admin:create", superAdmin: false },
      },
    });
    auditAuth(this.logger, "admin.create", "success", { actorUserId: actor.id, userId: user.id });
    return {
      created: true,
      userId: user.id,
      email,
      superAdmin: false,
      message: "Administrator created. Sign in at /admin/login with this email and password.",
    };
  }

  /** Resolve the actor for the CLI from an email and password. */
  async authorizeActor(email: string, password: string): Promise<{ id: string; email: string }> {
    const user = await this.prisma.user.findUnique({
      where: { email: normalizeEmail(email) },
      select: { id: true, email: true, role: true, isActive: true, isSuperAdmin: true, passwordHash: true },
    });
    if (!user?.passwordHash) {
      await verifyDummyPassword(password);
      throw new UnauthorizedException("Super admin credentials are not valid.");
    }
    const valid = await verifyPassword(password, user.passwordHash);
    if (!valid || !user.isActive || user.role !== UserRole.ADMIN || !user.isSuperAdmin) {
      auditAuth(this.logger, "admin.create", "denied", { reason: "actor-not-authorized" });
      throw new UnauthorizedException("Super admin credentials are not valid.");
    }
    return { id: user.id, email: user.email ?? normalizeEmail(email) };
  }
}
