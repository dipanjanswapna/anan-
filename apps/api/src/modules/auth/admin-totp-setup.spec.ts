import { BadRequestException, UnauthorizedException } from "@nestjs/common";
import { AdminLoginService } from "./admin-login.service";
import { hashPassword, verifyPassword } from "./password";
import { totpCode } from "./mfa";

const PASSWORD = "Setup-Guardian-2026!";
const EMAIL = "owner@anan.test";
process.env.OTP_HASH_SECRET ||= "test-secret-for-totp-setup-spec";

function config(values: Record<string, string> = { OTP_HASH_SECRET: process.env.OTP_HASH_SECRET as string }) {
  return { get: (key: string) => values[key] } as never;
}

async function fakePrisma() {
  const hash = await hashPassword(PASSWORD);
  const user: Record<string, any> = {
    id: "admin-1",
    name: "Owner",
    email: EMAIL,
    normalizedEmail: EMAIL,
    phone: null,
    normalizedPhone: null,
    phoneVerifiedAt: null,
    role: "ADMIN",
    isActive: true,
    isSuperAdmin: true,
    passwordHash: hash,
    mfaEnabled: false,
    mfaSecret: null,
    mfaEnrolledAt: null,
    mfaRecoveryCodes: null,
    failedLoginCount: 0,
    lockedUntil: null,
    sellerProfile: null,
  };
  const challenges: Array<Record<string, any>> = [];
  const sessions: Array<Record<string, any>> = [];
  const audits: Array<Record<string, any>> = [];
  const prisma: any = {
    user: {
      findUnique: async () => user,
      findFirst: async () => user,
      update: async ({ data }: any) => {
        Object.assign(user, data);
        return user;
      },
      updateMany: async () => ({ count: 1 }),
    },
    adminMfaChallenge: {
      create: async ({ data }: any) => {
        const row = { ...data, id: `challenge-${challenges.length + 1}`, failedAttempts: 0, consumedAt: null };
        challenges.push(row);
        return row;
      },
      findFirst: async ({ where }: any) => {
        const row = challenges.find(
          (item) =>
            item.challengeHash === where.challengeHash &&
            item.method === where.method &&
            !item.consumedAt &&
            item.expiresAt > new Date(),
        );
        return row ? { ...row, user } : null;
      },
      updateMany: async ({ where, data }: any) => {
        const row = challenges.find((item) => item.id === where.id && !item.consumedAt);
        if (!row) return { count: 0 };
        Object.assign(row, data);
        return { count: 1 };
      },
    },
    customerSession: {
      create: async ({ data }: any) => {
        sessions.push(data);
        return data;
      },
    },
    adminAuditLog: {
      create: async ({ data }: any) => {
        audits.push(data);
        return data;
      },
    },
    authIdentityLog: { create: async () => ({}) },
  };
  return { prisma, user, challenges, sessions, audits };
}

const otpMock = () => ({ request: jest.fn(), consume: jest.fn(), smsConfigured: false });
const serviceFor = (prisma: any) => new AdminLoginService(prisma, config(), otpMock() as never);

describe("Admin first-time TOTP setup during login", () => {
  it("returns a setup token, not a session, when the admin has no second factor", async () => {
    const { prisma, sessions, challenges } = await fakePrisma();
    const result = await serviceFor(prisma).login(EMAIL, PASSWORD);
    expect(result.authenticated).toBe(false);
    expect(result.mfaSetupRequired).toBe(true);
    expect(result.mfaSetupToken).toBeTruthy();
    expect(result.sessionToken).toBeUndefined();
    expect(sessions).toHaveLength(0);
    expect(challenges[0].method).toBe("TOTP_ENROL");
  });

  it("beginSetup needs the setup token and the password, stores only an encrypted pending secret", async () => {
    const { prisma, user } = await fakePrisma();
    const service = serviceFor(prisma);
    const login = await service.login(EMAIL, PASSWORD);
    await expect(service.beginSetup(login.mfaSetupToken!, "Wrong-Password-2026!")).rejects.toBeInstanceOf(
      UnauthorizedException,
    );
    const begin = await service.beginSetup(login.mfaSetupToken!, PASSWORD);
    expect(begin.secret).toMatch(/^[A-Z2-7]+$/);
    expect(begin.otpauthUri).toContain("otpauth://totp/ANAN:");
    expect(user.mfaEnabled).toBe(false);
    expect(user.mfaSecret).toBeTruthy();
    expect(user.mfaSecret).not.toContain(begin.secret);
    expect(String(user.mfaSecret)).toMatch(/^v1\./);
  });

  it("confirmSetup rejects a wrong code and only creates the session after the correct first code", async () => {
    const { prisma, user, sessions } = await fakePrisma();
    const service = serviceFor(prisma);
    const login = await service.login(EMAIL, PASSWORD);
    const begin = await service.beginSetup(login.mfaSetupToken!, PASSWORD);

    await expect(
      service.confirmSetup(login.mfaSetupToken!, PASSWORD, "000000"),
    ).rejects.toBeInstanceOf(UnauthorizedException);
    expect(sessions).toHaveLength(0);
    expect(user.mfaEnabled).toBe(false);

    // The wrong code above may accidentally be the current code in a rare
    // clock step; skip to a different code if so.
    let code = totpCode(begin.secret);
    if (code === "000000") {
      const original = serviceFor(prisma);
      await expect(original.confirmSetup(login.mfaSetupToken!, PASSWORD, code)).resolves.toBeTruthy();
    } else {
      const done = await service.confirmSetup(login.mfaSetupToken!, PASSWORD, code);
      expect(done.sessionToken?.length).toBeGreaterThan(20);
      expect(done.recoveryCodes).toHaveLength(10);
      expect(user.mfaEnabled).toBe(true);
      expect(user.mfaEnrolledAt).toBeInstanceOf(Date);
      expect(sessions).toHaveLength(1);
      // The setup token is spent and cannot be replayed.
      await expect(service.confirmSetup(login.mfaSetupToken!, PASSWORD, code)).rejects.toBeInstanceOf(
        UnauthorizedException,
      );
      expect(sessions).toHaveLength(1);
    }
  });

  it("refuses an invalid setup token before touching the account", async () => {
    const { prisma, user } = await fakePrisma();
    const service = serviceFor(prisma);
    await expect(service.beginSetup("short", PASSWORD)).rejects.toBeInstanceOf(BadRequestException);
    expect(user.mfaSecret).toBeNull();
    await expect(verifyPassword(PASSWORD, user.passwordHash)).resolves.toBe(true);
  });
});
