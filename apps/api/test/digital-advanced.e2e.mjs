/**
 * Advanced digital commerce end-to-end check: provider adapter, automatic
 * retry, retry exhaustion, recurring subscriptions, refund ledger, suppliers
 * and the six seeded product types.
 *
 * Requires: API on http://127.0.0.1:4000 started with the provider adapter
 * configured — without it every provider product correctly falls back to
 * MANUAL_REVIEW and this script cannot exercise the delivery paths:
 *   DIGITAL_PROVIDER_MOCK_URL=http://127.0.0.1:4555/fulfill
 *   DIGITAL_PROVIDER_MAX_ATTEMPTS=3
 *   DIGITAL_PROVIDER_TIMEOUT_MS=1000
 *   DIGITAL_RETRY_INTERVAL_MS=5000
 * plus a migrated local PostgreSQL. This script hosts its own mock supplier on
 * port 4555, so no real supplier and no provider credential is involved.
 *
 * Run with `node apps/api/test/digital-advanced.e2e.mjs`.
 * Exit codes: 0 all checks passed, 1 a check failed, 2 the API under test is
 * not configured for provider delivery (nothing was exercised).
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

// The mock supplier simulates every outcome the delivery engine must handle:
// success, a transient 5xx, a permanent rejection, and a response that never
// arrives inside the configured provider timeout.
let mode = "success";
let failuresLeft = 0;
const calls = [];
const pending = new Set();
const mock = http.createServer((request, response) => {
  let body = "";
  request.on("data", (chunk) => (body += chunk));
  request.on("end", () => {
    let parsed = {};
    try {
      parsed = JSON.parse(body || "{}");
    } catch {
      parsed = {};
    }
    calls.push({ itemId: parsed.itemId ?? null, orderNumber: parsed.orderNumber ?? null, at: Date.now() });
    if (mode === "hang") {
      // Longer than DIGITAL_PROVIDER_TIMEOUT_MS, so the adapter aborts.
      const timer = setTimeout(() => {
        pending.delete(timer);
        try {
          if (!response.writableEnded && !response.destroyed) {
            response.writeHead(200, { "content-type": "application/json" });
            response.end(JSON.stringify({ status: "SUCCESS", reference: "MOCK-LATE" }));
          }
        } catch {
          // The adapter already aborted the request; the late reply is discarded.
        }
      }, 4000);
      pending.add(timer);
      return;
    }
    if (mode === "down") {
      response.writeHead(503, { "content-type": "application/json" });
      response.end(JSON.stringify({ message: "Supplier unavailable" }));
      return;
    }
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

const waitForOrder = async (orderId, predicate, { polls = 40, interval = 1500 } = {}) => {
  let last = null;
  for (let poll = 0; poll < polls; poll += 1) {
    last = (await req(`/admin/digital/orders/${orderId}`, { token: admin })).payload?.order ?? null;
    if (last && predicate(last)) return last;
    await new Promise((resolve) => setTimeout(resolve, interval));
  }
  return last;
};

try {
  // Precondition: the API under test must have the mock adapter configured.
  // Without it the engine correctly parks provider items in MANUAL_REVIEW, and
  // running the scenarios anyway would report a dozen misleading failures.
  const adaptersAtStart = (await req("/admin/digital/suppliers", { token: admin })).payload?.adapters ?? [];
  if (!adaptersAtStart.includes("mock")) {
    console.log("BLOCKED: no provider adapter named \"mock\" is configured on the API under test.");
    console.log("Restart the API with: DIGITAL_PROVIDER_MOCK_URL=http://127.0.0.1:4555/fulfill \\");
    console.log("  DIGITAL_PROVIDER_MAX_ATTEMPTS=3 DIGITAL_PROVIDER_TIMEOUT_MS=1000 DIGITAL_RETRY_INTERVAL_MS=5000");
    mock.close();
    process.exit(2);
  }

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

  // A supplier that never answers must fail retryably, not hang the request or
  // deliver on a late response after the adapter already timed out.
  mode = "hang";
  const timeoutBuy = await buy(topupPlan.id);
  const timedOut = await req(`/admin/digital/orders/${timeoutBuy.payload.order.id}/mark-paid`, { method: "POST", token: admin, body: {} });
  const timedOutItem = timedOut.payload?.order?.items?.[0];
  check(
    "an unanswered provider request is recorded as a retryable failure",
    timedOut.payload?.order?.status === "FAILED" && /failed|timed out/i.test(timedOutItem?.lastError ?? ""),
    `${timedOut.payload?.order?.status}; ${timedOutItem?.lastError}`,
  );
  mode = "success";
  const timeoutRecovered = await waitForOrder(timeoutBuy.payload.order.id, (row) => row.status === "DELIVERED", { polls: 20, interval: 1500 });
  check(
    "a timed-out provider request is retried and delivered",
    timeoutRecovered?.status === "DELIVERED" && timeoutRecovered?.items?.[0]?.attempts >= 2,
    `${timeoutRecovered?.status}; attempts ${timeoutRecovered?.items?.[0]?.attempts}`,
  );

  // Retry budget: a supplier that stays down must stop at
  // DIGITAL_PROVIDER_MAX_ATTEMPTS and move to human review, never loop forever.
  mode = "down";
  const downBuy = await buy(topupPlan.id);
  const firstDown = await req(`/admin/digital/orders/${downBuy.payload.order.id}/mark-paid`, { method: "POST", token: admin, body: {} });
  check("a hard supplier outage keeps the order out of DELIVERED", firstDown.payload?.order?.status === "FAILED", firstDown.payload?.order?.status);
  const exhausted = await waitForOrder(
    downBuy.payload.order.id,
    (row) => row.status === "REQUIRES_REVIEW" && row.items?.[0]?.attempts >= 3,
    { polls: 40, interval: 1500 },
  );
  check(
    "retries stop at the configured maximum and go to review",
    exhausted?.status === "REQUIRES_REVIEW" && exhausted?.items?.[0]?.attempts === 3,
    `${exhausted?.status}; attempts ${exhausted?.items?.[0]?.attempts}`,
  );
  mode = "success";
  const recoveredAfterOutage = await req(`/admin/digital/orders/${downBuy.payload.order.id}/retry`, { method: "POST", token: admin, body: {} });
  check(
    "an operator retry after an outage resets attempts and delivers",
    recoveredAfterOutage.payload?.order?.status === "DELIVERED" && recoveredAfterOutage.payload?.order?.items?.[0]?.attempts === 1,
    `${recoveredAfterOutage.payload?.order?.status}; attempts ${recoveredAfterOutage.payload?.order?.items?.[0]?.attempts}`,
  );

  // Idempotency: a delivered item is never sent to the supplier a second time
  // and never receives a second delivery record, so a code cannot be issued twice.
  const itemId = successOrder?.items?.[0]?.id;
  const replayAttempt = await req(`/admin/digital/orders/${successOrder.id}/retry`, { method: "POST", token: admin, body: {} });
  const replayOrder = (await req(`/admin/digital/orders/${successOrder.id}`, { token: admin })).payload?.order;
  const providerCallsForItem = calls.filter((call) => call.itemId === itemId).length;
  check(
    "a delivered provider item is never charged to the supplier twice",
    replayAttempt.status === 409 && replayOrder?.status === "DELIVERED" && replayOrder?.items?.[0]?.deliveries?.length === 1 && providerCallsForItem === 1,
    `status ${replayAttempt.status}; deliveries ${replayOrder?.items?.[0]?.deliveries?.length}; provider calls ${providerCallsForItem}`,
  );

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
  // Authorization contract: no session is 401 (unauthenticated); a valid
  // seller session is 403 (authenticated, not permitted). Neither may be 500
  // and the seller must not be able to read the subscription manager.
  const anonymousDenied = await req("/admin/digital/subscriptions");
  check("admin console rejects an unauthenticated request with 401", anonymousDenied.status === 401, `status ${anonymousDenied.status}`);
  const sellerDenied = await req("/admin/digital/subscriptions", { token: await login("SELLER") });
  check("admin console rejects an authenticated seller with 403", sellerDenied.status === 403, `status ${sellerDenied.status}`);
} finally {
  for (const timer of pending) clearTimeout(timer);
  mock.close();
}

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
