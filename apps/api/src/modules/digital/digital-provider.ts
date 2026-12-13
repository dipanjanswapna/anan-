/**
 * Standardised provider adapter contract.
 *
 * A digital product with `deliveryMode = PROVIDER_API` is fulfilled through an
 * adapter selected by its `supplierKey`. No supplier secret is stored in the
 * database: an adapter reads its URL/token from deployment environment
 * variables, so credentials never reach the storefront, an API response or a
 * log line.
 *
 * Adding a new supplier means adding one adapter (or configuring the generic
 * HTTP JSON adapter below) and testing it against a sandbox. The Admin console
 * then attaches the supplier key to any number of products.
 */

export type ProviderFulfillmentInput = {
  itemId: string;
  orderNumber: string;
  productName: string;
  planName: string | null;
  quantity: number;
  input: Record<string, unknown>;
  supplierKey: string;
};

export type ProviderFulfillmentResult =
  | { outcome: "DELIVERED"; reference: string; note?: string }
  | { outcome: "FAILED"; error: string; retryable: boolean };

export interface DigitalProviderAdapter {
  key: string;
  fulfill(input: ProviderFulfillmentInput): Promise<ProviderFulfillmentResult>;
}

const normalized = (supplierKey: string) => supplierKey.trim().toUpperCase().replace(/[^A-Z0-9]+/g, "_");

export function providerEnvKey(supplierKey: string): string {
  return `DIGITAL_PROVIDER_${normalized(supplierKey)}`;
}

/**
 * Generic HTTP JSON adapter. Configure with:
 *   DIGITAL_PROVIDER_<KEY>_URL=https://supplier.example/fulfil
 *   DIGITAL_PROVIDER_<KEY>_TOKEN=<bearer token>
 * The request body carries only the order and customer input the supplier
 * needs. The response must be `{ "status": "SUCCESS", "reference": "...",
 * "deliveryNote": "..." }`; any other status is a failed attempt.
 */
export function resolveProviderAdapter(supplierKey: string | null | undefined): DigitalProviderAdapter | null {
  if (!supplierKey) return null;
  const env = providerEnvKey(supplierKey);
  const url = process.env[`${env}_URL`];
  if (!url) return null;
  const token = process.env[`${env}_TOKEN`];
  const timeoutMs = Math.min(Math.max(Number(process.env.DIGITAL_PROVIDER_TIMEOUT_MS ?? 12000) || 12000, 1000), 30000);
  const key = supplierKey;

  return {
    key,
    async fulfill(input) {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), timeoutMs);
      try {
        const response = await fetch(url, {
          method: "POST",
          headers: {
            "content-type": "application/json",
            "x-anan-provider-key": key,
            ...(token ? { authorization: `Bearer ${token}` } : {}),
          },
          body: JSON.stringify({
            orderNumber: input.orderNumber,
            itemId: input.itemId,
            product: input.productName,
            plan: input.planName,
            quantity: input.quantity,
            input: input.input,
          }),
          signal: controller.signal,
        });
        const payload = (await response.json().catch(() => ({}))) as Record<string, unknown>;
        if (!response.ok) {
          const retryable = response.status >= 500 || response.status === 408 || response.status === 429;
          return { outcome: "FAILED", error: `Supplier responded with HTTP ${response.status}.`, retryable };
        }
        const status = String(payload.status ?? "").toUpperCase();
        const reference = typeof payload.reference === "string" ? payload.reference.trim() : "";
        const note = typeof payload.deliveryNote === "string" ? payload.deliveryNote.trim() : "";
        if (["SUCCESS", "DELIVERED", "COMPLETED", "OK"].includes(status) && reference) {
          return { outcome: "DELIVERED", reference, note: note || `Provider reference ${reference}` };
        }
        const message = typeof payload.message === "string" ? payload.message.trim() : "";
        return {
          outcome: "FAILED",
          error: (message ? `Supplier rejected the order: ${message}` : reference ? `Supplier returned an unrecognised status: ${status || "unknown"}.` : "Supplier response did not include a transaction reference.").slice(0, 300),
          retryable: Boolean(payload.retryable),
        };
      } catch {
        return { outcome: "FAILED", error: "Supplier request failed or timed out. The order is queued for review.", retryable: true };
      } finally {
        clearTimeout(timer);
      }
    },
  };
}

export function providerStatus() {
  const prefix = "DIGITAL_PROVIDER_";
  return Object.keys(process.env)
    .filter((name) => name.startsWith(prefix) && name.endsWith("_URL"))
    .map((name) => name.slice(prefix.length, -4).toLowerCase())
    .sort();
}

export function maxProviderAttempts(): number {
  return Math.min(Math.max(Number(process.env.DIGITAL_PROVIDER_MAX_ATTEMPTS ?? 3) || 3, 1), 10);
}

/**
 * Prefix written on an item whose supplier call may have completed even though
 * its answer never reached us. A plain Retry must not send such an item to the
 * supplier again without a human confirming it did not already deliver, or the
 * customer can receive two licences for one payment.
 */
export const SUPPLIER_UNCERTAIN_PREFIX = "SUPPLIER_MAY_HAVE_DELIVERED:";

/** True when an item's last error says a supplier call may have completed. */
export function isSupplierUncertain(lastError: string | null | undefined): boolean {
  return typeof lastError === "string" && lastError.startsWith(SUPPLIER_UNCERTAIN_PREFIX);
}

/**
 * How long a worker may hold a delivery claim before the attempt is treated as
 * abandoned. It must comfortably exceed the provider timeout, otherwise a slow
 * but healthy supplier call would be recovered underneath itself.
 */
export function providerClaimLeaseMs(): number {
  const configured = Number(process.env.DIGITAL_CLAIM_LEASE_MS ?? 120000);
  const lease = Number.isFinite(configured) ? configured : 120000;
  return Math.min(Math.max(lease, 10000), 15 * 60 * 1000);
}
