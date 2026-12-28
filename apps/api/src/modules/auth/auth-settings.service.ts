import { ConflictException, Injectable, Optional } from "@nestjs/common";
import { PrismaService } from "../../database/prisma.service";
import { AdminAccessService } from "./admin-access.service";
import { ADMIN_PERMISSIONS } from "./admin-permissions";
import { OtpDeliveryService } from "./otp-delivery.service";
import { readSmsOtpEnabled, SMS_OTP_POLICY_KEY } from "./sms-otp-policy";
import { lockAdminSessionForWrite } from "../customers/customer-session";

export type SmsOtpStatus = {
  smsOtpEnabled: boolean;
  smsProviderConfigured: boolean;
};

/**
 * Runtime switch for the SMS OTP channel.
 *
 * The stored flag is the single authority for whether SMS sign-in, phone
 * verification and SMS password reset are offered. Turning it on requires a
 * configured SMS provider, so the admin console can never promise codes that
 * the API cannot deliver.
 */
@Injectable()
export class AuthSettingsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly delivery: OtpDeliveryService,
    @Optional() private readonly access?: AdminAccessService,
  ) {}

  private adminAccess(): AdminAccessService {
    return this.access ?? new AdminAccessService(this.prisma);
  }

  async isSmsOtpEnabled(): Promise<boolean> {
    return readSmsOtpEnabled(this.prisma as never);
  }

  async status(): Promise<SmsOtpStatus> {
    const [smsOtpEnabled, smsProviderConfigured] = await Promise.all([
      this.isSmsOtpEnabled(),
      Promise.resolve(this.delivery.isConfigured()),
    ]);
    return { smsOtpEnabled, smsProviderConfigured };
  }

  async setSmsOtpEnabled(authorization: string | undefined, enabled: boolean): Promise<SmsOtpStatus & { message: string }> {
    const actor = await this.adminAccess().require(authorization, ADMIN_PERMISSIONS.PLATFORM_MANAGE);
    if (!actor?.id) throw new ConflictException("Administrator sign-in required.");
    if (enabled && !this.delivery.isConfigured()) {
      throw new ConflictException(
        "SMS provider is not configured. Add BULKSMSBD_API_KEY and BULKSMSBD_SENDER_ID on the API server, deploy, then turn SMS on.",
      );
    }
    const value = { enabled: Boolean(enabled), updatedAt: new Date().toISOString() };
    await this.prisma.$transaction(async (tx) => {
      await lockAdminSessionForWrite(tx, actor.sessionId, ADMIN_PERMISSIONS.PLATFORM_MANAGE);
      await tx.platformPolicy.upsert({
        where: { key: SMS_OTP_POLICY_KEY },
        create: {
          key: SMS_OTP_POLICY_KEY,
          area: "auth",
          name: "SMS OTP sign-in and phone verification",
          description: "Admin switch for SMS login, phone verification and SMS password reset.",
          value,
        },
        update: { value },
      });
      await tx.adminAuditLog.create({
        data: {
          actorUserId: actor.id,
          action: "AUTH_SMS_OTP_UPDATED",
          targetType: "PLATFORM_POLICY",
          targetId: SMS_OTP_POLICY_KEY,
          metadata: { enabled: Boolean(enabled) },
        },
      });
    });
    return {
      ...(await this.status()),
      message: enabled ? "SMS OTP is on." : "SMS OTP is off. Password sign-in still works.",
    };
  }
}
