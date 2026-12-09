import { Injectable, Logger, UnauthorizedException } from "@nestjs/common";
import { createHash, randomBytes } from "node:crypto";
import { PrismaService } from "../../database/prisma.service";
import { auditAuth } from "./auth-audit";
import { verifyDummyPassword, verifyPassword } from "./password";

const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000;

/**
 * Email + password sign-in for administrators and staff.
 *
 * Customers and sellers keep phone OTP; only an account that already has the
 * ADMIN/STAFF role and a stored password hash can use this route. Every failure
 * answers the same message so the endpoint cannot confirm which emails exist.
 */
@Injectable()
export class AdminLoginService {
  private readonly logger = new Logger(AdminLoginService.name);

  constructor(private readonly prisma: PrismaService) {}

  async login(email: string, password: string) {
    const normalized = email.trim().toLowerCase();
    const user = await this.prisma.user.findUnique({
      where: { email: normalized },
      select: {
        id: true,
        name: true,
        email: true,
        role: true,
        isActive: true,
        isSuperAdmin: true,
        passwordHash: true,
      },
    });

    // A missing account still pays for one hash comparison.
    if (!user?.passwordHash) {
      await verifyDummyPassword(password);
      auditAuth(this.logger, "admin.login", "denied", { reason: "unknown-account" });
      throw new UnauthorizedException("Email or password is incorrect.");
    }
    const valid = await verifyPassword(password, user.passwordHash);
    if (!valid) {
      auditAuth(this.logger, "admin.login", "denied", { reason: "incorrect-password", userId: user.id });
      throw new UnauthorizedException("Email or password is incorrect.");
    }
    if (user.role !== "ADMIN" && user.role !== "STAFF") {
      auditAuth(this.logger, "admin.login", "denied", { reason: "not-staff", role: user.role, userId: user.id });
      throw new UnauthorizedException("This account cannot open the admin console.");
    }
    if (!user.isActive) {
      auditAuth(this.logger, "admin.login", "denied", { reason: "inactive", userId: user.id });
      throw new UnauthorizedException("This account is suspended. Contact the platform owner.");
    }

    const now = new Date();
    const rawToken = randomBytes(32).toString("base64url");
    const tokenHash = createHash("sha256").update(rawToken).digest("hex");
    const expiresAt = new Date(now.getTime() + SESSION_TTL_MS);
    await this.prisma.customerSession.create({ data: { userId: user.id, tokenHash, expiresAt } });
    auditAuth(this.logger, "admin.login", "success", { userId: user.id, role: user.role, superAdmin: user.isSuperAdmin });

    return {
      authenticated: true,
      sessionToken: rawToken,
      expiresAt: expiresAt.toISOString(),
      user: {
        id: user.id,
        name: user.name,
        email: user.email,
        role: user.role,
        isSuperAdmin: user.isSuperAdmin,
      },
      message: "Signed in to the ANAN admin console.",
    };
  }
}
