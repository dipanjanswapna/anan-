import { Injectable, Logger, NotFoundException } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { PrismaService } from "../../database/prisma.service";
import { createHash, randomBytes } from "node:crypto";
import { auditAuth } from "./auth-audit";
import { demoAccountDecision } from "./demo-account-guard";
import { ensureCreatorProfile } from "../social-studio/creator-profile";
import type { DemoRole } from "./dto/demo-login.dto";

const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000;

/** Demo accounts are fixed and never derived from user input. The web proxy and
 * the API service use the same role set, but the session token issued here is
 * an opaque random value hashed before storage, not a printable role string. */
const DEMO_ACCOUNTS: Record<DemoRole, {
  phone: string;
  name: string;
  role: string;
  store?: { name: string; slug: string };
}> = {
  CUSTOMER: {
    phone: "+8801700000000",
    name: "ANAN Demo Shopper",
    role: "CUSTOMER",
  },
  ADMIN: {
    phone: "+8801700000001",
    name: "ANAN Demo Admin",
    role: "ADMIN",
  },
  SELLER: {
    phone: "+8801700000002",
    name: "ANAN Demo Seller",
    role: "SELLER",
    store: { name: "ANAN Demo Store", slug: "anan-demo-store" },
  },
  RIDER: {
    phone: "+8801700000003",
    name: "ANAN Demo Rider",
    role: "STAFF",
  },
};

/** Development-only sign-in.
 *
 * Typing a real SMS code on every reload slows local development and demos
 * down, so this issues a normal 30-day session for a seeded account. It is
 * **refused in production** unless DEMO_LOGIN_ENABLED=true is set on purpose,
 * and it never creates sessions for arbitrary phone numbers. */
@Injectable()
export class DemoLoginService {
  private readonly logger = new Logger(DemoLoginService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly config: ConfigService,
  ) {}

  /**
   * Demo sign-in follows the same rule as the web bridge: `ANAN_DEMO_LOGIN` is
   * the shared switch, and the legacy API-only `DEMO_LOGIN_ENABLED` is still
   * honored for existing deployments. A split configuration (web on, API off or
   * the reverse) previously let the two tiers disagree about a security flag.
   */
  private get enabled(): boolean {
    const flags = [this.config.get<string>("ANAN_DEMO_LOGIN"), this.config.get<string>("DEMO_LOGIN_ENABLED")]
      .map((value) => (value ?? "").trim().toLowerCase())
      .filter((value) => value === "true" || value === "false");
    // Fail safe: one explicit "false" anywhere disables demo sign-in, so a
    // half-migrated configuration can never leave the door open by accident.
    if (flags.includes("false")) return false;
    if (flags.includes("true")) return true;
    return this.config.get<string>("NODE_ENV") !== "production";
  }

  async signIn(role: DemoRole) {
    if (!this.enabled) {
      auditAuth(this.logger, "demo.signin", "denied", { reason: "disabled", role });
      throw new NotFoundException("Not found.");
    }
    const account = DEMO_ACCOUNTS[role];
    if (!account) throw new NotFoundException("Not found.");

    const now = new Date();
    const existing = await this.prisma.user.findUnique({
      where: { phone: account.phone },
      select: { id: true, role: true },
    });
    const decision = demoAccountDecision(existing, account.role);
    if (decision === "reject") {
      // Do not rewrite an existing account's role: the demo phone number is
      // reserved, and silently promoting a real account would be an escalation.
      auditAuth(this.logger, "demo.signin", "denied", {
        reason: "phone-owned-by-other-role",
        role,
        phone: account.phone,
      });
      throw new NotFoundException("Not found.");
    }

    // The Prisma `UserRole` enum only accepts one of the four fixed values, and
    // the DTO already narrowed `role` to `DemoRole`. The role is only ever
    // written when the account is created or already has the same role.
    const demoRole = account.role as "CUSTOMER" | "SELLER" | "ADMIN" | "STAFF";
    const user =
      decision === "reuse" && existing
        ? await this.prisma.user.update({
            where: { id: existing.id },
            data: { name: account.name, isActive: true, phoneVerifiedAt: now, normalizedPhone: account.phone },
            select: { id: true, phone: true, role: true },
          })
        : await this.prisma.user.create({
            data: {
              phone: account.phone,
              normalizedPhone: account.phone,
              name: account.name,
              role: demoRole,
              isActive: true,
              phoneVerifiedAt: now,
            },
            select: { id: true, phone: true, role: true },
          });

    if (account.store && account.role === "SELLER") {
      // Do not upsert a seller profile from a demo login if one already exists.
      const existingProfile = await this.prisma.sellerProfile.findUnique({
        where: { userId: user.id },
        select: { id: true },
      });
      if (!existingProfile) {
        await this.prisma.sellerProfile.create({
          data: {
            userId: user.id,
            storeName: account.store!.name,
            storeSlug: account.store!.slug,
            status: "APPROVED",
          },
        });
      }
    }

    // A configured SELLER demo account must have a store; otherwise the
    // service configuration is invalid, not the user's request.
    if (account.role === "SELLER" && !account.store) {
      throw new NotFoundException("Not found.");
    }

    if (account.role === "CUSTOMER" || account.role === "SELLER") {
      await ensureCreatorProfile(this.prisma, { id: user.id, name: account.name, phone: account.phone, email: null }).catch((error: unknown) => {
        this.logger.warn(`Could not provision a demo creator profile for user ${user.id}: ${error instanceof Error ? error.message : "unknown error"}`);
      });
    }

    if (account.role === "STAFF") {
      const existingRider = await this.prisma.rider.findUnique({ where: { userId: user.id }, select: { id: true } });
      if (!existingRider) {
        await this.prisma.rider.create({ data: { userId: user.id, name: account.name, phone: account.phone, vehicleType: "Motorbike", coverageArea: "Dhaka", status: "AVAILABLE", isActive: true } });
      }
    }

    const rawToken = randomBytes(32).toString("base64url");
    const tokenHash = createHash("sha256").update(rawToken).digest("hex");
    const expiresAt = new Date(now.getTime() + SESSION_TTL_MS);
    await this.prisma.customerSession.create({ data: { userId: user.id, tokenHash, expiresAt } });
    auditAuth(this.logger, "demo.signin", "success", { role, userId: user.id });

    return {
      authenticated: true,
      demo: true,
      sessionToken: rawToken,
      expiresAt: expiresAt.toISOString(),
      user,
      message:
        "Signed in with the shared demo account. " +
        "No real payment, SMS, or order was created for this session.",
    };
  }
}
