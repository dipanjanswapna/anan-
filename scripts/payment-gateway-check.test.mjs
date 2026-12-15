import { test } from "node:test";
import assert from "node:assert/strict";
import { checkPaymentGateways } from "./payment-gateway-check.mjs";

test("passes when no gateway is configured", () => {
  const result = checkPaymentGateways({});
  assert.deepEqual(result.errors, []);
});

test("requires the SSLCommerz partner and public URLs", () => {
  const result = checkPaymentGateways({ SSLCOMMERZ_STORE_ID: "store" });
  assert.ok(result.errors.some((error) => error.includes("SSLCOMMERZ_STORE_PASSWORD")));
  assert.ok(result.errors.some((error) => error.includes("ANAN_PUBLIC_API_URL")));
});

test("requires all bKash credentials together", () => {
  const result = checkPaymentGateways({ BKASH_API_KEY: "key" });
  assert.ok(result.errors.includes("BKASH_API_SECRET is missing."));
});
