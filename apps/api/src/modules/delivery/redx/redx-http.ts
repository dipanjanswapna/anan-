import { Injectable } from "@nestjs/common";

/**
 * Direct RedX OpenAPI client (v1.0.0-beta) for pickup stores, areas,
 * charge calculator, parcel track/info and parcel update/cancel.
 * Parcel creation stays on the existing courier-client path (same payload
 * builder, idempotent claim); this client covers the store/parcel
 * management calls the RouteXpress wrapper does not expose cleanly.
 *
 * Auth: `API-ACCESS-TOKEN: Bearer <token>` per the RedX document. The
 * token is passed in by the caller from encrypted storage / env and is
 * never logged, stored or returned here.
 */
export function redxBaseUrl(environment: string): string {
  return environment === "sandbox"
    ? "https://sandbox.redx.com.bd/v1.0.0-beta"
    : "https://openapi.redx.com.bd/v1.0.0-beta";
}

export type RedxHttpResult = { ok: boolean; status: number; data: any; message: string | null };

@Injectable()
export class RedxHttp {
  /** Injectable for tests by assignment; Nest must not try to resolve it. */
  fetchImpl: typeof fetch = fetch;

  private async call(
    environment: string, token: string, method: string, path: string, body?: unknown,
  ): Promise<RedxHttpResult> {
    if (!token.trim()) return { ok: false, status: 0, data: null, message: "RedX token is not configured." };
    const timeoutMs = Math.min(120_000, Math.max(5_000, Number(process.env.COURIER_PROVIDER_TIMEOUT_MS ?? 30_000) || 30_000));
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const response = await this.fetchImpl(`${redxBaseUrl(environment)}${path}`, {
        method,
        headers: {
          "API-ACCESS-TOKEN": `Bearer ${token.trim()}`,
          "content-type": "application/json",
          accept: "application/json",
        },
        body: body === undefined ? undefined : JSON.stringify(body),
        signal: controller.signal,
      });
      const data = await response.json().catch(() => null);
      const message = data && typeof data === "object"
        ? String((data as Record<string, unknown>).message ?? (data as Record<string, unknown>).error ?? "") || null
        : null;
      return { ok: response.ok, status: response.status, data, message: response.ok ? null : message ?? `RedX returned HTTP ${response.status}.` };
    } catch (error) {
      return { ok: false, status: 0, data: null, message: error instanceof Error && error.name === "AbortError" ? "RedX did not answer in time." : "RedX could not be reached." };
    } finally {
      clearTimeout(timer);
    }
  }

  areas(environment: string, token: string, filter?: { postCode?: string; districtName?: string }) {
    const query = filter?.postCode
      ? `?post_code=${encodeURIComponent(filter.postCode)}`
      : filter?.districtName
        ? `?district_name=${encodeURIComponent(filter.districtName)}`
        : "";
    return this.call(environment, token, "GET", `/areas${query}`);
  }

  createPickupStore(environment: string, token: string, input: { name: string; phone: string; address: string; areaId: number }) {
    return this.call(environment, token, "POST", "/pickup/store", {
      name: input.name, phone: input.phone, address: input.address, area_id: input.areaId,
    });
  }

  listPickupStores(environment: string, token: string) {
    return this.call(environment, token, "GET", "/pickup/stores");
  }

  pickupStoreInfo(environment: string, token: string, storeId: string) {
    return this.call(environment, token, "GET", `/pickup/store/${encodeURIComponent(storeId)}`);
  }

  chargeCalculator(environment: string, token: string, input: { deliveryAreaId: number; pickupAreaId: number; codAmountPaisa: bigint; weightGrams?: number | null }) {
    const query = new URLSearchParams({
      delivery_area_id: String(input.deliveryAreaId),
      pickup_area_id: String(input.pickupAreaId),
      cash_collection_amount: String(Math.round(Number(input.codAmountPaisa) / 100)),
      weight: String(input.weightGrams && input.weightGrams > 0 ? Math.round(input.weightGrams) : 500),
    });
    return this.call(environment, token, "GET", `/charge/charge_calculator?${query.toString()}`);
  }

  trackParcel(environment: string, token: string, trackingId: string) {
    return this.call(environment, token, "GET", `/parcel/track/${encodeURIComponent(trackingId)}`);
  }

  parcelInfo(environment: string, token: string, trackingId: string) {
    return this.call(environment, token, "GET", `/parcel/info/${encodeURIComponent(trackingId)}`);
  }

  /** PATCH /parcels — update (e.g. cash collection / address) or cancel. */
  updateParcel(environment: string, token: string, body: Record<string, unknown>) {
    return this.call(environment, token, "PATCH", "/parcels", body);
  }
}
