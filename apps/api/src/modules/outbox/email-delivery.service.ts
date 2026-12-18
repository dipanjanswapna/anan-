import { Injectable, Logger, ServiceUnavailableException } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import * as nodemailer from "nodemailer";

const DEFAULT_RESEND_URL = "https://api.resend.com/emails";
const DELIVERY_TIMEOUT_MS = 10_000;

/**
 * Which path delivers transactional email.
 *
 * - `resend`: Resend HTTP API (`RESEND_API_KEY` + `EMAIL_FROM`). Preferred when
 *   configured, needs no SMTP credentials.
 * - `smtp`: classic SMTP (`SMTP_HOST` + `SMTP_FROM` or `EMAIL_FROM`).
 * - `mock`: stays in process for tests; never allowed in production.
 * - `none`: not configured, so `send()` throws and callers record SKIPPED.
 */
export type EmailProvider = "mock" | "resend" | "smtp" | "none";

export interface EmailProviderInput {
  /** Raw `EMAIL_PROVIDER`. Empty or `auto` means "choose by configured credentials". */
  requested?: string | null;
  resendApiKey?: string | null;
  emailFrom?: string | null;
  smtpHost?: string | null;
  smtpFrom?: string | null;
  nodeEnv?: string | null;
}

function present(value: string | null | undefined): boolean {
  return typeof value === "string" && value.trim().length > 0;
}

/** Resolve the provider from the environment. Unknown values fail closed. */
export function resolveEmailProvider(input: EmailProviderInput): EmailProvider {
  const requested = (input.requested ?? "").trim().toLowerCase();
  const production = input.nodeEnv === "production";
  const resendReady = present(input.resendApiKey) && present(input.emailFrom);
  const smtpReady = present(input.smtpHost) && (present(input.smtpFrom) || present(input.emailFrom));

  switch (requested) {
    case "mock":
      return production ? "none" : "mock";
    case "resend":
      return resendReady ? "resend" : "none";
    case "smtp":
      return smtpReady ? "smtp" : "none";
    case "none":
      return "none";
    case "":
    case "auto":
      if (resendReady) return "resend";
      if (smtpReady) return "smtp";
      return "none";
    default:
      return "none";
  }
}

/**
 * Transactional email delivery (env-configured). Fail-closed like the OTP
 * path: when no provider is configured the service reports unconfigured and
 * `send()` throws, so an outbox handler can record SKIPPED instead of
 * pretending a mail went out. In `mock` mode (NODE_ENV not production and
 * EMAIL_PROVIDER=mock) messages stay in memory for tests.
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

  get provider(): EmailProvider {
    return resolveEmailProvider({
      requested: this.value("EMAIL_PROVIDER"),
      resendApiKey: this.value("RESEND_API_KEY"),
      emailFrom: this.value("EMAIL_FROM"),
      smtpHost: this.value("SMTP_HOST"),
      smtpFrom: this.value("SMTP_FROM"),
      nodeEnv: this.value("NODE_ENV") ?? process.env.NODE_ENV,
    });
  }

  /** Mock only when explicitly requested and never in production. */
  isMockActive(): boolean {
    return this.provider === "mock";
  }

  isConfigured(): boolean {
    return this.provider !== "none";
  }

  providerName(): string {
    return this.provider;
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
    const provider = this.provider;
    if (provider === "mock") {
      this.mockInbox.push({ to, subject, text, createdAt: new Date() });
      if (this.mockInbox.length > 200) this.mockInbox.splice(0, this.mockInbox.length - 200);
      this.logger.debug(`Mock email captured for ${to} (subject: ${subject}).`);
      return;
    }
    if (provider === "resend") return this.sendResend(to, subject, text);
    if (provider === "smtp") return this.sendSmtp(to, subject, text);
    throw new ServiceUnavailableException("Email delivery is not configured yet.");
  }

  private async sendResend(to: string, subject: string, text: string): Promise<void> {
    const endpoint = this.value("RESEND_API_URL") ?? DEFAULT_RESEND_URL;
    const key = this.value("RESEND_API_KEY") as string;
    const from = (this.value("EMAIL_FROM") ?? this.value("SMTP_FROM")) as string;
    let response: Response | null = null;
    try {
      response = await fetch(endpoint, {
        method: "POST",
        headers: {
          authorization: `Bearer ${key}`,
          "content-type": "application/json",
        },
        body: JSON.stringify({ from, to: [to], subject, text }),
        signal: AbortSignal.timeout(DELIVERY_TIMEOUT_MS),
      });
    } catch {
      this.logger.warn("Resend email delivery failed: network error or timeout.");
      throw new ServiceUnavailableException("Unable to deliver the email. Please try again later.");
    }
    if (!response.ok) {
      const body = await response.text().catch(() => "");
      this.logger.warn(`Resend email delivery failed: HTTP ${response.status} ${body.slice(0, 200)}`);
      throw new ServiceUnavailableException("Unable to deliver the email. Please try again later.");
    }
  }

  private async sendSmtp(to: string, subject: string, text: string): Promise<void> {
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
        from: this.value("SMTP_FROM") ?? this.value("EMAIL_FROM"),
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
