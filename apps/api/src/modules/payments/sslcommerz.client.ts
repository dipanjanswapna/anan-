import { randomUUID } from "node:crypto";
import { Injectable } from "@nestjs/common";
import SSLCommerzPayment from "sslcommerz-lts";

/**
 * SSLCommerz Hosted Checkout client, built on the official `sslcommerz-lts`
 * package (init, validate, initiateRefund, refundQuery and both transaction
 * queries). The library is only a thin transport wrapper, so every response
 * still passes through the guards below before anybody trusts it:
 * - Credentials come from the environment only and are never logged.
 * - Live mode is impossible outside production.
 * - Only an HTTPS gateway URL on the configured SSLCommerz host is returned.
 * - Money is converted from integer paisa at this boundary and nowhere else.
 * - The library swallows network errors and resolves with the Error object,
 *   so a non-record reply is always treated as a retryable failure.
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

export type SslCommerzRefundResult = {
  ok: boolean;
  reference: string | null;
  message: string;
};

export type SslCommerzRefundQuery = {
  status: string;
  refundStatus: string;
  refundRefId: string;
  amountPaisa: bigint | null;
  bankTranId: string | null;
};

export type SslCommerzTransactionQuery = {
  status: string;
  tranId: string;
  valId: string | null;
  amountPaisa: bigint | null;
  currency: string;
  bankTranId: string | null;
  cardBrand: string | null;
  riskLevel: number | null;
  sessionKey: string | null;
  tranDate: string | null;
};

const trimTrailingSlash = (value: string) => value.replace(/\/+$/, "");

/** Short unique reference for one refund attempt (`refe_id`, max ~20 chars). */
function randomRefId(): string {
  return `ANANR${Date.now().toString(36).toUpperCase()}${randomUUID().replace(/-/g, "").slice(0, 6).toUpperCase()}`;
}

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

  private sdk(config: SslCommerzConfig): InstanceType<typeof SSLCommerzPayment> {
    return new SSLCommerzPayment(config.storeId, config.storePassword, config.isLive);
  }

  /**
   * Run one library call with our own timeout. The library has no timeout and
   * catches its own network errors, resolving with the Error instead of
   * throwing, so anything that is not a plain response object is retryable.
   */
  private async call(
    config: SslCommerzConfig,
    run: (sdk: InstanceType<typeof SSLCommerzPayment>) => Promise<unknown>,
  ): Promise<Record<string, unknown>> {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const timeout = new Promise<never>((_resolve, reject) => {
      timer = setTimeout(() => reject(new SslCommerzError("The payment gateway timed out.", true)), config.timeoutMs);
    });
    try {
      const result = await Promise.race([run(this.sdk(config)), timeout]);
      if (result instanceof Error) {
        throw new SslCommerzError("The payment gateway could not be reached.", true);
      }
      const payload = asRecord(result);
      if (Object.keys(payload).length === 0) {
        throw new SslCommerzError("The payment gateway returned an incomplete response.", true);
      }
      return payload;
    } catch (error) {
      if (error instanceof SslCommerzError) throw error;
      throw new SslCommerzError("The payment gateway could not be reached.", true);
    } finally {
      if (timer) clearTimeout(timer);
    }
  }

  /** Create a hosted-checkout session and return its validated gateway URL. */
  async init(input: SslCommerzInitInput): Promise<SslCommerzSession> {
    const config = this.config();
    if (input.amountPaisa < SSLCOMMERZ_MIN_PAISA || input.amountPaisa > SSLCOMMERZ_MAX_PAISA) {
      throw new SslCommerzError("This order total is outside the amount range the gateway accepts.", false);
    }
    const payload = await this.call(config, (sdk) =>
      sdk.init({
        total_amount: paisaToBdt(input.amountPaisa),
        currency: "BDT",
        tran_id: input.tranId,
        success_url: input.successUrl,
        fail_url: input.failUrl,
        cancel_url: input.cancelUrl,
        ipn_url: input.ipnUrl,
        shipping_method: "Courier",
        num_of_item: 1,
        product_name: input.productName,
        product_category: input.productCategory,
        product_profile: "physical-goods",
        cus_name: input.customer.name,
        cus_email: input.customer.email,
        cus_add1: input.customer.address1,
        cus_city: input.customer.city,
        cus_state: input.customer.city,
        cus_postcode: input.customer.postcode,
        cus_country: input.customer.country,
        cus_phone: input.customer.phone,
        cus_fax: input.customer.phone,
        ship_name: input.customer.name,
        ship_add1: input.customer.address1,
        ship_city: input.customer.city,
        ship_state: input.customer.city,
        ship_postcode: input.customer.postcode,
        ship_country: input.customer.country,
        emi_option: 0,
      }),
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
  async refund(input: {
    bankTranId: string;
    amountPaisa: bigint;
    remarks: string;
    /** Our own idempotency reference (`refe_id`); retrying the same refund must reuse it. */
    reference?: string;
  }): Promise<SslCommerzRefundResult> {
    const config = this.config();
    if (input.amountPaisa <= 0n) throw new SslCommerzError("A refund needs a positive amount.", false);
    const payload = await this.call(config, (sdk) =>
      sdk.initiateRefund({
        refund_amount: paisaToBdt(input.amountPaisa),
        refund_remarks: input.remarks.slice(0, 200),
        bank_tran_id: input.bankTranId,
        refe_id: input.reference ?? randomRefId(),
      }),
    );
    const status = asText(payload.status).toUpperCase();
    const reference = asText(payload.refund_ref_id) || asText(payload.refund_id) || null;
    if (status === "SUCCESS" || status === "SUCCESSFUL") return { ok: true, reference, message: "The gateway accepted the refund." };
    return { ok: false, reference, message: asText(payload.errorReason) || asText(payload.failedreason) || status || "The gateway refused the refund." };
  }

  /** Ask the provider what happened to one refund request. */
  async refundQuery(refundRefId: string): Promise<SslCommerzRefundQuery> {
    const config = this.config();
    const payload = await this.call(config, (sdk) => sdk.refundQuery({ refund_ref_id: refundRefId }));
    return {
      status: asText(payload.status).toUpperCase(),
      refundStatus: asText(payload.refund_status).toUpperCase() || asText(payload.status).toUpperCase(),
      refundRefId: asText(payload.refund_ref_id) || refundRefId,
      amountPaisa: bdtToPaisa(payload.refund_amount),
      bankTranId: asText(payload.bank_tran_id) || null,
    };
  }

  /** Ask the provider for one transaction by our `tran_id` (reconciliation). */
  async transactionQueryByTransactionId(tranId: string): Promise<SslCommerzTransactionQuery> {
    const config = this.config();
    const payload = await this.call(config, (sdk) => sdk.transactionQueryByTransactionId({ tran_id: tranId }));
    return this.parseTransactionQuery(payload, tranId);
  }

  /** Ask the provider for one transaction by the session key from initiation. */
  async transactionQueryBySessionId(sessionKey: string): Promise<SslCommerzTransactionQuery> {
    const config = this.config();
    const payload = await this.call(config, (sdk) => sdk.transactionQueryBySessionId({ sessionkey: sessionKey }));
    return this.parseTransactionQuery(payload, "", sessionKey);
  }

  private parseTransactionQuery(
    payload: Record<string, unknown>,
    fallbackTranId: string,
    fallbackSessionKey?: string,
  ): SslCommerzTransactionQuery {
    const risk = Number.parseInt(asText(payload.risk_level), 10);
    return {
      status: asText(payload.status).toUpperCase(),
      tranId: asText(payload.tran_id) || fallbackTranId,
      valId: asText(payload.val_id) || null,
      amountPaisa: bdtToPaisa(payload.amount),
      currency: asText(payload.currency).toUpperCase(),
      bankTranId: asText(payload.bank_tran_id) || null,
      cardBrand: asText(payload.card_brand) || null,
      riskLevel: Number.isFinite(risk) ? risk : null,
      sessionKey: asText(payload.sessionkey) || fallbackSessionKey || null,
      tranDate: asText(payload.tran_date) || null,
    };
  }

  /**
   * Authoritative order validation. An IPN is never trusted on its own: the
   * validated status, transaction ID, amount and currency all come from here.
   */
  async validate(valId: string): Promise<SslCommerzValidation> {
    const config = this.config();
    const payload = await this.call(config, (sdk) => sdk.validate({ val_id: valId }));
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
