import { Injectable, Optional } from "@nestjs/common";

/**
 * The only place that speaks to the Pathao HTTP API.
 *
 * It is deliberately narrow:
 * - the base URL comes from `pathaoBaseUrl(environment)`, never from a caller;
 * - the request body and headers are never logged, so no token or credential
 *   can reach a log line;
 * - a provider failure becomes `{ ok: false, message }` with the provider's own
 *   sentence, not a thrown object that could carry the request.
 *
 * Only endpoints that are documented for the merchant API are used here.
 * This is the single Pathao HTTP client: login, refresh, stores, booking and
 * status all go through this class. RouteXpress still serves the other five
 * couriers; it no longer opens a Pathao connection of its own.
 */

export type PathaoCallResult<T> = {
  ok: boolean;
  statusCode: number;
  data: T | null;
  message: string | null;
  latencyMs: number;
};

export type PathaoStoreRow = {
  store_id: number | string;
  store_name: string;
  store_address: string;
  is_active: number | boolean;
  city_id?: number | string | null;
  zone_id?: number | string | null;
  hub_id?: number | string | null;
  is_default_store?: number | boolean;
  is_default_return_store?: number | boolean;
};

export type PathaoRefreshResult = {
  token_type?: string;
  api_token?: string;
  refresh_token?: string;
  expires_in?: number;
  refresh_token_expires_in?: number;
};

export type PathaoTokenIssue = {
  access_token?: string;
  refresh_token?: string;
  expires_in?: number | string;
  refresh_token_expires_in?: number | string;
  token_type?: string;
};

export type PathaoOrderResponse = {
  consignment_id?: string;
  order_status?: string;
  delivery_fee?: number | string;
  message?: string;
};

@Injectable()
export class PathaoHttp {
  // The timeout is a plain number, not a Nest provider. @Optional() stops the
  // Nest injector from trying to resolve the primitive design type, which
  // fails at boot on Nest 11. The default still applies when Nest passes
  // undefined; tests can pass an explicit timeout.
  constructor(@Optional() private readonly timeoutMs = 10_000) {}

  async call<T>(
    baseUrl: string,
    method: "GET" | "POST",
    path: string,
    options: { token?: string; body?: unknown } = {},
  ): Promise<PathaoCallResult<T>> {
    const started = Date.now();
    const headers: Record<string, string> = { accept: "application/json" };
    if (options.body !== undefined) headers["content-type"] = "application/json";
    if (options.token) headers.authorization = `Bearer ${options.token}`;
    try {
      const response = await fetch(`${baseUrl}${path}`, {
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
      return {
        ok: response.ok,
        statusCode: response.status,
        data: response.ok ? (payload as T) : null,
        message: response.ok ? null : message ?? `Pathao returned HTTP ${response.status}.`,
        latencyMs: Date.now() - started,
      };
    } catch {
      // A timeout, refused connection or invalid SSL is reported as one shape;
      // never include the URL query or headers here.
      return {
        ok: false,
        statusCode: 0,
        data: null,
        message: "Pathao did not answer in time.",
        latencyMs: Date.now() - started,
      };
    }
  }

  /** Documented refresh call: the old refresh token stops working at once. */
  refreshToken(baseUrl: string, refreshToken: string): Promise<PathaoCallResult<PathaoRefreshResult>> {
    return this.call<PathaoRefreshResult>(baseUrl, "POST", "/v2/refresh-token", {
      body: { refresh_token: refreshToken },
    });
  }

  /** Documented store list. The only provider evidence of store activation. */
  async stores(baseUrl: string, token: string): Promise<PathaoCallResult<{ data?: { data?: PathaoStoreRow[] } }>> {
    return this.call<{ data?: { data?: PathaoStoreRow[] } }>(baseUrl, "GET", "/v2/stores", { token });
  }

  /**
   * Documented store creation (`POST /v2/stores`). The body is the provider's
   * own field names, built by `buildPathaoStorePayload`; it is never logged.
   */
  async createStore(baseUrl: string, token: string, body: Record<string, unknown>): Promise<PathaoCallResult<Record<string, unknown>>> {
    const result = await this.call<{ data?: Record<string, unknown> } & Record<string, unknown>>(baseUrl, "POST", "/v2/stores", { token, body });
    if (result.ok && result.data) {
      const data = (result.data.data ?? result.data) as Record<string, unknown>;
      return { ...result, data };
    }
    return { ...result, data: null };
  }

  /** Documented city list for the location cache. */
  async cities(baseUrl: string, token: string) {
    return this.locationList(baseUrl, token, "/aladdin/api/v1/city-list");
  }

  /** Documented zone list for one Pathao city. */
  async zones(baseUrl: string, token: string, cityId: number) {
    return this.locationList(baseUrl, token, `/aladdin/api/v1/zone-list/${encodeURIComponent(String(cityId))}`);
  }

  /** Documented area list for one Pathao zone. */
  async areas(baseUrl: string, token: string, zoneId: number) {
    return this.locationList(baseUrl, token, `/aladdin/api/v1/area-list/${encodeURIComponent(String(zoneId))}`);
  }

  private async locationList(baseUrl: string, token: string, path: string): Promise<PathaoCallResult<Array<{ id: number; name: string }>>> {
    const result = await this.call<{ data?: unknown }>(baseUrl, "GET", path, { token });
    if (!result.ok || !result.data) return { ...result, data: null };
    const root = (result.data as { data?: unknown }).data;
    const wrap = root && typeof root === "object" ? (root as { data?: unknown }).data : root;
    const list = Array.isArray(wrap) ? wrap : [];
    const rows = list
      .map((row) => {
        const r = row as { id?: unknown; name?: unknown };
        const id = Number(r.id);
        const name = String(r.name ?? "").trim();
        return Number.isInteger(id) && id > 0 && name ? { id, name } : null;
      })
      .filter((row): row is { id: number; name: string } => Boolean(row));
    return { ...result, data: rows };
  }

  /** Merchant login (password grant). The token service is the only caller. */
  issueToken(baseUrl: string, credentials: Record<string, string>): Promise<PathaoCallResult<PathaoTokenIssue>> {
    return this.call<PathaoTokenIssue>(baseUrl, "POST", "/aladdin/api/v1/issue-token", {
      body: {
        client_id: credentials.PATHAO_API_KEY ?? "",
        client_secret: credentials.PATHAO_API_SECRET ?? "",
        grant_type: "password",
        username: credentials.PATHAO_USERNAME ?? "",
        password: credentials.PATHAO_PASSWORD ?? "",
      },
    });
  }

  /** Documented order create. A booking that timed out is never retried here. */
  async createOrder(baseUrl: string, token: string, body: Record<string, unknown>): Promise<PathaoCallResult<PathaoOrderResponse>> {
    const result = await this.call<PathaoOrderResponse & { data?: PathaoOrderResponse }>(
      baseUrl,
      "POST",
      "/aladdin/api/v1/orders",
      { token, body },
    );
    if (result.ok && result.data) {
      // The provider wraps the parcel in `data`; accept both shapes.
      const data = (result.data.data ?? result.data) as PathaoOrderResponse;
      return { ...result, data };
    }
    return { ...result, data: null };
  }

  /** Documented order info by consignment ID. */
  async orderInfo(baseUrl: string, token: string, consignmentId: string): Promise<PathaoCallResult<Record<string, unknown>>> {
    const id = encodeURIComponent(consignmentId);
    const result = await this.call<{ data?: Record<string, unknown> } & Record<string, unknown>>(
      baseUrl,
      "GET",
      `/aladdin/api/v1/orders/${id}/info`,
      { token },
    );
    if (result.ok && result.data) {
      const data = (result.data.data ?? result.data) as Record<string, unknown>;
      return { ...result, data };
    }
    return { ...result, data: null };
  }
}
