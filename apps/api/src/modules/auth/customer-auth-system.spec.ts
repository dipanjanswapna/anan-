import { BadRequestException, UnauthorizedException } from "@nestjs/common";
import { createHash } from "node:crypto";
import { CustomerTotpService } from "./customer-totp.service";
import { hashPassword, verifyPassword } from "./password";
import { PasswordAuthService } from "./password-auth.service";
import { issueSession, MAX_CUSTOMER_ACTIVE_SESSIONS } from "./session-issue";
import {
  encryptTotpSecret,
  generateRecoveryCodes,
  generateTotpSecret,
  hashRecoveryCode,
  serializeRecoveryCodes,
  totpCode,
} from "./mfa";

const PASSWORD = "Customer-Auth-2026!";
process.env.OTP_HASH_SECRET ||= "customer-auth-spec-secret";
process.env.MFA_ENCRYPTION_SECRET ||= "customer-auth-spec-mfa-secret";

const configMock = (values: Record<string, string> = {}) =>
  ({ get: (key: string) => values[key] }) as never;

function sha256(value: string) {
  return createHash("sha256").update(value).digest("hex");
}

const emailMock = () => {
  const sent: Array<{ to: string; subject: string; text: string }> = [];
  return {
    sent,
    isConfigured: () => true,
    isMockActive: () => false,
    providerName: () => "mock",
    send: async (to: string, subject: string, text: string) => {
      sent.push({ to, subject, text });
    },
  };
};

function signupPrisma() {
  const user = {
    id: "cust-signup",
    name: "New Customer",
    email: "new@example.com",
    normalizedEmail: "new@example.com",
    phone: null as string | null,
    normalizedPhone: null as string | null,
    role: "CUSTOMER",
    isSuperAdmin: false,
    emailVerifiedAt: null as Date | null,
    phoneVerifiedAt: null as Date | null,
    passwordHash: null as string | null,
  };
  const sessions: Array<Record<string, unknown>> = [];
  const prisma: any = {
    user: {
      findFirst: async () => null,
      create: async ({ data }: any) => {
        Object.assign(user, data);
        return user;
      },
      findUnique: async () => user,
      update: async ({ data }: any) => {
        Object.assign(user, data);
        return user;
      },
    },
    customerSession: {
      create: async ({ data }: any) => {
        sessions.push(data);
        return data;
      },
    },
    creatorProfile: { findUnique: async () => null, create: async () => { throw new Error("skip"); } },
    authIdentityLog: { create: async () => ({}) },
    $transaction: async (input: any) => (Array.isArray(input) ? Promise.all(input) : input(prisma)),
  };
  return { prisma, user, sessions };
}

describe("Customer signup and email verification", () => {
  it("creates the customer, hashes the password, sends welcome and verification without SMS OTP", async () => {
    const { prisma, user, sessions } = signupPrisma();
    const otp = { request: jest.fn(), consume: jest.fn() };
    const verification = { requestForUser: jest.fn(async () => ({ sent: true, message: "sent" })) };
    const emails = { sendWelcome: jest.fn(async () => true) };
    const service = new PasswordAuthService(
      prisma,
      configMock(),
      otp as never,
      undefined,
      verification as never,
      undefined,
      emails as never,
      undefined,
    );
    const result: any = await service.signup({ name: "New Customer", email: "New@Example.com", password: PASSWORD }, "203.0.113.10");
    expect(user.email).toBe("new@example.com");
    expect(String(user.passwordHash)).toMatch(/^\$argon2id\$/);
    expect(await verifyPassword(PASSWORD, String(user.passwordHash))).toBe(true);
    expect(sessions).toHaveLength(1);
    expect(verification.requestForUser).toHaveBeenCalledWith("cust-signup");
    expect(emails.sendWelcome).toHaveBeenCalledWith({ id: "cust-signup", email: "new@example.com" });
    expect(otp.request).not.toHaveBeenCalled();
    expect(result.verificationEmailSent).toBe(true);
    expect(result.otpSent).toBe(false);
  });

  it("refuses a duplicate email and a weak password", async () => {
    const { prisma } = signupPrisma();
    prisma.user.findFirst = async () => ({ id: "existing" });
    const service = new PasswordAuthService(prisma, configMock(), {} as never);
    await expect(service.signup({ email: "taken@example.com", password: PASSWORD })).rejects.toBeInstanceOf(BadRequestException);
    prisma.user.findFirst = async () => null;
    await expect(service.signup({ email: "weak@example.com", password: "short" })).rejects.toBeInstanceOf(BadRequestException);
  });
});

function resetPrisma() {
  const user = {
    id: "cust-reset",
    email: "buyer@example.com",
    normalizedEmail: "buyer@example.com",
    isActive: true,
    passwordHash: "scrypt$old",
    mfaEnabled: true,
    mfaSecret: "encrypted-secret",
    mfaEnrolledAt: new Date(),
    mfaRecoveryCodes: "hash",
  };
  const tokens: any[] = [];
  let sessionRevocations = 0;
  let userUpdates = 0;
  const prisma: any = {
    user: {
      findFirst: async ({ where }: any) => (where?.normalizedEmail === user.normalizedEmail && where?.isActive !== false ? { id: user.id, email: user.email } : null),
      findUnique: async ({ where }: any) => {
        if (where?.id === user.id) return user;
        return null;
      },
      update: async ({ data }: any) => {
        userUpdates += 1;
        Object.assign(user, data);
        return user;
      },
    },
    passwordResetToken: {
      findFirst: async ({ where }: any) =>
        tokens.find((token) => token.userId === where.userId && token.createdAt > where.createdAt.gt) ?? null,
      create: async ({ data }: any) => {
        const row = { id: `prt-${tokens.length + 1}`, usedAt: null, createdAt: new Date(), ...data };
        tokens.push(row);
        return row;
      },
      updateMany: async ({ where, data }: any) => {
        let count = 0;
        for (const row of tokens) {
          if (where.userId && row.userId !== where.userId) continue;
          if (where.usedAt === null && row.usedAt !== null) continue;
          if (where.id && row.id !== where.id) continue;
          if (where.expiresAt?.gt && !(row.expiresAt > where.expiresAt.gt)) continue;
          Object.assign(row, data);
          count += 1;
        }
        return { count };
      },
      findUnique: async ({ where }: any) => {
        const row = tokens.find((token) => token.tokenHash === where.tokenHash);
        if (!row) return null;
        return { ...row, user: { id: user.id, email: user.email, isActive: user.isActive } };
      },
    },
    customerSession: {
      // Locked bulk revoke selects target ids first, then writes revokedAt.
      findMany: async () => [{ id: "sess-1" }, { id: "sess-2" }],
      updateMany: async () => {
        sessionRevocations += 1;
        return { count: 2 };
      },
    },
    $executeRaw: async () => [{ locked: true }],
    authIdentityLog: { create: async () => ({}) },
    $transaction: async (input: any) => (Array.isArray(input) ? Promise.all(input) : input(prisma)),
  };
  return {
    prisma,
    user,
    tokens,
    stats: () => ({ sessionRevocations, userUpdates }),
  };
}

describe("Forgot password and reset link", () => {
  it("sends a generic answer, stores only the token hash, applies cooldown and resets once", async () => {
    const { prisma, user, tokens, stats } = resetPrisma();
    const emails = { sendPasswordReset: jest.fn(async () => true), sendPasswordChanged: jest.fn(async () => true) };
    const service = new PasswordAuthService(prisma, configMock(), {} as never, undefined, undefined, undefined, emails as never);

    const unknown = await service.requestPasswordReset("nobody@example.com");
    expect(String(unknown.message)).toMatch(/If an account exists/i);
    expect(emails.sendPasswordReset).not.toHaveBeenCalled();

    const first = await service.requestPasswordReset("Buyer@Example.com");
    expect(String(first.message)).toMatch(/If an account exists/i);
    expect(tokens).toHaveLength(1);
    expect(emails.sendPasswordReset).toHaveBeenCalledTimes(1);
    const rawToken = (emails.sendPasswordReset.mock.calls[0] as unknown as [unknown, string])[1];
    expect(tokens[0].tokenHash).toBe(sha256(rawToken));
    expect(tokens[0].tokenHash).not.toContain(rawToken);
    expect(tokens[0].expiresAt.getTime() - Date.now()).toBeGreaterThan(29 * 60 * 1000);
    expect(tokens[0].expiresAt.getTime() - Date.now()).toBeLessThanOrEqual(30 * 60 * 1000);

    // Same-account cooldown: generic answer, no second mail or token.
    await service.requestPasswordReset("buyer@example.com");
    expect(tokens).toHaveLength(1);
    expect(emails.sendPasswordReset).toHaveBeenCalledTimes(1);

    await expect(service.validatePasswordResetToken(rawToken)).resolves.toEqual({ valid: true, expiresAt: expect.any(String) });
    await expect(service.resetPassword({ token: rawToken, newPassword: "weak" })).rejects.toBeInstanceOf(BadRequestException);
    expect(tokens[0].usedAt).toBeNull();

    const reset = await service.resetPassword({ token: rawToken, newPassword: PASSWORD });
    expect(reset.message).toMatch(/updated/i);
    expect(user.passwordHash).toMatch(/^\$argon2id\$/);
    expect(await verifyPassword(PASSWORD, user.passwordHash)).toBe(true);
    expect(stats().sessionRevocations).toBeGreaterThanOrEqual(1);
    expect(user.mfaEnabled).toBe(true);
    expect(user.mfaSecret).toBe("encrypted-secret");
    expect(tokens[0].usedAt).toBeInstanceOf(Date);
    expect(emails.sendPasswordChanged).toHaveBeenCalledWith("cust-reset");

    await expect(service.resetPassword({ token: rawToken, newPassword: "Another-Strong-2026!" })).rejects.toBeInstanceOf(BadRequestException);
    await expect(service.validatePasswordResetToken(rawToken)).rejects.toBeInstanceOf(BadRequestException);
  });

  it("rejects an expired or unknown token", async () => {
    const { prisma, tokens } = resetPrisma();
    const emails = { sendPasswordReset: jest.fn(async () => true), sendPasswordChanged: jest.fn(async () => true) };
    const service = new PasswordAuthService(prisma, configMock(), {} as never, undefined, undefined, undefined, emails as never);
    await expect(service.validatePasswordResetToken("unknown-token-value-123456")).rejects.toBeInstanceOf(BadRequestException);
    await service.requestPasswordReset("buyer@example.com");
    const rawToken = (emails.sendPasswordReset.mock.calls[0] as unknown as [unknown, string])[1];
    tokens[0].expiresAt = new Date(Date.now() - 1000);
    await expect(service.resetPassword({ token: rawToken, newPassword: PASSWORD })).rejects.toBeInstanceOf(BadRequestException);
  });
});

function totpPrisma(options: { mfaEnabled: boolean; secret: string; recoveryCodes: string | null }) {
  const user: any = {
    id: "cust-2fa",
    name: "Two Factor",
    email: "twofactor@example.com",
    phone: null,
    role: "CUSTOMER",
    isSuperAdmin: false,
    isActive: true,
    emailVerifiedAt: new Date(),
    phoneVerifiedAt: null,
    passwordHash: null as string | null,
    mfaEnabled: options.mfaEnabled,
    mfaSecret: options.secret,
    mfaEnrolledAt: null as Date | null,
    mfaRecoveryCodes: options.recoveryCodes,
    sellerProfile: null,
  };
  const challenges: any[] = [];
  const prisma: any = {
    user: {
      findUnique: async () => user,
      findFirst: async () => user,
      updateMany: async ({ where, data }: any) => {
        if (where.id !== user.id) return { count: 0 };
        if (where.mfaRecoveryCodes !== undefined && user.mfaRecoveryCodes !== where.mfaRecoveryCodes) return { count: 0 };
        Object.assign(user, data);
        return { count: 1 };
      },
      update: async ({ data }: any) => {
        Object.assign(user, data);
        return user;
      },
    },
    adminMfaChallenge: {
      create: async ({ data }: any) => {
        const row = { id: `chal-${challenges.length + 1}`, consumedAt: null, failedAttempts: 0, ...data };
        challenges.push(row);
        return row;
      },
      findFirst: async ({ where }: any) => {
        const row = challenges.find(
          (item) =>
            item.challengeHash === where.challengeHash &&
            item.method === where.method &&
            item.consumedAt === null &&
            item.expiresAt > where.expiresAt.gt,
        );
        return row ? { ...row, user } : null;
      },
      updateMany: async ({ where, data }: any) => {
        let count = 0;
        for (const row of challenges) {
          if (where.id && row.id !== where.id) continue;
          if (where.consumedAt === null && row.consumedAt !== null) continue;
          Object.assign(row, data);
          count += 1;
        }
        return { count };
      },
    },
    mfaRecoveryUsage: { create: async () => ({}) },
    authIdentityLog: { create: async () => ({}) },
    $executeRaw: async () => 1,
  };
  prisma.$transaction = async (fn: (tx: unknown) => Promise<unknown>) => fn(prisma);
  return { prisma, user, challenges };
}

describe("Customer TOTP login challenge and recovery", () => {
  it("requires the authenticator code and accepts each recovery code once", async () => {
    const secret = generateTotpSecret();
    const codes = generateRecoveryCodes(2);
    const entries = codes.map((code) => ({ hash: hashRecoveryCode(code), usedAt: null }));
    const { prisma, user } = totpPrisma({
      mfaEnabled: true,
      secret: encryptTotpSecret(secret),
      recoveryCodes: serializeRecoveryCodes(entries),
    });
    const service = new CustomerTotpService(prisma);
    const auth = `Bearer ${"a".repeat(48)}`;

    const first = await service.createLoginChallenge(user, false);
    expect(first?.mfaRequired).toBe(true);
    expect(first?.mfaChallengeToken).toEqual(expect.any(String));

    await expect(service.verifyLoginChallenge(first!.mfaChallengeToken, "000000")).rejects.toBeInstanceOf(UnauthorizedException);
    const verified = await service.verifyLoginChallenge(first!.mfaChallengeToken, totpCode(secret));
    expect(verified.user.id).toBe("cust-2fa");
    expect(verified.rememberDevice).toBe(false);
    await expect(service.verifyLoginChallenge(first!.mfaChallengeToken, totpCode(secret))).rejects.toBeInstanceOf(UnauthorizedException);

    const second = await service.createLoginChallenge(user, true);
    const recovered = await service.verifyLoginChallenge(second!.mfaChallengeToken, codes[0]);
    expect(recovered.rememberDevice).toBe(true);

    const third = await service.createLoginChallenge(user, true);
    await expect(service.verifyLoginChallenge(third!.mfaChallengeToken, codes[0])).rejects.toBeInstanceOf(UnauthorizedException);
    const reusedChallenge = await service.verifyLoginChallenge(third!.mfaChallengeToken, codes[1]);
    expect(reusedChallenge.user.id).toBe("cust-2fa");
    void auth;
  });

  it("refuses enrolment before email verification and without the right password", async () => {
    const secret = generateTotpSecret();
    const { prisma, user } = totpPrisma({ mfaEnabled: false, secret: encryptTotpSecret(secret), recoveryCodes: null });
    const sessionHash = sha256("s".repeat(48));
    prisma.customerSession = {
      findFirst: async () => ({ id: "session-1", userId: user.id, user: { role: "CUSTOMER", isActive: true } }),
      updateMany: async () => ({ count: 0 }),
    };
    user.passwordHash = await hashPassword(PASSWORD);
    const service = new CustomerTotpService(prisma);
    const auth = `Bearer ${"s".repeat(48)}`;
    await expect(service.begin(auth, PASSWORD)).resolves.toEqual(expect.objectContaining({ secret: expect.any(String), otpauthUri: expect.stringContaining("otpauth://totp/") }));
    user.emailVerifiedAt = null;
    await expect(service.begin(auth, PASSWORD)).rejects.toThrow(/Verify your email/i);
    user.emailVerifiedAt = new Date();
    await expect(service.begin(auth, "Wrong-Password-2026!")).rejects.toBeInstanceOf(UnauthorizedException);
    expect(sessionHash).toBe(sha256("s".repeat(48)));
  });
});

describe("Two-device session limit", () => {
  it("revokes the oldest session when a third device signs in", async () => {
    const rows: Array<{ id: string; userId: string; tokenHash: string; expiresAt: Date; revokedAt: Date | null; createdAt: Date }> = [];
    let clock = 0;
    const prisma: any = {
      $executeRaw: async () => 1,
      customerSession: {
        findMany: async ({ where }: any) =>
          rows
            .filter((row) => row.userId === where.userId && row.revokedAt === null && row.expiresAt > where.expiresAt.gt)
            .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())
            .map((row) => ({ id: row.id })),
        updateMany: async ({ where, data }: any) => {
          let count = 0;
          for (const row of rows) {
            if (row.userId !== where.userId || row.revokedAt !== null) continue;
            if (where.id?.notIn?.includes(row.id)) continue;
            row.revokedAt = data.revokedAt;
            count += 1;
          }
          return { count };
        },
        create: async ({ data }: any) => {
          clock += 1;
          const row = { id: `sess-${clock}`, createdAt: new Date(Date.now() + clock * 1000), revokedAt: null, ...data };
          rows.push(row);
          return row;
        },
      },
    };
    prisma.$transaction = async (callback: (tx: unknown) => Promise<unknown>) => callback(prisma);

    const a = await issueSession(prisma, "cust-device", { maxActiveSessions: MAX_CUSTOMER_ACTIVE_SESSIONS });
    const b = await issueSession(prisma, "cust-device", { maxActiveSessions: MAX_CUSTOMER_ACTIVE_SESSIONS });
    expect(rows.filter((row) => row.revokedAt === null)).toHaveLength(2);
    const c = await issueSession(prisma, "cust-device", { maxActiveSessions: MAX_CUSTOMER_ACTIVE_SESSIONS });
    const active = rows.filter((row) => row.revokedAt === null);
    expect(active).toHaveLength(2);
    const activeHashes = active.map((row) => row.tokenHash);
    expect(activeHashes).not.toContain(sha256(a.sessionToken));
    expect(activeHashes).toEqual(expect.arrayContaining([sha256(b.sessionToken), sha256(c.sessionToken)]));
  });
});
