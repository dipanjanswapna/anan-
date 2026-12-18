import { AdminLoginService } from "./admin-login.service";
import { hashPassword } from "./password";

const PASSWORD = "Hardening-Test-2026!";
process.env.OTP_HASH_SECRET ||= "test-secret-for-admin-totp-setup-spec";

const configMock = (values: Record<string, string> = {}) =>
  ({ get: (key: string) => values[key] }) as never;

const otpMock = () => ({ request: jest.fn(async () => ({ message: "sent" })), consume: jest.fn(async () => undefined), smsConfigured: false });

describe("Admin first-time TOTP setup is no longer forced at login", () => {
  it("allows admin password login when 2FA is off by default", async () => {
    const hash = await hashPassword(PASSWORD);
    const prisma: any = {
      user: {
        findUnique: async () => ({
          id: "admin-1",
          name: "Admin",
          email: "admin@anan.test",
          normalizedEmail: "admin@anan.test",
          role: "ADMIN",
          isActive: true,
          isSuperAdmin: true,
          passwordHash: hash,
          phone: null,
          normalizedPhone: null,
          phoneVerifiedAt: null,
          mfaEnabled: false,
          mfaSecret: null,
          mfaEnrolledAt: null,
          mfaRecoveryCodes: null,
          adminPermissions: [],
        }),
        findFirst: async () => null,
        update: async ({ data }: any) => data,
        updateMany: async () => ({ count: 1 }),
      },
      customerSession: { create: async ({ data }: any) => data, findFirst: async () => null, updateMany: async () => ({ count: 0 }) },
      adminMfaChallenge: { create: async () => ({}), findFirst: async () => null, updateMany: async () => ({ count: 0 }) },
      mfaRecoveryUsage: { create: async () => ({}) },
      authIdentityLog: { create: async () => ({}) },
      adminAuditLog: { create: async () => ({}) },
      $transaction: async (input: any) => (Array.isArray(input) ? Promise.all(input) : input(prisma)),
    };
    const service = new AdminLoginService(prisma, configMock(), otpMock() as never);
    const result = await service.login("admin@anan.test", PASSWORD);
    expect(result.authenticated).toBe(true);
    expect(result.sessionToken).toBeTruthy();
  });
});
