import { Injectable } from "@nestjs/common";

/**
 * SSLCommerz Hosted Checkout client.
 *
 * The provider contract is only three calls for this release: create a session,
 * validate a transaction, and (later) refund. It is implemented directly against
 * the documented v4 HTTP API instead of pulling in `sslcommerz-lts`, because the
 * SDK is a thin untyped wrapper over these same endpoints: a direct client keeps
 * the exact wire contract visible, adds no dependency to the lockfile, and lets
 * every response be validated before it is trusted.
 *
 * Rules enforced here, not in the caller:
 * - Credentials come from the environment only and are never logged.
 * - Live mode is impossible outside production.
 * - Only an HTTPS gateway URL on the configured SSLCommerz host is returned.
 * - Money is converted from integer paisa at this boundary and nowhere else.
 */

export const SSLCOMMERZ_SANDBOX_HOST = "sandbox.sslcommerz.com";
export const SSLCOMMERZ_LIVE_HOST = "securepay.sslcommerz.com";

/** Amount limits documented for the gateway (BDT 10.00 – 500,000.00). */
export const SSLCOMMERZ_MIN_PAISA = 1000n;
export const SSLCOMMERZ_MAX_PAISA = 50_000_000n;

export class SslCommerzError extends Error {
  constructor(
    message: string,
    readonly retryable: boolean,
    /** True when the failure is local configuration, not the provider. */
    readonly configuration = false,
  ) {
    super(message);
    this.name = "SslCommerzError";
  }
}

export type SslCommerzConfig = {
  storeId: string;
  storePassword: string;
  isLive: boolean;
  timeoutMs: number;
  /** Browser-facing ANAN origin, used for success/fail/cancel redirects. */
  webPublicUrl: string;
  /** Internally trusted API origin, used to build the IPN URL. */
  apiPublicUrl: string;
};

export type SslCommerzInitInput = {
  tranId: string;
  amountPaisa: bigint;
  successUrl: string;
  failUrl: string;
  cancelUrl: string;
  ipnUrl: string;
  customer: {
    name: string;
    email: string;
    phone: string;
    address1: string;
    city: string;
    postcode: string;
    country: string;
  };
  productName: string;
  productCategory: string;
};

export type SslCommerzSession = {
  sessionKey: string;
  gatewayUrl: string;
};

export type SslCommerzValidation = {
  status: string;
  tranId: string;
  valId: string;
  amountPaisa: bigint | null;
  currency: string;
  bankTranId: string | null;
  cardBrand: string | null;
  riskLevel: number | null;
  tranDate: string | null;
};

const trimTrailingSlash = (value: string) => value.replace(/\/+$/, "");

/** Integer paisa → the decimal string SSLCommerz expects. No floating point. */
export function paisaToBdt(amountPaisa: bigint): string {
  if (amountPaisa < 0n) throw new SslCommerzError("Payment amount cannot be negative.", false);
  const whole = amountPaisa / 100n;
  const cents = (amountPaisa % 100n).toString().padStart(2, "0");
  return `${whole}.${cents}`;
}

/**
 * Provider decimal → integer paisa. Returns null for anything that is not a
 * plain positive decimal with at most two fraction digits, so a malformed or
 * hostile amount can never be silently rounded into a match.
 */
export function bdtToPaisa(value: unknown): bigint | null {
  const text = typeof value === "number" ? value.toFixed(2) : typeof value === "string" ? value.trim() : "";
  if (!/^\d{1,9}(\.\d{1,2})?$/.test(text)) return null;
  const [whole, fraction = ""] = text.split(".");
  return BigInt(whole) * 100n + BigInt(fraction.padEnd(2, "0"));
}

/**
 * Accept only an HTTPS URL on the SSLCommerz host that matches the configured
 * environment. This blocks an open redirect through a tampered API response.
 */
export function assertGatewayUrl(raw: unknown, isLive: boolean): string {
  if (typeof raw !== "string" || !raw.trim()) {
    throw new SslCommerzError("The payment gateway did not return a checkout URL.", true);
  }
  let parsed: URL;
  try {
    parsed = new URL(raw.trim());
  } catch {
    throw new SslCommerzError("The payment gateway returned an invalid checkout URL.", true);
  }
  const expectedHost = isLive ? SSLCOMMERZ_LIVE_HOST : SSLCOMMERZ_SANDBOX_HOST;
  if (parsed.protocol !== "https:" || parsed.hostname !== expectedHost) {
    throw new SslCommerzError(
      `The payment gateway returned a checkout URL outside ${expectedHost}; it was not followed.`,
      true,
    );
  }
  return parsed.toString();
}

/** Sandbox by default; live only with an explicit flag in production. */
export function readSslCommerzConfig(env: NodeJS.ProcessEnv = process.env): SslCommerzConfig | null {
  const storeId = (env.SSLCOMMERZ_STORE_ID ?? "").trim();
  const storePassword = (env.SSLCOMMERZ_STORE_PASSWORD ?? "").trim();
  if (!storeId || !storePassword) return null;
  const isLive = (env.SSLCOMMERZ_IS_LIVE ?? "false").trim().toLowerCase() === "true";
  if (isLive && env.NODE_ENV !== "production") {
    throw new SslCommerzError(
      "SSLCOMMERZ_IS_LIVE may only be enabled in production. Sandbox is the only supported environment here.",
      false,
      true,
    );
  }
  const webPublicUrl = trimTrailingSlash((env.ANAN_PUBLIC_WEB_URL ?? env.CORS_ORIGINS?.split(",")[0] ?? "").trim());
  const apiPublicUrl = trimTrailingSlash((env.ANAN_PUBLIC_API_URL ?? "").trim());
  if (!webPublicUrl || !apiPublicUrl) {
    throw new SslCommerzError(
      "ANAN_PUBLIC_WEB_URL and ANAN_PUBLIC_API_URL must be configured before online payment can start.",
      false,
      true,
    );
  }
  for (const [name, value] of [["ANAN_PUBLIC_WEB_URL", webPublicUrl], ["ANAN_PUBLIC_API_URL", apiPublicUrl]] as const) {
    if (!/^https?:\/\//i.test(value)) {
      throw new SslCommerzError(`${name} must be an absolute http(s) URL.`, false, true);
    }
  }
  const timeout = Number(env.SSLCOMMERZ_API_TIMEOUT_MS ?? 12000);
  return {
    storeId,
    storePassword,
    isLive,
    timeoutMs: Number.isFinite(timeout) ? Math.min(Math.max(timeout, 2000), 30000) : 12000,
    webPublicUrl,
    apiPublicUrl,
  };
}

function asRecord(value: unknown): Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
}

function asText(value: unknown): string {
  return typeof value === "string" ? value.trim() : typeof value === "number" ? String(value) : "";
}

@Injectable()
export class SslCommerzClient {
  private config(): SslCommerzConfig {
    const config = readSslCommerzConfig();
    if (!config) {
      throw new SslCommerzError(
        "Online payment is not configured. Set SSLCOMMERZ_STORE_ID and SSLCOMMERZ_STORE_PASSWORD for the sandbox.",
        false,
        true,
      );
    }
    return config;
  }

  /** Public origin pieces the payments service needs to build callback URLs. */
  publicConfig(): Pick<SslCommerzConfig, "webPublicUrl" | "apiPublicUrl" | "isLive"> {
    const { webPublicUrl, apiPublicUrl, isLive } = this.config();
    return { webPublicUrl, apiPublicUrl, isLive };
  }

  /** Store ID used to reject a callback addressed to another merchant. */
  storeId(): string {
    return this.config().storeId;
  }

  private baseUrl(isLive: boolean) {
    return `https://${isLive ? SSLCOMMERZ_LIVE_HOST : SSLCOMMERZ_SANDBOX_HOST}`;
  }

  private async request(url: string, init: RequestInit, timeoutMs: number): Promise<Record<string, unknown>> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const response = await fetch(url, { ...init, signal: controller.signal, cache: "no-store" });
      const text = await response.text();
      if (text.length > 2_000_000) throw new SslCommerzError("The payment gateway returned an oversized response.", true);
      let payload: unknown = {};
      try {
        payload = text ? JSON.parse(text) : {};
      } catch {
        throw new SslCommerzError(`The payment gateway returned a non-JSON response (HTTP ${response.status}).`, true);
      }
      if (!response.ok) {
        throw new SslCommerzError(`The payment gateway responded with HTTP ${response.status}.`, response.status >= 500);
      }
      return asRecord(payload);
    } catch (error) {
      if (error instanceof SslCommerzError) throw error;
      const aborted = error instanceof Error && error.name === "AbortError";
      throw new SslCommerzError(
        aborted ? "The payment gateway timed out." : "The payment gateway could not be reached.",
        true,
      );
    } finally {
      clearTimeout(timer);
    }
  }

  /** Create a hosted-checkout session and return its validated gateway URL. */
  async init(input: SslCommerzInitInput): Promise<SslCommerzSession> {
    const config = this.config();
    if (input.amountPaisa < SSLCOMMERZ_MIN_PAISA || input.amountPaisa > SSLCOMMERZ_MAX_PAISA) {
      throw new SslCommerzError("This order total is outside the amount range the gateway accepts.", false);
    }
    const body = new URLSearchParams({
      store_id: config.storeId,
      store_passwd: config.storePassword,
      total_amount: paisaToBdt(input.amountPaisa),
      currency: "BDT",
      tran_id: input.tranId,
      success_url: input.successUrl,
      fail_url: input.failUrl,
      cancel_url: input.cancelUrl,
      ipn_url: input.ipnUrl,
      product_name: input.productName,
      product_category: input.productCategory,
      product_profile: "physical-goods",
      cus_name: input.customer.name,
      cus_email: input.customer.email,
      cus_add1: input.customer.address1,
      cus_city: input.customer.city,
      cus_postcode: input.customer.postcode,
      cus_country: input.customer.country,
      cus_phone: input.customer.phone,
      shipping_method: "Courier",
      ship_name: input.customer.name,
      ship_add1: input.customer.address1,
      ship_city: input.customer.city,
      ship_postcode: input.customer.postcode,
      ship_country: input.customer.country,
    });
    const payload = await this.request(
      `${this.baseUrl(config.isLive)}/gwprocess/v4/api.php`,
      { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body: body.toString() },
      config.timeoutMs,
    );
    if (asText(payload.status).toUpperCase() !== "SUCCESS") {
      const reason = asText(payload.failedreason) || "The payment gateway refused to create a session.";
      throw new SslCommerzError(reason.slice(0, 300), false);
    }
    const gatewayUrl = assertGatewayUrl(payload.GatewayPageURL, config.isLive);
    const sessionKey = asText(payload.sessionkey);
    if (!sessionKey) throw new SslCommerzError("The payment gateway did not return a session key.", true);
    return { sessionKey, gatewayUrl };
  }

  /**
   * Ask the provider to return money for a settled transaction. The bank
   * transaction id comes from the validated payment, never from the browser.
   */
  async refund(input: { bankTranId: string; amountPaisa: bigint; remarks: string }): Promise<{ ok: boolean; reference: string | null; message: string }> {
    const config = this.config();
    if (input.amountPaisa <= 0n) throw new SslCommerzError("A refund needs a positive amount.", false);
    const query = new URLSearchParams({
      bank_tran_id: input.bankTranId,
      refund_amount: paisaToBdt(input.amountPaisa),
      refund_remarks: input.remarks.slice(0, 200),
      store_id: config.storeId,
      store_passwd: config.storePassword,
      format: "json",
    });
    const payload = await this.request(
      `${this.baseUrl(config.isLive)}/validator/api/merchantTransIDvalidationAPI.php?${query.toString()}`,
      { method: "GET" },
      config.timeoutMs,
    );
    const status = asText(payload.status).toUpperCase();
    const reference = asText(payload.refund_ref_id) || asText(payload.refund_id) || null;
    if (status === "SUCCESS" || status === "SUCCESSFUL") return { ok: true, reference, message: "The gateway accepted the refund." };
    return { ok: false, reference, message: asText(payload.errorReason) || asText(payload.failedreason) || status || "The gateway refused the refund." };
  }

  /**
   * Authoritative order validation. An IPN is never trusted on its own: the
   * validated status, transaction ID, amount and currency all come from here.
   */
  async validate(valId: string): Promise<SslCommerzValidation> {
    const config = this.config();
    const query = new URLSearchParams({
      val_id: valId,
      store_id: config.storeId,
      store_passwd: config.storePassword,
      format: "json",
    });
    const payload = await this.request(
      `${this.baseUrl(config.isLive)}/validator/api/validationserverAPI.php?${query.toString()}`,
      { method: "GET" },
      config.timeoutMs,
    );
    const status = asText(payload.status).toUpperCase();
    if (!status) {
      throw new SslCommerzError("The payment gateway validation response was incomplete.", true);
    }
    const risk = Number.parseInt(asText(payload.risk_level), 10);
    return {
      status,
      tranId: asText(payload.tran_id),
      valId: asText(payload.val_id) || valId,
      amountPaisa: bdtToPaisa(payload.amount),
      currency: asText(payload.currency).toUpperCase(),
      bankTranId: asText(payload.bank_tran_id) || null,
      cardBrand: asText(payload.card_brand) || null,
      riskLevel: Number.isFinite(risk) ? risk : null,
      tranDate: asText(payload.tran_date) || null,
    };
  }
}
