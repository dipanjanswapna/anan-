import { Injectable, NotFoundException } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { PrismaService } from "../../database/prisma.service";
import { createHash, randomBytes } from "node:crypto";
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
    phone: "01700000000",
    name: "ANAN Demo Shopper",
    role: "CUSTOMER",
  },
  ADMIN: {
    phone: "01700000001",
    name: "ANAN Demo Admin",
    role: "ADMIN",
  },
  SELLER: {
    phone: "01700000002",
    name: "ANAN Demo Seller",
    role: "SELLER",
    store: { name: "ANAN Demo Store", slug: "anan-demo-store" },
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
  constructor(
    private readonly prisma: PrismaService,
    private readonly config: ConfigService,
  ) {}

  private get enabled(): boolean {
    const flag = (this.config.get<string>("DEMO_LOGIN_ENABLED") ?? "").trim().toLowerCase();
    if (flag === "true") return true;
    if (flag === "false") return false;
    return this.config.get<string>("NODE_ENV") !== "production";
  }

  async signIn(role: DemoRole) {
    if (!this.enabled) {
      throw new NotFoundException("Not found.");
    }
    const account = DEMO_ACCOUNTS[role];
    if (!account) throw new NotFoundException("Not found.");

    const now = new Date();
    const user = await this.prisma.user.upsert({
      where: { phone: account.phone },
      update: {
        name: account.name,
        // The Prisma `UserRole` enum only accepts one of the four fixed values,
        // and the DTO already narrowed `role` to `DemoRole`. We assert the
        // mapping here instead of widening the DTO, so the compiler can still
        // see the enum-compatible shape.
        role: role as "CUSTOMER" | "SELLER" | "ADMIN" | "STAFF",
        isActive: true,
        phoneVerifiedAt: now,
      },
      create: {
        phone: account.phone,
        name: account.name,
        role: role as "CUSTOMER" | "SELLER" | "ADMIN" | "STAFF",
        isActive: true,
        phoneVerifiedAt: now,
      },
      select: { id: true, phone: true, role: true },
    });

    if (account.store && account.role === "SELLER") {
      // Do not upsert a seller profile from a demo login if one already exists.
      const existing = await this.prisma.sellerProfile.findUnique({
        where: { userId: user.id },
        select: { id: true },
      });
      if (!existing) {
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
      message:
        "Signed in with the shared demo account. " +
        "No real payment, SMS, or order was created for this session.",
    };
  }
}
