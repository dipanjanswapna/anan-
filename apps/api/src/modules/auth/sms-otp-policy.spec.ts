import { ForbiddenException } from "@nestjs/common";
import { AuthSettingsService } from "./auth-settings.service";
import { SMS_OTP_POLICY_KEY, readSmsOtpEnabled } from "./sms-otp-policy";
import { assertPhoneVerified } from "../customers/customer-session";

function prismaWithPolicy(value: unknown | null) {
  let current = value;
  const prisma: Record<string, unknown> = {
    platformPolicy: {
      findUnique: jest.fn(async ({ where }: { where: { key: string } }) =>
        where.key === SMS_OTP_POLICY_KEY && current !== null ? { value: current } : null,
      ),
      upsert: jest.fn(async ({ create, update }: { create: { value: unknown }; update: { value: unknown } }) => {
        current = create.value ?? update.value;
        return {};
      }),
    },
    adminAuditLog: { create: jest.fn(async () => ({})) },
    $executeRaw: jest.fn(async () => 1),
    customerSession: {
      findFirst: jest.fn(async () => ({
        userId: "admin-1",
        user: { role: "ADMIN", isActive: true, isSuperAdmin: true, adminPermissions: [] },
      })),
    },
  };
  prisma.$transaction = jest.fn(async (callback: (tx: unknown) => Promise<unknown>) => callback(prisma));
  return prisma as never;
}

describe("SMS OTP admin policy", () => {
  it("defaults to off when the row is missing or malformed", async () => {
    await expect(readSmsOtpEnabled(prismaWithPolicy(null) as never)).resolves.toBe(false);
    await expect(readSmsOtpEnabled(prismaWithPolicy({ enabled: "yes" }) as never)).resolves.toBe(false);
    await expect(readSmsOtpEnabled(prismaWithPolicy({ enabled: true }) as never)).resolves.toBe(true);
  });

  it("refuses to turn SMS on while the provider is not configured", async () => {
    const prisma = prismaWithPolicy(null);
    const access = { require: jest.fn(async () => ({ id: "admin-1", sessionId: "sess-admin" })) };
    const delivery = { isConfigured: () => false };
    const service = new AuthSettingsService(prisma as never, delivery as never, access as never);
    await expect(service.setSmsOtpEnabled("Bearer token", true)).rejects.toThrow(/not configured/i);
  });

  it("turns SMS off without a provider and records an audit entry", async () => {
    const prisma = prismaWithPolicy({ enabled: true });
    const access = { require: jest.fn(async () => ({ id: "admin-1", sessionId: "sess-admin" })) };
    const delivery = { isConfigured: () => false };
    const service = new AuthSettingsService(prisma as never, delivery as never, access as never);
    const result = await service.setSmsOtpEnabled("Bearer token", false);
    expect(result.smsOtpEnabled).toBe(false);
    expect((prisma as { platformPolicy: { upsert: jest.Mock } }).platformPolicy.upsert).toHaveBeenCalled();
    expect((prisma as { adminAuditLog: { create: jest.Mock } }).adminAuditLog.create).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ action: "AUTH_SMS_OTP_UPDATED" }) }),
    );
  });
});

describe("checkout phone gate when SMS OTP is off", () => {
  it("accepts a saved mobile number without SMS verification", async () => {
    const prisma = {
      user: { findUnique: jest.fn(async () => ({ phone: "01712345678", normalizedPhone: "+8801712345678", phoneVerifiedAt: null })) },
      platformPolicy: { findUnique: jest.fn(async () => null) },
    };
    await expect(assertPhoneVerified(prisma as never, "cust-1")).resolves.toBeUndefined();
  });

  it("still asks for a mobile number when the account has none", async () => {
    const prisma = {
      user: { findUnique: jest.fn(async () => ({ phone: null, normalizedPhone: null, phoneVerifiedAt: null })) },
      platformPolicy: { findUnique: jest.fn(async () => null) },
    };
    await expect(assertPhoneVerified(prisma as never, "cust-1")).rejects.toBeInstanceOf(ForbiddenException);
  });
});
