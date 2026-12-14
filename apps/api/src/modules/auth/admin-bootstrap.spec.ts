import { BadRequestException, ConflictException, ForbiddenException } from "@nestjs/common";
import { AdminBootstrapService } from "./admin-bootstrap.service";
import { AdminLoginService } from "./admin-login.service";
import { checkPasswordStrength, hashPasswordArgon2id, verifyPassword } from "./password";

const EMAIL = "founder@anan.test";
const PHONE = "01712345678";
const PHONE_KEY = "+8801712345678";
const PASSWORD = "Shop-Guardian-2026!";

type Row = Record<string, unknown> & { id: string };

function config(values: Record<string, string>) {
  return { get: (key: string) => values[key] } as never;
}

function fakePrisma(initialUsers: Row[] = []) {
  const users: Row[] = initialUsers.map((row) => ({ ...row }));
  const audits: Row[] = [];
  const sessions: Row[] = [];
  const challenges: Row[] = [];
  let counter = users.length;
  const sameEmail = (row: Row, email: string) => String(row.email ?? row.normalizedEmail ?? "").toLowerCase() === email;
  const samePhone = (row: Row, phone: string) => String(row.normalizedPhone ?? row.phone ?? "") === phone;

  const tx = {
    $executeRaw: async () => 1,
    user: {
      findFirst: async ({ where }: { where: Row }) => {
        if (where.role !== "ADMIN") return null;
        return users.find((row) => row.role === "ADMIN" && row.isSuperAdmin === true) ?? null;
      },
      findUnique: async ({ where }: { where: Row }) => {
        if (where.normalizedEmail) return users.find((row) => sameEmail(row, String(where.normalizedEmail))) ?? null;
        if (where.normalizedPhone) return users.find((row) => samePhone(row, String(where.normalizedPhone))) ?? null;
        return null;
      },
      create: async ({ data }: { data: Row }) => {
        const row = { ...data, id: `user-${++counter}` } as Row;
        users.push(row);
        return row;
      },
    },
    adminAuditLog: {
      create: async ({ data }: { data: Row }) => {
        audits.push(data);
        return data;
      },
    },
  };

  return {
    users,
    audits,
    sessions,
    challenges,
    prisma: {
      ...tx,
      $transaction: async (fn: (client: typeof tx) => Promise<unknown>) => fn(tx),
      customerSession: {
        create: async ({ data }: { data: Row }) => {
          sessions.push(data);
          return data;
        },
      },
      adminMfaChallenge: {
        create: async ({ data }: { data: Row }) => {
          const row = { ...data, id: `challenge-${challenges.length + 1}`, consumedAt: null };
          challenges.push(row);
          return row;
        },
        findFirst: async ({ where }: { where: Row }) => {
          const row = challenges.find((item) => item.challengeHash === where.challengeHash && !item.consumedAt);
          if (!row) return null;
          const userRow = users.find((item) => item.id === row.userId);
          return { ...row, user: userRow };
        },
        updateMany: async ({ where, data }: { where: Row; data: Row }) => {
          const row = challenges.find((item) => item.id === where.id && !item.consumedAt);
          if (!row) return { count: 0 };
          Object.assign(row, data);
          return { count: 1 };
        },
      },
    } as never,
  };
}

function otp(consumeResult: () => void = () => undefined) {
  return {
    request: jest.fn(async () => ({ message: "sent" })),
    consume: jest.fn(async () => consumeResult()),
  } as never;
}

const productionConfig = () => config({ NODE_ENV: "production", ALLOW_INITIAL_ADMIN_SEED: "true" });

describe("AdminBootstrapService", () => {
  it("refuses outside production and without the explicit server flag", async () => {
    const { prisma } = fakePrisma();
    const input = { email: EMAIL, phone: PHONE, password: PASSWORD, phoneOtpCode: "123456" };
    await expect(new AdminBootstrapService(prisma, config({ NODE_ENV: "development" }), otp()).bootstrap(input)).rejects.toBeInstanceOf(ForbiddenException);
    await expect(new AdminBootstrapService(prisma, config({ NODE_ENV: "production" }), otp()).bootstrap(input)).rejects.toBeInstanceOf(ForbiddenException);
  });

  it("creates the first super admin only after proving the phone, with Argon2id and an audit row", async () => {
    const { prisma, users, audits } = fakePrisma();
    const service = new AdminBootstrapService(prisma, productionConfig(), otp());
    const result = await service.bootstrap({ email: EMAIL, phone: PHONE, password: PASSWORD, name: "Founder", phoneOtpCode: "123456" });
    expect(result.created).toBe(true);
    expect(users).toHaveLength(1);
    expect(users[0].role).toBe("ADMIN");
    expect(users[0].isSuperAdmin).toBe(true);
    expect(users[0].emailVerifiedAt).toBeInstanceOf(Date);
    expect(users[0].phoneVerifiedAt).toBeInstanceOf(Date);
    expect(String(users[0].passwordHash)).toMatch(/^\$argon2id\$/);
    expect(JSON.stringify(users)).not.toContain(PASSWORD);
    await expect(verifyPassword(PASSWORD, String(users[0].passwordHash))).resolves.toBe(true);
    expect(audits).toHaveLength(1);
    expect(audits[0].action).toBe("ADMIN_PROVISION_BOOTSTRAP");
  });

  it("refuses a wrong or expired phone code without creating an account", async () => {
    const { prisma, users } = fakePrisma();
    const failingOtp = otp(() => {
      throw new BadRequestException("The verification code is incorrect.");
    });
    await expect(
      new AdminBootstrapService(prisma, productionConfig(), failingOtp).bootstrap({
        email: EMAIL,
        phone: PHONE,
        password: PASSWORD,
        phoneOtpCode: "000000",
      }),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(users).toHaveLength(0);
  });

  it("never promotes an existing customer or seller, and refuses a second bootstrap", async () => {
    const customer = {
      id: "customer-1",
      email: EMAIL,
      normalizedEmail: EMAIL,
      phone: PHONE_KEY,
      normalizedPhone: PHONE_KEY,
      role: "CUSTOMER",
      isSuperAdmin: false,
    };
    const { prisma, users } = fakePrisma([customer]);
    await expect(
      new AdminBootstrapService(prisma, productionConfig(), otp()).bootstrap({
        email: EMAIL,
        phone: "01812345679",
        password: PASSWORD,
        phoneOtpCode: "123456",
      }),
    ).rejects.toBeInstanceOf(ConflictException);
    expect(users[0].role).toBe("CUSTOMER");
    expect(users[0].isSuperAdmin).toBe(false);

    const existingSuperAdmin = {
      id: "admin-1",
      email: "other@anan.test",
      normalizedEmail: "other@anan.test",
      role: "ADMIN",
      isSuperAdmin: true,
    };
    const second = fakePrisma([existingSuperAdmin]);
    await expect(
      new AdminBootstrapService(second.prisma, productionConfig(), otp()).bootstrap({
        email: EMAIL,
        phone: PHONE,
        password: PASSWORD,
        phoneOtpCode: "123456",
      }),
    ).rejects.toBeInstanceOf(ConflictException);
    expect(second.users).toHaveLength(1);
  });

  it("keeps the password policy for bootstrap input", async () => {
    const { prisma, users } = fakePrisma();
    expect(checkPasswordStrength("weak", EMAIL).ok).toBe(false);
    await expect(
      new AdminBootstrapService(prisma, productionConfig(), otp()).bootstrap({
        email: EMAIL,
        phone: PHONE,
        password: "weak",
        phoneOtpCode: "123456",
      }),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(users).toHaveLength(0);
  });
});

describe("admin password MFA", () => {
  it("does not issue a session until the phone code is consumed", async () => {
    const hash = await hashPasswordArgon2id(PASSWORD);
    const fake = fakePrisma([
      {
        id: "admin-1",
        name: "Founder",
        email: EMAIL,
        normalizedEmail: EMAIL,
        phone: PHONE_KEY,
        normalizedPhone: PHONE_KEY,
        phoneVerifiedAt: new Date(),
        role: "ADMIN",
        isActive: true,
        isSuperAdmin: true,
        passwordHash: hash,
      },
    ]);
    const wrappedPrisma = {
      ...(fake.prisma as Record<string, unknown>),
      user: {
        findUnique: async () => fake.users[0],
      },
    } as never;
    // The fail-closed MFA gate requires a configured hash/encryption secret;
    // supply it through ConfigService so the test does not depend on the
    // ambient process environment (CI sets no OTP_HASH_SECRET for Jest).
    const service = new AdminLoginService(wrappedPrisma, config({ OTP_HASH_SECRET: "test-secret-for-admin-mfa-spec" }), otp());
    const first = await service.login(EMAIL, PASSWORD);
    expect(first.authenticated).toBe(false);
    expect(first.mfaRequired).toBe(true);
    expect(first.sessionToken).toBeUndefined();
    expect(fake.sessions).toHaveLength(0);
    const second = await service.verifyMfa(first.mfaChallengeToken!, "123456");
    expect(second.authenticated).toBe(true);
    expect(second.sessionToken?.length).toBeGreaterThan(20);
    expect(fake.sessions).toHaveLength(1);
    await expect(service.verifyMfa(first.mfaChallengeToken!, "123456")).rejects.toBeInstanceOf(Error);
  });
});
