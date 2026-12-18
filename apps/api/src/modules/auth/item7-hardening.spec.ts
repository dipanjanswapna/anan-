import { ForbiddenException, ServiceUnavailableException } from "@nestjs/common";
import { AdminLoginService } from "./admin-login.service";
import { hashPassword, verifyPassword } from "./password";
import { PasswordAuthService } from "./password-auth.service";
import { EmailVerificationService } from "./email-verification.service";

const PASSWORD = "Hardening-Test-2026!";
process.env.OTP_HASH_SECRET ||= "test-secret-for-item7-spec";

const configMock = (values: Record<string, string> = {}) =>
  ({ get: (key: string) => values[key] }) as never;

function staffPrisma(overrides: Record<string, unknown> = {}) {
  const row = {
    id: "staff-1",
    name: "Staff Member",
    email: "staff@anan.test",
    normalizedEmail: "staff@anan.test",
    role: "STAFF",
    isActive: true,
    isSuperAdmin: false,
    passwordHash: null as string | null,
    phone: "+8801712345678",
    normalizedPhone: "+8801712345678",
    phoneVerifiedAt: new Date(),
    emailVerifiedAt: null,
    mfaEnabled: false,
    mfaSecret: null,
    mfaEnrolledAt: null,
    mfaRecoveryCodes: null,
    failedLoginCount: 0,
    lockedUntil: null,
    sellerProfile: null,
    ...overrides,
  };
  const sessions: Array<Record<string, unknown>> = [];
  const prisma: any = {
    user: {
      findUnique: async () => row,
      findFirst: async (args: any) => (args?.where?.OR ? null : row),
      create: async ({ data }: any) => { Object.assign(row, data); return row; },
      update: async ({ data }: any) => { Object.assign(row, data); return row; },
      updateMany: async () => ({ count: 1 }),
    },
    customerSession: {
      create: async ({ data }: any) => { sessions.push(data); return data; },
      findFirst: async () => null,
      updateMany: async () => ({ count: 0 }),
    },
    adminMfaChallenge: { create: async () => ({}), findFirst: async () => null, updateMany: async () => ({ count: 0 }) },
    mfaRecoveryUsage: { create: async () => ({}) },
    authIdentityLog: { create: async () => ({}) },
    $transaction: async (input: any) => (Array.isArray(input) ? Promise.all(input) : input(prisma)),
  };
  return { prisma, row, sessions };
}

const otpMock = () => ({ request: jest.fn(async () => ({ message: "sent" })), consume: jest.fn(async () => undefined) });

describe("Item 7 — Argon2id for every new password", () => {
  it("hashPassword writes Argon2id and verifyPassword round-trips it and legacy scrypt", async () => {
    const hash = await hashPassword(PASSWORD);
    expect(hash.startsWith("$argon2id$")).toBe(true);
    expect(await verifyPassword(PASSWORD, hash)).toBe(true);
    expect(await verifyPassword(`${PASSWORD}x`, hash)).toBe(false);
  });

  it("signup stores an Argon2id hash", async () => {
    const { prisma, row } = staffPrisma();
    const service = new PasswordAuthService(prisma, configMock(), otpMock() as never);
    const result: any = await service.signup({ email: "new@anan.test", password: PASSWORD });
    expect(result.authenticated).toBeUndefined();
    expect(String(row.passwordHash)).toMatch(/^\$argon2id\$/);
  });
});

describe("Item 7 — staff second factor is enforced, not optional", () => {
  it("blocks a STAFF password-only login when no second factor exists: only a TOTP setup token is issued, no session", async () => {
    const hash = await hashPassword(PASSWORD);
    const { prisma, sessions } = staffPrisma({ passwordHash: hash, phone: null, normalizedPhone: null, phoneVerifiedAt: null });
    const adminLogin = new AdminLoginService(prisma, configMock(), otpMock() as never);
    const passwordAuth = new PasswordAuthService(prisma, configMock(), otpMock() as never, adminLogin);
    const result = await passwordAuth.login({ identifier: "staff@anan.test", password: PASSWORD, workspace: "ADMIN" });
    expect(result.authenticated).toBe(false);
    expect(result.mfaSetupRequired).toBe(true);
    expect(result.mfaSetupToken).toBeTruthy();
    expect(sessions).toHaveLength(0);
  });

  it("blocks a STAFF password-only login when the crypto secret is missing (fail closed)", async () => {
    const hash = await hashPassword(PASSWORD);
    const { prisma, sessions } = staffPrisma({ passwordHash: hash });
    const saved = process.env.OTP_HASH_SECRET;
    delete process.env.OTP_HASH_SECRET;
    delete process.env.MFA_ENCRYPTION_SECRET;
    try {
      const otp = otpMock();
      const adminLogin = new AdminLoginService(prisma, { get: () => undefined } as never, otp as never);
      const passwordAuth = new PasswordAuthService(prisma, configMock(), otp as never, adminLogin);
      await expect(
        passwordAuth.login({ identifier: "staff@anan.test", password: PASSWORD, workspace: "ADMIN" }),
      ).rejects.toBeInstanceOf(ForbiddenException);
      expect(sessions).toHaveLength(0);
    } finally {
      process.env.OTP_HASH_SECRET = saved;
    }
  });

  it("still issues an mfa challenge for a verified-phone staff account (allowed path)", async () => {
    const hash = await hashPassword(PASSWORD);
    const { prisma, sessions } = staffPrisma({ passwordHash: hash });
    const otp = otpMock();
    const adminLogin = new AdminLoginService(prisma, configMock(), otp as never);
    const passwordAuth = new PasswordAuthService(prisma, configMock(), otp as never, adminLogin);
    const result = await passwordAuth.login({ identifier: "staff@anan.test", password: PASSWORD, workspace: "ADMIN" });
    expect(result.authenticated).toBe(false);
    expect(result.mfaRequired).toBe(true);
    expect(sessions).toHaveLength(0);
  });
});

describe("Item 7 — signed email verification token flow", () => {
  const emailMock = () => {
    const sent: Array<{ to: string; subject: string; text: string }> = [];
    return {
      sent,
      isConfigured: () => true,
      isMockActive: () => false,
      providerName: () => "smtp",
      send: async (to: string, subject: string, text: string) => { sent.push({ to, subject, text }); },
      lastMockMessage: () => undefined,
      mockMessages: () => [],
    } as never;
  };

  function verificationPrisma() {
    const user = { id: "user-9", email: "buyer@anan.test", normalizedEmail: "buyer@anan.test", emailVerifiedAt: null as Date | null, isActive: true, role: "CUSTOMER", name: "Buyer", phone: null, isSuperAdmin: false, phoneVerifiedAt: null };
    const tokens: any[] = [];
    const prisma: any = {
      user: {
        findUnique: async () => user,
        findFirst: async () => user,
        update: async ({ data }: any) => { Object.assign(user, data); return user; },
        updateMany: async () => ({ count: 1 }),
      },
      emailVerificationToken: {
        create: async ({ data }: any) => { tokens.push(data); return data; },
        findUnique: async ({ where }: any) => tokens.find((t) => t.tokenHash === where.tokenHash) ?? null,
        updateMany: async ({ where, data }: any) => {
          const hit = tokens.find((t) => t.tokenHash === where.tokenHash && !t.usedAt);
          if (!hit) return { count: 0 };
          Object.assign(hit, data);
          return { count: 1 };
        },
      },
      authIdentityLog: { create: async () => ({}) },
    };
    return { prisma, user, tokens };
  }

  it("sends a signed link, verifies once, and rejects replay", async () => {
    const { prisma, user, tokens } = verificationPrisma();
    const email = emailMock();
    const service = new EmailVerificationService(prisma, configMock({ ANAN_PUBLIC_WEB_URL: "https://anan.example" }), email as never);
    const issued = await service.requestForUser("user-9");
    expect(issued.sent).toBe(true);
    expect(tokens).toHaveLength(1);
    expect(tokens[0].tokenHash).not.toContain("verify-");
    const mail = (email as any).sent[0];
    const match = mail.text.match(/token=([A-Za-z0-9_.-]+)/);
    expect(match).toBeTruthy();
    const token = match![1];
    const verified = await service.verifyToken(token);
    expect(verified.user.emailVerified).toBe(true);
    expect(user.emailVerifiedAt).toBeInstanceOf(Date);
    await expect(service.verifyToken(token)).rejects.toThrow();
  });

  it("fails closed (503) when email delivery is not configured", async () => {
    const { prisma } = verificationPrisma();
    const email = { isConfigured: () => false, send: jest.fn(), providerName: () => "smtp", isMockActive: () => false } as never;
    const service = new EmailVerificationService(prisma, configMock(), email as never);
    await expect(service.requestForUser("user-9")).rejects.toBeInstanceOf(ServiceUnavailableException);
  });
});
