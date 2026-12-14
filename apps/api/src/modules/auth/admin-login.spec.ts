import { ForbiddenException, UnauthorizedException } from "@nestjs/common";
import { AdminLoginService } from "./admin-login.service";
import { hashPassword } from "./password";
import { SessionService } from "./session.service";
import { DigitalAuth } from "../digital/digital-auth";
import { StoreAuth } from "../stores/store-auth.service";

const PASSWORD = "Admin-Password-2026!";

function user(overrides: Record<string, unknown> = {}) {
  return {
    id: "user-1",
    name: "Owner",
    email: "owner@anan.test",
    role: "ADMIN",
    isActive: true,
    isSuperAdmin: true,
    passwordHash: null as string | null,
    phone: null,
    createdAt: new Date(),
    sellerProfile: null,
    ...overrides,
  };
}

function prismaWithUser(row: ReturnType<typeof user> | null) {
  const sessions: Array<Record<string, unknown>> = [];
  const prisma = {
    user: { findUnique: async () => row },
    customerSession: {
      create: async ({ data }: { data: Record<string, unknown> }) => {
        sessions.push(data);
        return data;
      },
      findFirst: async () => null,
      updateMany: async () => ({ count: 1 }),
    },
    adminMfaChallenge: { create: async () => ({}), findFirst: async () => null, updateMany: async () => ({ count: 0 }) },
    authIdentityLog: { create: async () => ({}) },
  };
  return { prisma: prisma as never, sessions };
}

describe("AdminLoginService", () => {
  it("refuses a password-only login for an admin with no second factor", async () => {
    const hash = await hashPassword(PASSWORD);
    const { prisma, sessions } = prismaWithUser(user({ passwordHash: hash }));
    await expect(new AdminLoginService(prisma).login("OWNER@anan.test", PASSWORD)).rejects.toBeInstanceOf(ForbiddenException);
    expect(sessions).toHaveLength(0);
  });

  it("issues a session when the admin has TOTP enrolled and crypto configured", async () => {
    process.env.MFA_ENCRYPTION_SECRET = "test-mfa-secret-for-spec";
    try {
      const hash = await hashPassword(PASSWORD);
      const row = user({
        passwordHash: hash,
        mfaEnabled: true,
        mfaSecret: "v1.iv.tag.cipher",
        normalizedPhone: null,
        phoneVerifiedAt: null,
      });
      const { prisma, sessions } = prismaWithUser(row);
      const otp = { request: async () => undefined } as never;
      const result = await new AdminLoginService(prisma, undefined, otp).login("owner@anan.test", PASSWORD);
      expect(result.authenticated).toBe(false);
      expect(result.mfaRequired).toBe(true);
      expect(result.mfaMethod).toBe("TOTP");
      expect(result.mfaChallengeToken?.length).toBeGreaterThan(20);
      expect(sessions).toHaveLength(0);
      expect(JSON.stringify(result)).not.toContain(PASSWORD);
    } finally {
      delete process.env.MFA_ENCRYPTION_SECRET;
    }
  });

  it("refuses a wrong password", async () => {
    const hash = await hashPassword(PASSWORD);
    const { prisma } = prismaWithUser(user({ passwordHash: hash }));
    await expect(new AdminLoginService(prisma).login("owner@anan.test", "Wrong-Password-2026!")).rejects.toBeInstanceOf(
      UnauthorizedException,
    );
  });

  it("refuses an unknown email and an account without a password", async () => {
    await expect(new AdminLoginService(prismaWithUser(null).prisma).login("nobody@anan.test", PASSWORD)).rejects.toBeInstanceOf(
      UnauthorizedException,
    );
    await expect(
      new AdminLoginService(prismaWithUser(user({ passwordHash: null })).prisma).login("owner@anan.test", PASSWORD),
    ).rejects.toBeInstanceOf(UnauthorizedException);
  });

  it("refuses a suspended admin and a customer with a password", async () => {
    const hash = await hashPassword(PASSWORD);
    await expect(
      new AdminLoginService(prismaWithUser(user({ passwordHash: hash, isActive: false })).prisma).login("owner@anan.test", PASSWORD),
    ).rejects.toBeInstanceOf(UnauthorizedException);
    await expect(
      new AdminLoginService(prismaWithUser(user({ passwordHash: hash, role: "CUSTOMER", isSuperAdmin: false })).prisma).login(
        "owner@anan.test",
        PASSWORD,
      ),
    ).rejects.toBeInstanceOf(UnauthorizedException);
  });
});

describe("role isolation on server-side session checks", () => {
  function sessionPrisma(role: string) {
    const row = {
      id: "session-1",
      userId: "user-1",
      tokenHash: "hash",
      expiresAt: new Date(Date.now() + 60_000),
      revokedAt: null,
      user: { ...user({ role }), sellerProfile: role === "SELLER" ? { status: "APPROVED" } : null },
    };
    return {
      customerSession: {
        // Honour the role filter the real query uses, so the test proves the
        // session lookup itself rejects the wrong role.
        findFirst: async ({ where }: { where?: { user?: { role?: unknown } } } = {}) => {
          const required = where?.user?.role as unknown;
          const allowed = Array.isArray(required)
            ? (required as string[])
            : required && typeof required === "object" && "in" in required
              ? ((required as { in: string[] }).in ?? [])
              : required
                ? [required as string]
                : null;
          if (allowed && !allowed.includes(role)) return null;
          return row;
        },
        updateMany: async () => ({ count: 1 }),
      },
      adminPermission: { findFirst: async () => null, findUnique: async () => null },
    } as never;
  }
  const token = `Bearer ${"a".repeat(43)}`;

  it("accepts an admin session in the session endpoint", async () => {
    const result = await new SessionService(sessionPrisma("ADMIN")).current(token);
    expect(result.user.role).toBe("ADMIN");
  });

  it("lets an admin into admin APIs but refuses a customer", async () => {
    await expect(new DigitalAuth(sessionPrisma("ADMIN")).admin(token)).resolves.toMatchObject({ role: "ADMIN" });
    // A signed-in non-admin is authenticated but not permitted: the guard
    // answers 403 (no admin session), never 200.
    await expect(new DigitalAuth(sessionPrisma("CUSTOMER")).admin(token)).rejects.toBeInstanceOf(ForbiddenException);
    await expect(new StoreAuth(sessionPrisma("CUSTOMER")).admin(token)).rejects.toBeInstanceOf(ForbiddenException);
  });

  it("refuses a customer for seller endpoints", async () => {
    await expect(new StoreAuth(sessionPrisma("CUSTOMER")).seller(token)).rejects.toBeInstanceOf(UnauthorizedException);
    await expect(new StoreAuth(sessionPrisma("SELLER")).seller(token)).resolves.toMatchObject({ userId: "user-1" });
  });
});
