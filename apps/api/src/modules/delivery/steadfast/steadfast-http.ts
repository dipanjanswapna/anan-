import { Injectable, Optional } from "@nestjs/common";
import { steadfastAuthHeaders, steadfastBaseUrl } from "./steadfast-rules";

/**
 * The only class that speaks HTTP to Steadfast (Packzy).
 *
 * - Base URL comes from `steadfastBaseUrl()`, never from a caller.
 * - Headers and request body are never logged, so no key can reach a log line.
 * - A provider failure becomes `{ ok: false, message }`; the message carries the
 *   provider sentence or the HTTP status only, never a header or credential.
 */

export type SteadfastCallResult<T> = {
  ok: boolean;
  statusCode: number;
  data: T | null;
  message: string | null;
  latencyMs: number;
};

@Injectable()
export class SteadfastHttp {
  // Plain numeric timeout, not a provider: @Optional() keeps the Nest injector
  // from resolving the primitive design type at boot (Nest 11).
  constructor(@Optional() private readonly timeoutMs = 10_000) {}

  async call<T>(
    method: "GET" | "POST",
    path: string,
    options: { credentials?: Record<string, string>; body?: unknown } = {},
  ): Promise<SteadfastCallResult<T>> {
    const started = Date.now();
    let headers: Record<string, string> = { accept: "application/json" };
    try {
      if (options.credentials) headers = { ...headers, ...steadfastAuthHeaders(options.credentials) };
    } catch (error) {
      return {
        ok: false,
        statusCode: 0,
        data: null,
        message: error instanceof Error ? error.message : "Steadfast credentials are incomplete.",
        latencyMs: Date.now() - started,
      };
    }
    if (options.body !== undefined) headers["Content-Type"] = "application/json";
    try {
      const response = await fetch(`${steadfastBaseUrl()}${path}`, {
        method,
        headers,
        body: options.body === undefined ? undefined : JSON.stringify(options.body),
        signal: AbortSignal.timeout(this.timeoutMs),
      });
      const payload = await response.json().catch(() => null);
      const message =
        payload && typeof payload === "object" && typeof (payload as { message?: unknown }).message === "string"
          ? String((payload as { message: string }).message).slice(0, 300)
          : null;
      const data = response.ok ? (payload as T) : null;
      let safeMessage: string | null = null;
      if (!response.ok) {
        if (response.status === 401) safeMessage = "Steadfast refused the API key or secret key.";
        else if (response.status === 403) safeMessage = "Steadfast account is not allowed to do this right now. Check ownership (KYC) details.";
        else if (response.status === 429) safeMessage = "Steadfast rate limit reached. Wait before trying again.";
        else safeMessage = message ?? `Steadfast returned HTTP ${response.status}.`;
      }
      return { ok: response.ok, statusCode: response.status, data, message: safeMessage, latencyMs: Date.now() - started };
    } catch {
      return {
        ok: false,
        statusCode: 0,
        data: null,
        message: "Steadfast did not answer in time.",
        latencyMs: Date.now() - started,
      };
    }
  }

  /** Documented service check. No credentials needed; proves the host is reachable. */
  async ping(): Promise<SteadfastCallResult<Record<string, unknown>>> {
    return this.call<Record<string, unknown>>("GET", "/ping");
  }

  /** Documented balance. Read-only; proves the keys and books nothing. */
  async balance(credentials: Record<string, string>): Promise<SteadfastCallResult<Record<string, unknown>>> {
    return this.call<Record<string, unknown>>("GET", "/get_balance", { credentials });
  }

  /** Documented single booking. A caller must validate the payload first. */
  async createOrder(credentials: Record<string, string>, body: Record<string, unknown>): Promise<SteadfastCallResult<Record<string, unknown>>> {
    return this.call<Record<string, unknown>>("POST", "/create_order", { credentials, body });
  }
}
