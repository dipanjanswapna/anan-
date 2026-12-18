import { Injectable, Logger } from "@nestjs/common";
import { EmailDeliveryService } from "../outbox/email-delivery.service";

type RateNotice = {
  email: string;
  storeName: string;
  oldRateBps: number;
  newRateBps: number;
  reason?: string | null;
};

/**
 * Best-effort email for a commission rate change. Uses the shared
 * `EmailDeliveryService` (Resend when `RESEND_API_KEY` and `EMAIL_FROM` are
 * set, SMTP otherwise). Without a configured provider it sits idle: the
 * in-app notice is still written. A failed email never fails the rate change.
 */
@Injectable()
export class RateNoticeEmailService {
  private readonly logger = new Logger(RateNoticeEmailService.name);

  constructor(private readonly email: EmailDeliveryService) {}

  enabled() {
    return this.email.isConfigured();
  }

  /** One day before a scheduled rate starts. */
  async sendReminder(input: { email: string; storeName: string; rateBps: number; effectiveAt: Date; reason?: string | null }) {
    if (!this.enabled() || !input.email) return { sent: false as const, reason: "not-configured" };
    const when = input.effectiveAt.toLocaleString("en-GB", { timeZone: "Asia/Dhaka", dateStyle: "medium", timeStyle: "short" });
    return this.post(input.email, `Scheduled commission rate for ${input.storeName}`, [
      `Hello ${input.storeName},`,
      "",
      `This is a reminder: ANAN commission changes to ${(input.rateBps / 100).toFixed(2)}% on ${when} (Dhaka time).`,
      input.reason ? `Reason: ${input.reason}` : "",
      "",
      "You can see your rate in Seller finance.",
      "",
      "ANAN",
    ].filter(Boolean).join("\n"));
  }

  async send(notice: RateNotice) {
    if (!this.enabled() || !notice.email) return { sent: false as const, reason: "not-configured" };
    const oldPercent = (notice.oldRateBps / 100).toFixed(2);
    const newPercent = (notice.newRateBps / 100).toFixed(2);
    return this.post(notice.email, `Commission rate update for ${notice.storeName}`, [
      `Hello ${notice.storeName},`,
      "",
      `ANAN commission changed from ${oldPercent}% to ${newPercent}%.`,
      "Orders delivered before this change keep the old rate.",
      notice.reason ? `Reason: ${notice.reason}` : "",
      "",
      "You can see the updated rate and your earnings in Seller finance.",
      "",
      "ANAN",
    ].filter(Boolean).join("\n"));
  }

  private async post(to: string, subject: string, text: string) {
    try {
      await this.email.send(to, subject, text);
      return { sent: true as const };
    } catch (error) {
      this.logger.warn(`Commission email failed: ${error instanceof Error ? error.message : String(error)}`);
      return { sent: false as const, reason: "delivery-failed" };
    }
  }
}
