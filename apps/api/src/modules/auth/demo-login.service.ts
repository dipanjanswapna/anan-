import { Injectable, NotFoundException } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { UserRole } from "@prisma/client";
import { createHash, randomBytes } from "node:crypto";
import { PrismaService } from "../../database/prisma.service";
import type { DemoRole } from "./dto/demo-login.dto";

const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000;

/**
 * Development-only sign-in.
 *
 * Typing a real SMS code on every reload slows local development and demos
 * down, so this issues a normal 30-day session for a seeded account. It is
 * **refused in production** unless DEMO_LOGIN_ENABLED=true is set on purpose,
 * and it never creates sessions for arbitrary phone numbers.
 */
const demoAccounts: Record<DemoRole, { phone: string; name: string; role: UserRole; store?: { name: string; slug: string } }> = {
  CUSTOMER: { phone: "01700000000", name: "ANAN Demo Shopper", role: UserRole.CUSTOMER },
  ADMIN: { phone: "01700000001", name: "ANAN Demo Admin", role: UserRole.ADMIN },
  SELLER: {
    phone: "01700000002",
    name: "ANAN Demo Seller",
    role: UserRole.SELLER,
    store: { name: "ANAN Demo Store", slug: "anan-demo-store" },
  },
};

@Injectable()
export class DemoLoginService {
  constructor(private readonly prisma: PrismaService, private readonly config: ConfigService) {}

  private get enabled(): boolean {
    const flag = (this.config.get<string>("DEMO_LOGIN_ENABLED") ?? "").trim().toLowerCase();
    if (flag === "true") return true;
    if (flag === "false") return false;
    return this.config.get<string>("NODE_ENV") !== "production";
  }

  async signIn(role: DemoRole) {
    if (!this.enabled) {
      // Same response as an unknown route: demo access leaves no public trace.
      throw new NotFoundException("Not found.");
    }
    const account = demoAccounts[role];
    if (!account) throw new NotFoundException("Not found.");

    const now = new Date();
    const user = await this.prisma.user.upsert({
      where: { phone: account.phone },
      update: { name: account.name, role: account.role, isActive: true, phoneVerifiedAt: now },
      create: {
        phone: account.phone,
        name: account.name,
        role: account.role,
        isActive: true,
        phoneVerifiedAt: now,
      },
      select: { id: true, phone: true, role: true },
    });

    if (account.role === UserRole.SELLER && account.store) {
      await this.prisma.sellerProfile.upsert({
        where: { userId: user.id },
        update: { status: "APPROVED", storeName: account.store.name },
        create: {
          userId: user.id,
          storeName: account.store.name,
          storeSlug: account.store.slug,
          status: "APPROVED",
        },
      });
    }

    const rawToken = randomBytes(32).toString("base64url");
    const tokenHash = createHash("sha256").update(rawToken).digest("hex");
    const expiresAt = new Date(now.getTime() + SESSION_TTL_MS);
    await this.prisma.customerSession.create({ data: { userId: user.id, tokenHash, expiresAt } });

    return {
      authenticated: true,
      demo: true,
      sessionToken: rawToken,
      expiresAt: expiresAt.toISOString(),
      user,
      message: "Signed in with the shared demo account.",
    };
  }
}
