import { Injectable, Logger, ServiceUnavailableException } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { auditAuth } from "./auth-audit";
import { isProductionEnv, resolveOtpProvider, type OtpProvider } from "./otp-provider";

const BULKSMSBD_DEFAULT_URL = "https://bulksmsbd.net/api/smsapi";
const DELIVERY_TIMEOUT_MS = 10_000;

/**
 * BulkSMSBD calls must use HTTPS with normal certificate checks (the documented
 * plain-HTTP and `CURLOPT_SSL_VERIFYPEER=false` examples are not copied). A
 * loopback endpoint is allowed outside production so a local mock server can be
 * driven by tests.
 */
export function isAllowedEndpoint(endpoint: string, nodeEnv: string | null | undefined): boolean {
  if (endpoint.startsWith("https://")) return true;
  if (isProductionEnv(nodeEnv)) return false;
  try {
    const host = new URL(endpoint).hostname;
    return host === "127.0.0.1" || host === "localhost" || host === "::1" || host === "[::1]";
  } catch {
    return false;
  }
}

/** Documented BulkSMSBD response codes, for operator logs only. */
const BULKSMSBD_ERRORS: Record<number, string> = {
  1001: "invalid number",
  1002: "sender id not correct or disabled",
  1003: "required field missing",
  1005: "internal error",
  1006: "balance validity not available",
  1007: "balance insufficient",
  1011: "user id not found",
  1012: "masking SMS must be sent in Bengali",
  1013: "sender id has no gateway for this api key",
  1014: "sender type name not found for this sender",
  1015: "sender id has no valid gateway",
  1016: "sender type active price info not found",
  1017: "sender type price info not found",
  1018: "account owner is disabled",
  1019: "sender type price is disabled",
  1020: "parent account not found",
  1021: "parent active sender price not found",
  1031: "account not verified",
  1032: "ip not whitelisted for this api key",
};

export interface MockSmsMessage {
  phone: string;
  message: string;
  createdAt: Date;
}

/**
 * Delivers verification codes through the provider named by `OTP_PROVIDER`.
 *
 * `mock` keeps everything in process: no SMS, no cost, and the message stays in
 * memory so a developer or an automated test can read it. Mock is refused when
 * `NODE_ENV=production`, both by the resolver here and by the startup schema
 * validation in `app.module.ts`.
 */
@Injectable()
export class OtpDeliveryService {
  private readonly logger = new Logger(OtpDeliveryService.name);
  /** Newest mock messages per phone. Development and tests only. */
  private readonly mockInbox = new Map<string, MockSmsMessage>();

  constructor(private readonly config: ConfigService) {}

  private value(name: string): string | undefined {
    const raw = this.config.get<string | number>(name);
    if (raw === undefined || raw === null) return undefined;
    const trimmed = String(raw).trim();
    return trimmed.length > 0 ? trimmed : undefined;
  }

  get provider(): OtpProvider {
    return resolveOtpProvider({
      requested: this.value("OTP_PROVIDER"),
      apiKey: this.value("BULKSMSBD_API_KEY"),
      senderId: this.value("BULKSMSBD_SENDER_ID"),
      deliveryUrl: this.value("OTP_DELIVERY_URL"),
      deliveryToken: this.value("OTP_DELIVERY_TOKEN"),
      nodeEnv: this.value("NODE_ENV") ?? process.env.NODE_ENV,
    });
  }

  isConfigured(): boolean {
    return this.provider !== "none";
  }

  /** True when the free mock provider is the active one. */
  isMockActive(): boolean {
    return this.provider === "mock";
  }

  /** Last mocked message for a phone, or undefined. Mock mode only. */
  lastMockMessage(phone: string): MockSmsMessage | undefined {
    if (!this.isMockActive()) return undefined;
    return this.mockInbox.get(phone);
  }

  /**
   * Sends an arbitrary transactional text (for example an order confirmation)
   * through the same provider as OTPs. `send()` is this with the OTP message
   * built in, so both paths share provider selection, endpoint safety checks
   * and audit logging. Throws ServiceUnavailableException when no provider is
   * configured; callers that must not fail (outbox handlers) catch and record
   * SKIPPED instead of dead-lettering.
   */
  async sendText(phone: string, message: string): Promise<void> {
    if (!phone || !phone.trim()) throw new ServiceUnavailableException("No phone number to send the SMS to.");
    const text = String(message ?? "").trim();
    if (!text) throw new ServiceUnavailableException("SMS text must not be empty.");
    switch (this.provider) {
      case "mock":
        return this.sendMock(phone, message);
      case "bulksmsbd":
        return this.sendBulkSmsBd(phone, message);
      case "generic":
        return this.sendGeneric(phone, message);
      default:
        throw new ServiceUnavailableException("Phone verification is not configured yet.");
    }
  }

  async send(phone: string, code: string): Promise<void> {
    await this.sendText(phone, `Your ANAN verification code is ${code}. It expires in 5 minutes.`);
  }

  private sendMock(phone: string, message: string): void {
    this.mockInbox.set(phone, { phone, message, createdAt: new Date() });
    // Truncate the map so a long development session cannot grow without limit.
    if (this.mockInbox.size > 500) {
      const oldest = [...this.mockInbox.entries()].sort(
        ([, a], [, b]) => a.createdAt.getTime() - b.createdAt.getTime(),
      )[0];
      if (oldest) this.mockInbox.delete(oldest[0]);
    }
    // The phone is masked by auditAuth and the code is dropped from the record.
    auditAuth(this.logger, "otp.delivery", "success", { reason: "mock", phone });
  }

  /**
   * BulkSMSBD expects the country code without a plus sign, for example
   * `8801700000000`. Stored numbers are E.164 (`+8801700000000`).
   */
  toBulkSmsBdNumber(phone: string): string {
    const digits = phone.replace(/[^0-9]/g, "");
    if (digits.startsWith("00")) return digits.slice(2);
    if (digits.length === 11 && digits.startsWith("0")) return `88${digits}`;
    return digits;
  }

  private async sendBulkSmsBd(phone: string, message: string): Promise<void> {
    const endpoint = this.value("BULKSMSBD_API_URL") ?? BULKSMSBD_DEFAULT_URL;
    if (!isAllowedEndpoint(endpoint, this.value("NODE_ENV") ?? process.env.NODE_ENV)) {
      auditAuth(this.logger, "otp.delivery", "denied", { reason: "insecure-endpoint", phone });
      throw new ServiceUnavailableException("Phone verification is not configured correctly.");
    }
    const body = new URLSearchParams({
      api_key: this.value("BULKSMSBD_API_KEY") as string,
      senderid: this.value("BULKSMSBD_SENDER_ID") as string,
      number: this.toBulkSmsBdNumber(phone),
      message,
      type: "text",
    });

    const response = await fetch(endpoint, {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: body.toString(),
      signal: AbortSignal.timeout(DELIVERY_TIMEOUT_MS),
    }).catch(() => null);

    if (!response) {
      this.logger.warn("BulkSMSBD delivery failed: network error or timeout.");
      auditAuth(this.logger, "otp.delivery", "failure", { reason: "network-or-timeout", phone });
      throw new ServiceUnavailableException("Unable to deliver the verification code. Please try again later.");
    }

    const raw = await response.text().catch(() => "");
    let code: number | null = null;
    let providerMessage = "";
    try {
      const parsed = JSON.parse(raw) as { response_code?: unknown; success_message?: unknown; error_message?: unknown };
      const parsedCode = Number(parsed.response_code);
      code = Number.isFinite(parsedCode) ? parsedCode : null;
      providerMessage = String(parsed.error_message ?? parsed.success_message ?? "");
    } catch {
      // A non-JSON body is treated as a failure below.
    }

    if (!response.ok || code !== 202) {
      // Provider codes and messages never contain the OTP, so they are safe to log.
      const meaning = code ? BULKSMSBD_ERRORS[code] ?? "unmapped provider code" : "no response code";
      this.logger.warn(
        `BulkSMSBD delivery failed: status=${response.status} code=${code ?? "unknown"} meaning=${meaning} message=${providerMessage || "none"}`,
      );
      auditAuth(this.logger, "otp.delivery", "failure", {
        reason: "provider-rejected",
        providerCode: code,
        phone,
      });
      throw new ServiceUnavailableException("Unable to deliver the verification code. Please try again later.");
    }
    // HTTP 200 and code 202 mean "accepted by the gateway", not "delivered to
    // the handset". Final delivery is confirmed by the customer using the code.
    auditAuth(this.logger, "otp.delivery", "success", { reason: "provider-accepted", phone });
  }

  private async sendGeneric(phone: string, message: string): Promise<void> {
    const response = await fetch(this.value("OTP_DELIVERY_URL") as string, {
      method: "POST",
      headers: {
        authorization: `Bearer ${this.value("OTP_DELIVERY_TOKEN") as string}`,
        "content-type": "application/json",
      },
      body: JSON.stringify({ to: phone, message }),
      signal: AbortSignal.timeout(DELIVERY_TIMEOUT_MS),
    }).catch(() => null);

    if (!response?.ok) {
      auditAuth(this.logger, "otp.delivery", "failure", { reason: "generic-adapter-failed", phone });
      throw new ServiceUnavailableException("Unable to deliver the verification code. Please try again later.");
    }
    auditAuth(this.logger, "otp.delivery", "success", { reason: "generic-adapter-accepted", phone });
  }
}
