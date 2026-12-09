import { BadRequestException, ForbiddenException, UnauthorizedException } from "@nestjs/common";
import type { ConfigService } from "@nestjs/config";
import { PasswordAuthService } from "./password-auth.service";
import { hashPassword } from "./password";
import { assertPhoneVerified } from "../customers/customer-session";

const PASSWORD = "Shopper-Keys-2026!";

type Row = Record<string, unknown> & { id: string };

/** A small in-memory stand-in for the Prisma calls this service makes. */
function fakePrisma(seed: Row[] = []) {
  const users: Row[] = seed.map((row) => ({ ...row }));
  const sessions: Row[] = [];
  const logs: Row[] = [];
  let counter = seed.length;

  const matches = (user: Row, where: Record<string, unknown>): boolean => {
    if (Array.isArray(where.OR)) return (where.OR as Record<string, unknown>[]).some((clause) => matches(user, clause));
    if (where.id !== undefined) return user.id === where.id;
    if (where.normalizedEmail !== undefined) return user.normalizedEmail === where.normalizedEmail;
    if (where.normalizedPhone !== undefined) return user.normalizedPhone === where.normalizedPhone;
    if (where.email !== undefined) return user.email === where.email;
    const phone = where.phone as { in?: string[] } | string | undefined;
    if (phone && typeof phone === "object" && Array.isArray(phone.in)) return phone.in.includes(String(user.phone));
    if (typeof phone === "string") return user.phone === phone;
    if (where.isActive !== undefined) return user.isActive === where.isActive;
    return true;
  };
  const findOne = (where: Record<string, unknown>) => users.find((user) => matches(user, where)) ?? null;

  const prisma = {
    user: {
      findFirst: async ({ where }: { where: Record<string, unknown> }) => findOne(where),
      findUnique: async ({ where }: { where: Record<string, unknown> }) => findOne(where),
      create: async ({ data }: { data: Row }) => {
        const row = {
          isActive: true,
          isSuperAdmin: false,
          emailVerifiedAt: null,
          phoneVerifiedAt: null,
          failedLoginCount: 0,
          lockedUntil: null,
          sellerProfile: null,
          ...data,
          id: `user-${++counter}`,
        } as Row;
        users.push(row);
        return row;
      },
      update: async ({ where, data }: { where: { id: string }; data: Partial<Row> }) => {
        const row = users.find((user) => user.id === where.id);
        if (!row) throw new Error("missing user");
        Object.assign(row, data);
        return row;
      },
    },
    customerSession: {
      create: async ({ data }: { data: Row }) => {
        sessions.push({ ...data, id: `session-${sessions.length + 1}` });
        return data;
      },
      findFirst: async () => null,
      updateMany: async () => ({ count: 1 }),
    },
    authIdentityLog: {
      create: async ({ data }: { data: Row }) => {
        logs.push(data);
        return data;
      },
    },
    $transaction: async (input: unknown) =>
      Array.isArray(input) ? Promise.all(input) : (input as (tx: never) => Promise<unknown>)(prisma as never),
  };
  return { prisma: prisma as never, users, sessions, logs };
}

function config(values: Record<string, string> = {}): ConfigService {
  return { get: (key: string) => values[key] } as unknown as ConfigService;
}

function otpStub() {
  return { request: jest.fn(async () => ({ message: "sent" })), consume: jest.fn(async () => undefined) };
}

describe("PasswordAuthService", () => {
  it("creates one CUSTOMER account with a hashed password and a session", async () => {
    const { prisma, users, sessions } = fakePrisma();
    const service = new PasswordAuthService(prisma, config(), otpStub() as never);
    const result = await service.signup({ name: "Ayesha", email: "Ayesha@Example.com", password: PASSWORD });

    expect(result.user.role).toBe("CUSTOMER");
    expect(users[0].normalizedEmail).toBe("ayesha@example.com");
    expect(String(users[0].passwordHash)).toMatch(/^scrypt\$/);
    expect(JSON.stringify(users[0])).not.toContain(PASSWORD);
    expect(sessions).toHaveLength(1);
    expect(result.sessionToken.length).toBeGreaterThan(20);
    expect(result.requiresPhoneVerification).toBe(false);
  });

  it("refuses a second account with the same phone or email", async () => {
    const { prisma } = fakePrisma();
    const service = new PasswordAuthService(prisma, config(), otpStub() as never);
    await service.signup({ phone: "01712345678", password: PASSWORD });
    await expect(service.signup({ phone: "+8801712345678", password: PASSWORD })).rejects.toBeInstanceOf(BadRequestException);
    await expect(service.signup({ email: "a@b.com", password: PASSWORD })).resolves.toBeTruthy();
    await expect(service.signup({ email: "A@B.com", password: PASSWORD })).rejects.toBeInstanceOf(BadRequestException);
  });

  it("signs one account in through either identity", async () => {
    const hash = await hashPassword(PASSWORD);
    const { prisma } = fakePrisma([
      {
        id: "user-1",
        email: "ayesha@example.com",
        normalizedEmail: "ayesha@example.com",
        phone: "01712345678",
        normalizedPhone: "+8801712345678",
        passwordHash: hash,
        role: "CUSTOMER",
        isActive: true,
        isSuperAdmin: false,
        emailVerifiedAt: null,
        phoneVerifiedAt: null,
        failedLoginCount: 0,
        lockedUntil: null,
        sellerProfile: null,
      },
    ]);
    const service = new PasswordAuthService(prisma, config(), otpStub() as never);
    const byEmail = await service.login({ identifier: "AYESHA@example.com", password: PASSWORD });
    const byPhone = await service.login({ identifier: "+8801712345678", password: PASSWORD });
    expect(byEmail.user.id).toBe("user-1");
    expect(byPhone.user.id).toBe("user-1");
    expect(byEmail.sessionToken).not.toBe(byPhone.sessionToken);
  });

  it("rejects a wrong password and counts the failure", async () => {
    const hash = await hashPassword(PASSWORD);
    const { prisma, users } = fakePrisma([
      {
        id: "user-1",
        email: "ayesha@example.com",
        normalizedEmail: "ayesha@example.com",
        passwordHash: hash,
        role: "CUSTOMER",
        isActive: true,
        failedLoginCount: 0,
        lockedUntil: null,
        sellerProfile: null,
      },
    ]);
    const service = new PasswordAuthService(prisma, config(), otpStub() as never);
    await expect(service.login({ identifier: "ayesha@example.com", password: "Wrong-Password-2026!" })).rejects.toBeInstanceOf(
      UnauthorizedException,
    );
    expect(users[0].failedLoginCount).toBe(1);
  });

  it("refuses a suspended account even with the right password", async () => {
    const hash = await hashPassword(PASSWORD);
    const { prisma } = fakePrisma([
      {
        id: "user-1",
        email: "ayesha@example.com",
        normalizedEmail: "ayesha@example.com",
        passwordHash: hash,
        role: "CUSTOMER",
        isActive: false,
        failedLoginCount: 0,
        lockedUntil: null,
        sellerProfile: null,
      },
    ]);
    const service = new PasswordAuthService(prisma, config(), otpStub() as never);
    await expect(service.login({ identifier: "ayesha@example.com", password: PASSWORD })).rejects.toBeInstanceOf(ForbiddenException);
  });

  it("keeps workspaces apart: a customer cannot open the admin console", async () => {
    const hash = await hashPassword(PASSWORD);
    const { prisma } = fakePrisma([
      {
        id: "user-1",
        email: "ayesha@example.com",
        normalizedEmail: "ayesha@example.com",
        passwordHash: hash,
        role: "CUSTOMER",
        isActive: true,
        failedLoginCount: 0,
        lockedUntil: null,
        sellerProfile: null,
      },
    ]);
    const service = new PasswordAuthService(prisma, config(), otpStub() as never);
    await expect(service.login({ identifier: "ayesha@example.com", password: PASSWORD, workspace: "ADMIN" })).rejects.toBeInstanceOf(
      ForbiddenException,
    );
  });

  it("defaults to verifying before the first purchase and honours ON_SIGNUP", async () => {
    const { prisma } = fakePrisma();
    expect(new PasswordAuthService(prisma, config(), otpStub() as never).verificationPolicy).toBe("BEFORE_FIRST_PURCHASE");
    expect(
      new PasswordAuthService(prisma, config({ OTP_VERIFICATION_POLICY: "ON_SIGNUP" }), otpStub() as never).verificationPolicy,
    ).toBe("ON_SIGNUP");
  });

  it("sends the code at sign-up only under ON_SIGNUP, and never blocks the account on a delivery failure", async () => {
    const underSignup = otpStub();
    const { prisma } = fakePrisma();
    const created = await new PasswordAuthService(prisma, config({ OTP_VERIFICATION_POLICY: "ON_SIGNUP" }), underSignup as never).signup({
      phone: "01712345678",
      password: PASSWORD,
    });
    expect(underSignup.request).toHaveBeenCalledTimes(1);
    expect(created.otpSent).toBe(true);
    expect(created.requiresPhoneVerification).toBe(true);

    const failing = { request: jest.fn(async () => Promise.reject(new Error("down"))), consume: jest.fn() };
    const second = await new PasswordAuthService(fakePrisma().prisma, config({ OTP_VERIFICATION_POLICY: "ON_SIGNUP" }), failing as never).signup({
      phone: "01712345679",
      password: PASSWORD,
    });
    expect(second.otpSent).toBe(false);
    expect(second.user.id).toBeTruthy();
  });

  it("marks a changed number unverified", async () => {
    const hash = await hashPassword(PASSWORD);
    const { prisma, users } = fakePrisma([
      {
        id: "user-1",
        phone: "01712345678",
        normalizedPhone: "+8801712345678",
        passwordHash: hash,
        role: "CUSTOMER",
        isActive: true,
        phoneVerifiedAt: new Date(),
        sellerProfile: null,
      },
    ]);
    const service = new PasswordAuthService(prisma, config(), otpStub() as never);
    const result = await service.changePhone("user-1", { phone: "01812345678", password: PASSWORD });
    expect(result.user.phone).toBe("+8801812345678");
    expect(users[0].phoneVerifiedAt).toBeNull();
  });
});

describe("checkout phone gate", () => {
  const prismaWith = (phoneVerifiedAt: Date | null, phone: string | null = "+8801712345678") =>
    ({ user: { findUnique: async () => ({ phone, normalizedPhone: phone, phoneVerifiedAt }) } }) as never;

  it("refuses an order when the number is not verified", async () => {
    await expect(assertPhoneVerified(prismaWith(null), "user-1")).rejects.toMatchObject({
      response: { code: "PHONE_UNVERIFIED" },
    });
  });

  it("allows an order after the number is verified", async () => {
    await expect(assertPhoneVerified(prismaWith(new Date()), "user-1")).resolves.toBeUndefined();
  });
});
