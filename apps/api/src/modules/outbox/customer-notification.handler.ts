import { Injectable, Logger } from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { PrismaService } from "../../database/prisma.service";
import { OtpDeliveryService } from "../auth/otp-delivery.service";
import { upsertByDedupeKey } from "./dedupe-upsert";
import { EmailDeliveryService } from "./email-delivery.service";

/**
 * Customer transactional notification for a placed order: SMS + email to the
 * buyer, recorded per channel in CustomerNotification with a stable dedupe
 * key (`customer-notif:{orderId}:{channel}`), so an at-least-once outbox
 * redelivery can never send twice.
 *
 * Failure policy differs by cause:
 * - Provider not configured (no SMS gateway / no SMTP): the row is SKIPPED
 *   and the handler returns normally. Nobody is at fault and the order must
 *   not dead-letter for a missing marketing provider.
 * - Provider configured but the send fails, or no recipient exists: the row
 *   is FAILED with the error and the handler throws, so the outbox retries
 *   with backoff and eventually dead-letters with an admin alert.
 * - No phone/email on the account: that channel is SKIPPED (nothing to send
 *   to), the other channel still proceeds.
 *
 * Called from the ORDER_PLACED handler after the operations notification is
 * written, in the same outbox delivery, so there is exactly one trigger.
 */
@Injectable()
export class CustomerNotificationHandler {
  private readonly logger = new Logger(CustomerNotificationHandler.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly sms: OtpDeliveryService,
    private readonly email: EmailDeliveryService,
  ) {}

  private formatBdt(amountPaisa: string): string {
    const paisa = BigInt(amountPaisa);
    const whole = paisa / 100n;
    const fraction = (paisa % 100n).toString().padStart(2, "0");
    return `৳${whole.toLocaleString("en-US")}.${fraction}`;
  }

  async notifyOrderPlaced(orderId: string, totalPaisa: string, itemCount: number): Promise<void> {
    const order = await this.prisma.order.findUnique({
      where: { id: orderId },
      select: {
        id: true,
        userId: true,
        user: { select: { id: true, name: true, phone: true, email: true } },
      },
    });
    if (!order) throw new Error(`ORDER_PLACED customer notification: order ${orderId} not found.`);
    const user = order.user;
    const amount = this.formatBdt(totalPaisa);

    // --- SMS ---------------------------------------------------------------
    const smsDedupeKey = `customer-notif:${orderId}:SMS`;
    const smsBody = `ANAN: Thank you! Your order ${orderId} is confirmed. Total ${amount} for ${itemCount} item(s). We will update you as it ships.`;
    if (!user.phone) {
      await this.record(order.userId, orderId, "SMS", smsDedupeKey, "", null, smsBody, null, "SKIPPED", "No phone number on the customer account.");
    } else if (!this.sms.isConfigured()) {
      await this.record(order.userId, orderId, "SMS", smsDedupeKey, user.phone, null, smsBody, null, "SKIPPED", "SMS provider is not configured in this environment.");
      this.logger.warn(`Customer SMS skipped for order ${orderId}: provider not configured.`);
    } else {
      try {
        await this.sms.sendText(user.phone, smsBody);
        await this.record(order.userId, orderId, "SMS", smsDedupeKey, user.phone, null, smsBody, this.sms.provider, "SENT", null);
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        await this.record(order.userId, orderId, "SMS", smsDedupeKey, user.phone, null, smsBody, this.sms.provider, "FAILED", message);
        throw error;
      }
    }

    // --- Email -------------------------------------------------------------
    const emailDedupeKey = `customer-notif:${orderId}:EMAIL`;
    const subject = `ANAN order confirmed — ${orderId}`;
    const emailBody = [
      `Hello ${user.name ?? "there"},`,
      "",
      `Thank you for your order. Order ${orderId} is confirmed.`,
      `Total paid/payable: ${amount} (${itemCount} item(s)).`,
      "",
      "We will email you again when your order ships. You can track it from your ANAN account orders page.",
      "",
      "— ANAN",
    ].join("\n");
    if (!user.email) {
      await this.record(order.userId, orderId, "EMAIL", emailDedupeKey, "", subject, emailBody, null, "SKIPPED", "No email address on the customer account.");
    } else if (!this.email.isConfigured()) {
      await this.record(order.userId, orderId, "EMAIL", emailDedupeKey, user.email, subject, emailBody, null, "SKIPPED", "Email provider is not configured in this environment.");
      this.logger.warn(`Customer email skipped for order ${orderId}: provider not configured.`);
    } else {
      try {
        await this.email.send(user.email, subject, emailBody);
        await this.record(order.userId, orderId, "EMAIL", emailDedupeKey, user.email, subject, emailBody, this.email.providerName(), "SENT", null);
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        await this.record(order.userId, orderId, "EMAIL", emailDedupeKey, user.email, subject, emailBody, this.email.providerName(), "FAILED", message);
        throw error;
      }
    }
  }

  private async record(
    userId: string,
    orderId: string,
    channel: "SMS" | "EMAIL",
    dedupeKey: string,
    recipient: string,
    subject: string | null,
    body: string,
    provider: string | null,
    status: "SENT" | "FAILED" | "SKIPPED",
    error: string | null,
  ): Promise<void> {
    const data: Prisma.CustomerNotificationCreateInput = {
      user: { connect: { id: userId } },
      order: { connect: { id: orderId } },
      channel,
      status,
      dedupeKey,
      recipient,
      subject,
      body,
      provider,
      error: error ? error.slice(0, 500) : null,
      sentAt: status === "SENT" ? new Date() : null,
    };
    await upsertByDedupeKey(() =>
      this.prisma.customerNotification.upsert({
        where: { dedupeKey },
        create: data,
        update: {},
      }),
    );
  }
}
