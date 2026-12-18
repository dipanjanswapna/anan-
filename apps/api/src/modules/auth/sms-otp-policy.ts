/**
 * Admin-controlled switch for SMS OTP sign-in, phone verification and SMS
 * password reset. Stored in the existing PlatformPolicy table so no migration
 * is needed. Missing row or malformed value means OFF: a deployment without
 * BulkSMSBD credentials must never promise an SMS that cannot be delivered.
 */
export const SMS_OTP_POLICY_KEY = "auth.sms_otp";

type PolicyReader = {
  platformPolicy: {
    findUnique: (args: { where: { key: string }; select: { value: true } }) => Promise<{ value: unknown } | null>;
  };
};

export async function readSmsOtpEnabled(prisma: PolicyReader): Promise<boolean> {
  try {
    const row = await prisma.platformPolicy.findUnique({
      where: { key: SMS_OTP_POLICY_KEY },
      select: { value: true },
    });
    const value = row?.value as { enabled?: unknown } | null | undefined;
    return value?.enabled === true;
  } catch {
    return false;
  }
}
