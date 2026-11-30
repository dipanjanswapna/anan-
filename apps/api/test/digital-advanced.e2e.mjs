/**
 * Advanced digital commerce end-to-end check: provider adapter, automatic
 * retry, recurring subscriptions, refund ledger, suppliers and the six seeded
 * product types.
 *
 * Requires: API on http://127.0.0.1:4000 with
 *   DIGITAL_PROVIDER_MOCK_URL=http://127.0.0.1:4555/fulfill
 *   DIGITAL_PROVIDER_MAX_ATTEMPTS=3
 *   DIGITAL_RETRY_INTERVAL_MS=5000
 * and a migrated local PostgreSQL. This script hosts its own mock supplier on
 * port 4555. Run with `node apps/api/test/digital-advanced.e2e.mjs`.
 */
import http from "node:http";

const API = "http://127.0.0.1:4000/api/v1";
let pass = 0;
let fail = 0;
const check = (name, ok, detail = "") => {
  if (ok) {
    pass += 1;
    console.log(`PASS ${name}${detail ? ` — ${detail}` : ""}`);
  } else {
    fail += 1;
    console.log(`FAIL ${name}${detail ? ` — ${detail}` : ""}`);
  }
};

let mode = "success";
let failuresLeft = 0;
const mock = http.createServer((request, response) => {
  let body = "";
  request.on("data", (chunk) => (body += chunk));
  request.on("end", () => {
    if (failuresLeft > 0) {
      failuresLeft -= 1;
      response.writeHead(500, { "content-type": "application/json" });
      response.end(JSON.stringify({ message: "Temporary supplier outage" }));
      return;
    }
    if (mode === "reject") {
      response.writeHead(200, { "content-type": "application/json" });
      response.end(JSON.stringify({ status: "REJECTED", message: "Player ID not found", retryable: false }));
      return;
    }
    const parsed = JSON.parse(body || "{}");
    response.writeHead(200, { "content-type": "application/json" });
    response.end(JSON.stringify({ status: "SUCCESS", reference: `MOCK-${parsed.itemId?.slice(-6)}`, deliveryNote: `Top-up sent for player ${parsed.input?.playerId ?? "unknown"}.` }));
  });
});
await new Promise((resolve) => mock.listen(4555, "127.0.0.1", resolve));

async function req(path, { method = "GET", token, body } = {}) {
  const res = await fetch(`${API}${path}`, {
    method,
    headers: { ...(body ? { "content-type": "application/json" } : {}), ...(token ? { authorization: `Bearer ${token}` } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  let payload = null;
  try {
    payload = await res.json();
  } catch {
    payload = null;
  }
  return { status: res.status, payload };
}
const login = async (role) => (await req("/auth/demo", { method: "POST", body: { role } })).payload.sessionToken;
const admin = await login("ADMIN");
const customer = await login("CUSTOMER");
const stamp = Date.now().toString(36);

try {
  const typeList = await req("/admin/digital/types", { token: admin });
  const typeByCode = Object.fromEntries((typeList.payload.types ?? []).map((type) => [type.code, type]));
  const expected = ["AI_SUBSCRIPTION", "GAME_TOPUP", "GIFT_CARD", "SOFTWARE_LICENSE", "CLOUD_SERVICE", "DIGITAL_DOWNLOAD"];
  check("six digital categories are provisioned", expected.every((code) => typeByCode[code]), expected.filter((code) => !typeByCode[code]).join(", ") || "all present");

  const supplier = await req("/admin/digital/suppliers", {
    method: "POST",
    token: admin,
    body: { key: "mock", name: "ANAN Mock Top-up Provider", kind: "API", contactNote: "Sandbox adapter for automated checks." },
  });
  check("admin creates or reuses a supplier without storing a secret", [201, 409].includes(supplier.status), `status ${supplier.status}`);
  const suppliers = await req("/admin/digital/suppliers", { token: admin });
  const supplierRow = suppliers.payload.suppliers.find((row) => row.key === "mock");
  check("supplier list shows adapter configuration", Boolean(supplierRow?.adapterConfigured), JSON.stringify(suppliers.payload.adapters));
  const supplierOff = await req(`/admin/digital/suppliers/${supplierRow.id}`, { method: "PATCH", token: admin, body: { isActive: false } });
  const supplierOn = await req(`/admin/digital/suppliers/${supplierRow.id}`, { method: "PATCH", token: admin, body: { isActive: true } });
  check("admin can pause and re-enable a supplier", supplierOff.status === 200 && supplierOn.status === 200);

  const topup = await req("/admin/digital/products", {
    method: "POST",
    token: admin,
    body: {
      typeId: typeByCode.GAME_TOPUP.id,
      nameEn: `Mock Free Fire Top-up ${stamp}`,
      deliveryMode: "PROVIDER_API",
      supplierKey: "mock",
      status: "APPROVED",
      shortDescription: "Provider adapter sandbox product.",
      pricePaisa: 10000,
      costPaisa: 6000,
      plans: [{ name: "100 diamonds", pricePaisa: 10000, costPaisa: 6000 }],
    },
  });
  const topupPlan = topup.payload?.product?.plans?.[0];
  check("provider product is created for the mock supplier", topup.status === 201 && topupPlan, `status ${topup.status}`);
  const input = { playerId: "123456789", region: "Bangladesh" };
  const buy = (planId, extra = {}, itemInput = input) =>
    req("/digital/orders", {
      method: "POST",
      token: customer,
      body: { items: [{ planId, input: itemInput }], idempotencyKey: `adv-${stamp}-${Math.random().toString(36).slice(2)}`, paymentMethod: "MANUAL", ...extra },
    });

  const successBuy = await buy(topupPlan.id);
  if (!successBuy.payload?.order) console.log("order error", successBuy);
  const successPaid = await req(`/admin/digital/orders/${successBuy.payload.order.id}/mark-paid`, { method: "POST", token: admin, body: { reference: "ADV-1" } });
  const successOrder = successPaid.payload?.order;
  check("provider adapter delivers automatically after verified payment", successOrder?.status === "DELIVERED" && /MOCK-/.test(successOrder?.items?.[0]?.providerRef ?? ""), `${successOrder?.status}; ${successOrder?.items?.[0]?.providerRef}`);
  check("supplier reference is shown to the buyer", /MOCK-/.test((await req(`/digital/orders/${successOrder.id}`, { token: customer })).payload?.order?.items?.[0]?.deliveries?.[0]?.note ?? ""));
  check("order keeps a cost snapshot for margin reporting", successOrder?.items?.[0]?.unitCostPaisa === 6000, `${successOrder?.items?.[0]?.unitCostPaisa}`);

  mode = "success";
  failuresLeft = 1;
  const retryBuy = await buy(topupPlan.id);
  const retryPaid = await req(`/admin/digital/orders/${retryBuy.payload.order.id}/mark-paid`, { method: "POST", token: admin, body: {} });
  check("retryable provider failure lands in FAILED with an error", retryPaid.payload?.order?.status === "FAILED" && /HTTP 500/.test(retryPaid.payload?.order?.items?.[0]?.lastError ?? ""), retryPaid.payload?.order?.status);
  let autoRetried = null;
  for (let attempt = 0; attempt < 20; attempt += 1) {
    await new Promise((resolve) => setTimeout(resolve, 1500));
    autoRetried = (await req(`/admin/digital/orders/${retryBuy.payload.order.id}`, { token: admin })).payload.order;
    if (autoRetried.status === "DELIVERED") break;
  }
  check("retry worker recovers a transient supplier failure", autoRetried?.status === "DELIVERED" && autoRetried?.items?.[0]?.attempts >= 2, `${autoRetried?.status}; attempts ${autoRetried?.items?.[0]?.attempts}`);

  mode = "reject";
  const rejectedBuy = await buy(topupPlan.id);
  const rejected = await req(`/admin/digital/orders/${rejectedBuy.payload.order.id}/mark-paid`, { method: "POST", token: admin, body: {} });
  check("non-retryable supplier rejection goes to Admin review", rejected.payload?.order?.status === "REQUIRES_REVIEW" && /not found/i.test(rejected.payload?.order?.items?.[0]?.lastError ?? ""), rejected.payload?.order?.status);
  const manual = await req(`/admin/digital/orders/${rejectedBuy.payload.order.id}/items/${rejected.payload.order.items[0].id}/deliver`, {
    method: "POST",
    token: admin,
    body: { note: "Verified with supplier; player credited manually." },
  });
  check("admin can resolve a rejected provider order manually", manual.payload?.order?.status === "DELIVERED");

  const subscription = await req("/admin/digital/products", {
    method: "POST",
    token: admin,
    body: {
      typeId: typeByCode.AI_SUBSCRIPTION.id,
      nameEn: `Mock AI Subscription ${stamp}`,
      deliveryMode: "MANUAL",
      status: "APPROVED",
      shortDescription: "Authorised provisioning sandbox.",
      pricePaisa: 250000,
      costPaisa: 200000,
      plans: [{ name: "30 days", pricePaisa: 250000, costPaisa: 200000, durationDays: 30 }],
    },
  });
  const subscriptionPlan = subscription.payload.product.plans[0];
  const noConsent = await buy(subscriptionPlan.id, { autoRenew: true }, { accountEmail: "buyer@example.com" });
  check("auto-renew is refused without explicit consent", noConsent.status === 409, `status ${noConsent.status}`);
  const withConsent = await buy(subscriptionPlan.id, { autoRenew: true, autoRenewConsent: true }, { accountEmail: "buyer@example.com" });
  if (!withConsent.payload?.order) console.log("subscription order error", withConsent);
  const subscribed = await req(`/admin/digital/orders/${withConsent.payload.order.id}/mark-paid`, { method: "POST", token: admin, body: {} });
  const deliveredSubscription = await req(`/admin/digital/orders/${withConsent.payload.order.id}/items/${subscribed.payload.order.items[0].id}/deliver`, {
    method: "POST",
    token: admin,
    body: { note: "Authorised provider activated the 30-day plan for the delivery email." },
  });
  check("manual subscription delivery succeeds", deliveredSubscription.payload?.order?.status === "DELIVERED");
  const mySubscriptions = await req("/digital/subscriptions", { token: customer });
  const mySubscription = mySubscriptions.payload.subscriptions.find((row) => row.product.nameEn === subscription.payload.product.nameEn);
  check("customer sees their subscription, term and renewal consent", mySubscription?.status === "ACTIVE" && mySubscription?.autoRenew === true && mySubscription?.durationDays === 30, `${mySubscription?.status}`);
  const oldExpiry = new Date(mySubscription.expiresAt).getTime();
  const adminSubscriptions = await req("/admin/digital/subscriptions", { token: admin });
  check("admin subscription manager lists the term", adminSubscriptions.payload.subscriptions.some((row) => row.id === mySubscription.id));
  const renewed = await req(`/admin/digital/subscriptions/${mySubscription.id}/renew`, { method: "POST", token: admin, body: { paymentReference: "RENEW-ADV-1" } });
  check("admin records a renewal payment and extends expiry", renewed.status === 201 && new Date(renewed.payload.subscription.expiresAt).getTime() > oldExpiry, renewed.payload?.subscription?.expiresAt);
  const cancelled = await req(`/admin/digital/subscriptions/${mySubscription.id}/cancel`, { method: "POST", token: admin, body: { note: "Customer requested cancellation." } });
  const afterCancel = (await req("/digital/subscriptions", { token: customer })).payload.subscriptions.find((row) => row.id === mySubscription.id);
  check("admin cancellation reaches the customer record", cancelled.status === 201 && afterCancel?.status === "CANCELLED", afterCancel?.status);

  const financeBefore = (await req("/admin/digital/summary", { token: admin })).payload.finance;
  const refund = await req(`/admin/digital/orders/${successOrder.id}/refund`, { method: "POST", token: admin, body: { note: "Provider incident, refund approved." } });
  const financeAfter = (await req("/admin/digital/summary", { token: admin })).payload.finance;
  const ledger = await req("/admin/digital/ledger", { token: admin });
  check("refund creates an immutable ledger reversal", refund.payload?.order?.status === "REFUNDED" && ledger.payload.entries.some((entry) => entry.kind === "REFUND" && entry.orderNumber === successOrder.orderNumber));
  check("finance summary separates revenue, cost and margin", financeAfter.refundCount >= financeBefore.refundCount + 1 && financeAfter.refundedPaisa >= financeBefore.refundedPaisa + successOrder.totalPaisa && typeof financeAfter.marginPaisa === "number", JSON.stringify(financeAfter));

  const summary = (await req("/admin/digital/summary", { token: admin })).payload;
  check("provider success rate is reported", summary.providers.delivered >= 2 && typeof summary.providers.successRate === "number", JSON.stringify(summary.providers));
  const sellerDenied = await req("/admin/digital/subscriptions", { token: await login("SELLER") });
  check("subscription manager rejects non-admin sessions", sellerDenied.status === 403, `status ${sellerDenied.status}`);
} finally {
  mock.close();
}

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
