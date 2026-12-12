import { Injectable } from "@nestjs/common";
import { BkashGateway } from "bkash-payment-gateway";
import { bdtToPaisa, paisaToBdt } from "./sslcommerz.client";

/**
 * bKash merchant (tokenized checkout) client, built on the third-party
 * `bkash-payment-gateway` package (create, execute, query, search, refund,
 * refund status). This is the merchant API: the buyer pays on bKash's own
 * hosted page, so no personal wallet number or SMS claim is involved.
 *
 * The library is a thin transport wrapper, so every reply still passes the
 * guards below before anybody trusts it:
 * - Credentials come from the environment only and are never logged.
 * - Live mode is impossible outside production.
 * - The base URL is pinned to the bKash host for the chosen environment.
 * - Money is converted from integer paisa at this boundary and nowhere else.
 * - The library has no usable timeout on GET calls, so each call is raced
 *   against our own timeout; an execute that times out is resolved by
 *   queryPayment, never by guessing.
 */

export const BKASH_SANDBOX_BASE_URL = "https://checkout.sandbox.bka.sh/v1.2.0-beta";
export const BKASH_LIVE_BASE_URL = "https://checkout.bka.sh/v1.2.0-beta";
export const BKASH_SANDBOX_HOST = "checkout.sandbox.bka.sh";
export const BKASH_LIVE_HOST = "checkout.bka.sh";

export class BkashError extends Error {
  constructor(
    message: string,
    readonly retryable: boolean,
    /** True when the failure is local configuration, not the provider. */
    readonly configuration = false,
  ) {
    super(message);
    this.name = "BkashError";
  }
}

export type BkashConfig = {
  baseURL: string;
  key: string;
  secret: string;
  username: string;
  password: string;
  isLive: boolean;
  timeoutMs: number;
  /** Browser-facing ANAN origin, used for the callback redirect target. */
  webPublicUrl: string;
  /** Internally trusted API origin; the merchant callback URL points here. */
  apiPublicUrl: string;
};

export type BkashCreatedPayment = {
  paymentId: string;
  /** bKash hosted page the buyer must be redirected to. */
  gatewayUrl: string;
  transactionStatus: string;
};

export type BkashExecutedPayment = {
  paymentId: string;
  transactionStatus: string;
  trxId: string | null;
  merchantInvoiceNumber: string;
  amountPaisa: bigint | null;
  currency: string;
};

export type BkashRefundResult = {
  ok: boolean;
  refundTrxId: string | null;
  message: string;
};

export type BkashRefundStatus = {
  transactionStatus: string;
  refundTrxId: string | null;
  amountPaisa: bigint | null;
  currency: string;
};

const trimTrailingSlash = (value: string) => value.replace(/\/+$/, "");

/** Sandbox by default; live only with an explicit flag in production. */
export function readBkashConfig(env: NodeJS.ProcessEnv = process.env): BkashConfig | null {
  const key = (env.BKASH_API_KEY ?? "").trim();
  const secret = (env.BKASH_API_SECRET ?? "").trim();
  const username = (env.BKASH_USERNAME ?? "").trim();
  const password = (env.BKASH_PASSWORD ?? "").trim();
  if (!key || !secret || !username || !password) return null;
  const isLive = (env.BKASH_IS_LIVE ?? "false").trim().toLowerCase() === "true";
  if (isLive && env.NODE_ENV !== "production") {
    throw new BkashError("BKASH_IS_LIVE may only be enabled in production. Sandbox is the only supported environment here.", false, true);
  }
  const defaultBase = isLive ? BKASH_LIVE_BASE_URL : BKASH_SANDBOX_BASE_URL;
  const baseURL = trimTrailingSlash((env.BKASH_BASE_URL ?? defaultBase).trim() || defaultBase);
  let parsed: URL;
  try {
    parsed = new URL(baseURL);
  } catch {
    throw new BkashError("BKASH_BASE_URL must be an absolute https URL.", false, true);
  }
  const expectedHost = isLive ? BKASH_LIVE_HOST : BKASH_SANDBOX_HOST;
  if (parsed.protocol !== "https:" || parsed.hostname !== expectedHost) {
    throw new BkashError(`BKASH_BASE_URL must be on ${expectedHost} for this environment.`, false, true);
  }
  const webPublicUrl = trimTrailingSlash((env.ANAN_PUBLIC_WEB_URL ?? env.CORS_ORIGINS?.split(",")[0] ?? "").trim());
  const apiPublicUrl = trimTrailingSlash((env.ANAN_PUBLIC_API_URL ?? "").trim());
  if (!webPublicUrl || !apiPublicUrl) {
    throw new BkashError("ANAN_PUBLIC_WEB_URL and ANAN_PUBLIC_API_URL must be configured before bKash payment can start.", false, true);
  }
  for (const [name, value] of [["ANAN_PUBLIC_WEB_URL", webPublicUrl], ["ANAN_PUBLIC_API_URL", apiPublicUrl]] as const) {
    if (!/^https?:\/\//i.test(value)) {
      throw new BkashError(`${name} must be an absolute http(s) URL.`, false, true);
    }
  }
  const timeout = Number(env.BKASH_API_TIMEOUT_MS ?? 15000);
  return {
    baseURL,
    key,
    secret,
    username,
    password,
    isLive,
    timeoutMs: Number.isFinite(timeout) ? Math.min(Math.max(timeout, 2000), 60000) : 15000,
    webPublicUrl,
    apiPublicUrl,
  };
}

/** The hosted page URL for one created payment; host-checked like SSLCommerz. */
export function bkashGatewayUrl(baseURL: string, paymentId: string): string {
  const url = new URL(`${trimTrailingSlash(baseURL)}/`);
  url.searchParams.set("paymentID", paymentId);
  return url.toString();
}

function asRecord(value: unknown): Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
}

function asText(value: unknown): string {
  return typeof value === "string" ? value.trim() : typeof value === "number" ? String(value) : "";
}

@Injectable()
export class BkashClient {
  private config(): BkashConfig {
    const config = readBkashConfig();
    if (!config) {
      throw new BkashError("bKash merchant payment is not configured. Set BKASH_API_KEY, BKASH_API_SECRET, BKASH_USERNAME and BKASH_PASSWORD.", false, true);
    }
    return config;
  }

  /** Public origin pieces the payments service needs to build callback URLs. */
  publicConfig(): Pick<BkashConfig, "webPublicUrl" | "apiPublicUrl" | "isLive" | "baseURL"> {
    const { webPublicUrl, apiPublicUrl, isLive, baseURL } = this.config();
    return { webPublicUrl, apiPublicUrl, isLive, baseURL };
  }

  /** True when merchant credentials are present and valid for this environment. */
  isConfigured(): boolean {
    try {
      return readBkashConfig() !== null;
    } catch {
      return false;
    }
  }

  private gateway(config: BkashConfig): InstanceType<typeof BkashGateway> {
    return new BkashGateway({
      baseURL: config.baseURL,
      key: config.key,
      secret: config.secret,
      username: config.username,
      password: config.password,
    });
  }

  /**
   * Run one library call with our own timeout. The library throws a
   * BkashException for provider error replies and its GET calls can hang, so
   * anything unexpected here is a retryable failure, never a silent success.
   */
  private async call<T>(
    config: BkashConfig,
    run: (gateway: InstanceType<typeof BkashGateway>) => Promise<T>,
  ): Promise<T> {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const timeout = new Promise<never>((_resolve, reject) => {
      timer = setTimeout(() => reject(new BkashError("bKash timed out.", true)), config.timeoutMs);
    });
    try {
      const result = await Promise.race([run(this.gateway(config)), timeout]);
      if (result instanceof Error) throw new BkashError("bKash could not be reached.", true);
      return result;
    } catch (error) {
      if (error instanceof BkashError) throw error;
      const message = error instanceof Error ? error.message : "";
      const timedOut = /timeout/i.test(message);
      throw new BkashError(message.slice(0, 300) || "bKash could not be reached.", timedOut);
    } finally {
      if (timer) clearTimeout(timer);
    }
  }

  /** Create a payment and return the bKash hosted page for the buyer. */
  async createPayment(input: { tranId: string; amountPaisa: bigint }): Promise<BkashCreatedPayment> {
    const config = this.config();
    if (input.amountPaisa <= 0n) throw new BkashError("A bKash payment needs a positive amount.", false);
    const payload = asRecord(
      await this.call(config, (gateway) =>
        gateway.createPayment({
          // The library takes a taka number; integer paisa converts exactly
          // at this boundary and is verified again after execution.
          amount: Number(paisaToBdt(input.amountPaisa)),
          orderID: input.tranId,
          intent: "sale",
        }),
      ),
    );
    const paymentId = asText(payload.paymentID);
    if (!paymentId) {
      throw new BkashError(asText(payload.errorMessage) || "bKash did not return a payment ID.", true);
    }
    return {
      paymentId,
      gatewayUrl: bkashGatewayUrl(config.baseURL, paymentId),
      transactionStatus: asText(payload.transactionStatus).toUpperCase(),
    };
  }

  private parseExecuted(payload: Record<string, unknown>, fallbackPaymentId: string): BkashExecutedPayment {
    return {
      paymentId: asText(payload.paymentID) || asText(payload.paymentId) || fallbackPaymentId,
      transactionStatus: asText(payload.transactionStatus).toUpperCase(),
      trxId: asText(payload.trxID) || null,
      merchantInvoiceNumber: asText(payload.merchantInvoiceNumber),
      amountPaisa: bdtToPaisa(payload.amount),
      currency: asText(payload.currency).toUpperCase(),
    };
  }

  /**
   * Execute after the buyer finishes on the bKash page. If execution itself
   * fails (the library's 30-second abort included), the payment is queried:
   * only a Completed query result is ever treated as paid.
   */
  async executePayment(paymentId: string): Promise<BkashExecutedPayment> {
    const config = this.config();
    try {
      const payload = asRecord(await this.call(config, (gateway) => gateway.executePayment(paymentId)));
      return this.parseExecuted(payload, paymentId);
    } catch (error) {
      const queried = await this.queryPayment(paymentId).catch(() => null);
      if (queried && queried.transactionStatus === "COMPLETED") return queried;
      throw error;
    }
  }

  /** Ask bKash what happened to one payment ID. */
  async queryPayment(paymentId: string): Promise<BkashExecutedPayment> {
    const config = this.config();
    const payload = asRecord(await this.call(config, (gateway) => gateway.queryPayment(paymentId)));
    return this.parseExecuted(payload, paymentId);
  }

  /** Ask bKash for one transaction by its wallet transaction ID (reconcile). */
  async searchTransaction(trxId: string): Promise<BkashExecutedPayment> {
    const config = this.config();
    const payload = asRecord(await this.call(config, (gateway) => gateway.searchTransaction(trxId)));
    return {
      paymentId: "",
      transactionStatus: asText(payload.transactionStatus).toUpperCase(),
      trxId: asText(payload.trxID) || trxId,
      merchantInvoiceNumber: "",
      amountPaisa: bdtToPaisa(payload.amount),
      currency: asText(payload.currency).toUpperCase(),
    };
  }

  /** Refund (fully or partly) one settled transaction. */
  async refundTransaction(input: {
    paymentId: string;
    trxId: string;
    amountPaisa: bigint;
    sku: string;
  }): Promise<BkashRefundResult> {
    const config = this.config();
    if (input.amountPaisa <= 0n) throw new BkashError("A refund needs a positive amount.", false);
    const payload = asRecord(
      await this.call(config, (gateway) =>
        gateway.refundTransaction({
          paymentID: input.paymentId,
          amount: paisaToBdt(input.amountPaisa),
          trxID: input.trxId,
          sku: input.sku.slice(0, 50),
        }),
      ),
    );
    const status = asText(payload.transactionStatus).toUpperCase();
    const refundTrxId = asText(payload.refundTrxID) || null;
    if (status === "COMPLETED" || status === "SUCCESS") {
      return { ok: true, refundTrxId, message: "bKash accepted the refund." };
    }
    return { ok: false, refundTrxId, message: asText(payload.errorMessage) || status || "bKash refused the refund." };
  }

  /** Ask bKash about one refund by wallet trx ID and payment ID. */
  async refundStatus(trxId: string, paymentId: string): Promise<BkashRefundStatus> {
    const config = this.config();
    const payload = asRecord(await this.call(config, (gateway) => gateway.refundStatus(trxId, paymentId)));
    return {
      transactionStatus: asText(payload.transactionStatus).toUpperCase(),
      refundTrxId: asText(payload.refundTrxID) || null,
      amountPaisa: bdtToPaisa(payload.amount),
      currency: asText(payload.currency).toUpperCase(),
    };
  }
}
