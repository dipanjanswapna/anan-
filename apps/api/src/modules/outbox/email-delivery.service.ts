import { Injectable, Logger, ServiceUnavailableException } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import * as nodemailer from "nodemailer";

/**
 * Transactional email delivery over SMTP (env-configured). Fail-closed like
 * the OTP path: when SMTP_HOST/SMTP_FROM are missing the provider reports
 * unconfigured and `send()` throws, so an outbox handler can record SKIPPED
 * instead of pretending a mail went out. In `mock` mode (NODE_ENV not
 * production and EMAIL_PROVIDER=mock) messages stay in memory for tests.
 */
@Injectable()
export class EmailDeliveryService {
  private readonly logger = new Logger(EmailDeliveryService.name);
  private readonly mockInbox: Array<{ to: string; subject: string; text: string; createdAt: Date }> = [];

  constructor(private readonly config: ConfigService) {}

  private value(name: string): string | undefined {
    const raw = this.config.get<string | number>(name);
    if (raw === undefined || raw === null) return undefined;
    const trimmed = String(raw).trim();
    return trimmed.length > 0 ? trimmed : undefined;
  }

  /** Mock only when explicitly requested and never in production. */
  isMockActive(): boolean {
    const nodeEnv = this.value("NODE_ENV") ?? process.env.NODE_ENV;
    const requested = (this.value("EMAIL_PROVIDER") ?? "").toLowerCase();
    return requested === "mock" && nodeEnv !== "production";
  }

  isConfigured(): boolean {
    if (this.isMockActive()) return true;
    return Boolean(this.value("SMTP_HOST") && this.value("SMTP_FROM"));
  }

  providerName(): string {
    return this.isMockActive() ? "mock" : "smtp";
  }

  lastMockMessage(): { to: string; subject: string; text: string } | undefined {
    if (!this.isMockActive()) return undefined;
    const last = this.mockInbox[this.mockInbox.length - 1];
    return last ? { to: last.to, subject: last.subject, text: last.text } : undefined;
  }

  mockMessages(): Array<{ to: string; subject: string; text: string }> {
    if (!this.isMockActive()) return [];
    return this.mockInbox.map(({ to, subject, text }) => ({ to, subject, text }));
  }

  async send(to: string, subject: string, text: string): Promise<void> {
    if (!to || !/.+@.+\..+/.test(to)) {
      throw new ServiceUnavailableException("Email delivery needs a valid recipient address.");
    }
    if (this.isMockActive()) {
      this.mockInbox.push({ to, subject, text, createdAt: new Date() });
      if (this.mockInbox.length > 200) this.mockInbox.splice(0, this.mockInbox.length - 200);
      this.logger.debug(`Mock email captured for ${to} (subject: ${subject}).`);
      return;
    }
    if (!this.isConfigured()) {
      throw new ServiceUnavailableException("Email delivery is not configured yet.");
    }
    const portRaw = Number(this.value("SMTP_PORT") ?? "587");
    const port = Number.isFinite(portRaw) && portRaw > 0 ? portRaw : 587;
    const secure = (this.value("SMTP_SECURE") ?? "").toLowerCase() === "true" || port === 465;
    const transporter = nodemailer.createTransport({
      host: this.value("SMTP_HOST"),
      port,
      secure,
      auth: this.value("SMTP_USER") || this.value("SMTP_PASS")
        ? { user: this.value("SMTP_USER") ?? "", pass: this.value("SMTP_PASS") ?? "" }
        : undefined,
    });
    try {
      await transporter.sendMail({
        from: this.value("SMTP_FROM"),
        to,
        subject,
        text,
      });
    } catch (error) {
      this.logger.warn("SMTP email delivery failed.");
      throw new ServiceUnavailableException("Unable to deliver the email. Please try again later.");
    } finally {
      transporter.close();
    }
  }
}
