import { ForbiddenException, UnauthorizedException } from "@nestjs/common";
import { ADMIN_PERMISSIONS } from "../auth/admin-permissions";
import { PlatformService } from "./platform.service";

/**
 * Platform admin writes: capability update mirrors its upfront
 * PLATFORM_MANAGE check inside the writing transaction. The SMS-OTP
 * switch delegates to AuthSettingsService, which already guards its
 * write the same way, so here we only prove the delegation is intact.
 */

const TOKEN = `Bearer ${"t".repeat(48)}`;

function liveSession(permissions: string[] = [ADMIN_PERMISSIONS.PLATFORM_MANAGE]) {
  return {
    id: "session-1",
    userId: "admin-1",
    user: {
      id: "admin-1",
      role: "STAFF",
      isSuperAdmin: false,
      adminPermissions: permissions.map((permission) => ({ permission })),
    },
  };
}

function makeService(session: unknown) {
  const tx: any = {
    $executeRaw: jest.fn(async () => [{ locked: true }]),
    customerSession: { findFirst: jest.fn(async () => session) },
    platformCapability: {
      findUnique: jest.fn(async () => ({ id: "cap-1", label: "Social post media" })),
      update: jest.fn(async () => ({
        key: "social.one_media",
        label: "Social post media",
        status: "PARTIAL",
        summary: "A post can hold up to 10 photos or one video.",
        updatedAt: new Date(),
      })),
    },
    adminAuditLog: { create: jest.fn(async () => ({})) },
  };
  const prisma: any = { $transaction: jest.fn(async (fn: any) => fn(tx)) };
  const access: any = {
    require: jest.fn(async () => ({
      id: "admin-1",
      role: "STAFF",
      isSuperAdmin: false,
      permissions: [ADMIN_PERMISSIONS.PLATFORM_MANAGE],
      sessionId: "session-1",
    })),
    anyAdmin: jest.fn(),
  };
  const authSettings: any = {
    setSmsOtpEnabled: jest.fn(async () => ({ smsOtpEnabled: false, smsProviderConfigured: false, message: "off" })),
    status: jest.fn(async () => ({ smsOtpEnabled: false, smsProviderConfigured: false })),
  };
  const service = new PlatformService(prisma, {} as never, {} as never, access, authSettings);
  return { service, tx, authSettings };
}

describe("platform session-revocation guards", () => {
  it("capability update refuses a session revoked after the upfront check, before any write", async () => {
    const { service, tx } = makeService(null);
    await expect(
      service.updateCapability(TOKEN, "social.one_media", {
        status: "PARTIAL",
        summary: "A post can hold up to 10 photos or one video.",
      }),
    ).rejects.toBeInstanceOf(UnauthorizedException);
    expect(tx.platformCapability.update).not.toHaveBeenCalled();
    expect(tx.adminAuditLog.create).not.toHaveBeenCalled();
  });

  it("capability update refuses when PLATFORM_MANAGE was removed after the upfront check", async () => {
    const { service, tx } = makeService(liveSession([]));
    await expect(
      service.updateCapability(TOKEN, "social.one_media", {
        status: "PARTIAL",
        summary: "A post can hold up to 10 photos or one video.",
      }),
    ).rejects.toBeInstanceOf(ForbiddenException);
    expect(tx.platformCapability.update).not.toHaveBeenCalled();
  });

  it("capability update allows a live permitted session", async () => {
    const { service, tx } = makeService(liveSession());
    const result = await service.updateCapability(TOKEN, "social.one_media", {
      status: "PARTIAL",
      summary: "A post can hold up to 10 photos or one video.",
    });
    expect(result.capability.key).toBe("social.one_media");
    expect(tx.platformCapability.update).toHaveBeenCalled();
    expect(tx.adminAuditLog.create).toHaveBeenCalled();
  });

  it("SMS-OTP switch delegates to the already-guarded auth-settings write", async () => {
    const { service, authSettings } = makeService(liveSession());
    await service.updateSmsOtp(TOKEN, false);
    expect(authSettings.setSmsOtpEnabled).toHaveBeenCalledWith(TOKEN, false);
  });
});
