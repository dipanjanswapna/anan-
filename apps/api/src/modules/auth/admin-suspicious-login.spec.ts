import { HttpException, HttpStatus } from "@nestjs/common";
import { AdminLoginService } from "./admin-login.service";
import { hashPassword } from "./password";

const PASSWORD = "Suspicious-Test-2026!";
process.env.OTP_HASH_SECRET ||= "test-secret-for-suspicious-spec";

const configMock = (values: Record<string, string> = {}) =>
  ({ get: (key: string) => values[key] }) as never;

function makePrisma(opts: {
  user?: any;
  recentFailures?: number;
  distinctIps?: number;
  distinctAccounts?: number;
}) {
  const user = opts.user ?? {
    id: "staff-1",
    name: "Staff",
    email: "staff@anan.test",
    normalizedEmail: "staff@anan.test",
    role: "STAFF",
    isActive: true,
    isSuperAdmin: false,
    passwordHash: null as string | null,
    phone: null,
    normalizedPhone: null,
    phoneVerifiedAt: null,
    emailVerifiedAt: null,
    mfaEnabled: false,
    mfaSecret: null,
    adminPermissions: [] as Array<{ permission: string }>,
  };
  const prisma: any = {
    user: {
      findUnique: async () => user,
      findFirst: async (args: any) => (args?.where?.OR ? null : user),
      create: async ({ data }: any) => { Object.assign(user, data); return user; },
      update: async ({ data }: any) => { Object.assign(user, data); return user; },
      updateMany: async () => ({ count: 1 }),
    },
    customerSession: { create: async ({ data }: any) => data, findFirst: async () => null, updateMany: async () => ({ count: 0 }) },
    adminMfaChallenge: { create: async () => ({}), findFirst: async () => null, updateMany: async () => ({ count: 0 }) },
    mfaRecoveryUsage: { create: async () => ({}) },
    authIdentityLog: {
      create: async () => ({}),
      count: async (args: any) => {
        // account-level failure count
        if (args?.where?.userId === user.id) return opts.recentFailures ?? 0;
        return 0;
      },
      groupBy: async () => {
        const n = opts.distinctIps ?? 1;
        return Array.from({ length: n }, (_, i) => ({ ipAddress: `10.0.0.${i}` }));
      },
      findMany: async () => {
        const n = opts.distinctAccounts ?? 1;
        return Array.from({ length: n }, (_, i) => ({ userId: `u-${i}` }));
      },
    },
    $transaction: async (input: any) => (Array.isArray(input) ? Promise.all(input) : input(prisma)),
  };
  return { prisma, user };
}

describe("Admin suspicious-login detection", () => {
  it("locks out after 5 recent failures for one account", async () => {
    const hash = await hashPassword(PASSWORD);
    const { prisma, user } = makePrisma({ recentFailures: 5 });
    user.passwordHash = hash;
    const svc = new AdminLoginService(prisma, configMock(), undefined as never);
    await expect(svc.login("staff@anan.test", "wrong", "1.2.3.4")).rejects.toBeInstanceOf(HttpException);
    try {
      await svc.login("staff@anan.test", "wrong", "1.2.3.4");
    } catch (e) {
      expect((e as HttpException).getStatus()).toBe(HttpStatus.TOO_MANY_REQUESTS);
    }
  });

  it("blocks distributed attack (3+ distinct IPs)", async () => {
    const hash = await hashPassword(PASSWORD);
    const { prisma, user } = makePrisma({ recentFailures: 0, distinctIps: 3 });
    user.passwordHash = hash;
    const svc = new AdminLoginService(prisma, configMock(), undefined as never);
    await expect(svc.login("staff@anan.test", PASSWORD, "1.2.3.4")).rejects.toBeInstanceOf(HttpException);
  });

  it("blocks credential stuffing (3+ distinct accounts from one IP)", async () => {
    const hash = await hashPassword(PASSWORD);
    const { prisma, user } = makePrisma({ recentFailures: 0, distinctIps: 1, distinctAccounts: 3 });
    user.passwordHash = hash;
    const svc = new AdminLoginService(prisma, configMock(), undefined as never);
    await expect(svc.login("staff@anan.test", PASSWORD, "1.2.3.4")).rejects.toBeInstanceOf(HttpException);
  });

  it("allows normal login when no suspicious pattern", async () => {
    const hash = await hashPassword(PASSWORD);
    const { prisma, user } = makePrisma({ recentFailures: 0, distinctIps: 1, distinctAccounts: 1 });
    user.passwordHash = hash;
    const svc = new AdminLoginService(prisma, configMock(), undefined as never);
    const res = await svc.login("staff@anan.test", PASSWORD, "1.2.3.4");
    expect(res.authenticated).toBe(true);
  });
});
