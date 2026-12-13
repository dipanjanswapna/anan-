/**
 * Digital delivery recovery and claim-lease end-to-end check.
 *
 * Reproduces the two failure modes the lease was added for:
 *   - a worker that died after claiming an item (PROCESSING with an expired
 *     claim) while a supplier call may have been in flight;
 *   - a worker that died before any external side effect (local code-pool
 *     delivery), which is safe to retry;
 * plus concurrent worker claims and duplicate-delivery protection.
 *
 * Items are put into the crashed state through Prisma on the same database the
 * API uses; everything the engine does afterwards (recovery, retry, delivery,
 * events, supplier calls) is observed through the API, the database and a local
 * mock supplier. No real supplier or credential is involved.
 *
 * Requires: API on http://127.0.0.1:4000 started with
 *   DIGITAL_PROVIDER_MOCK_URL=http://127.0.0.1:4555/fulfill
 *   DIGITAL_PROVIDER_MAX_ATTEMPTS=3
 *   DIGITAL_PROVIDER_TIMEOUT_MS=2000
 *   DIGITAL_RETRY_INTERVAL_MS=5000
 * Run with `node apps/api/test/digital-recovery.e2e.mjs`.
 */
import http from "node:http";
import { PrismaClient } from "@prisma/client";

const API = "http://127.0.0.1:4000/api/v1";
const prisma = new PrismaClient();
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
const calls = [];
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
    calls.push({ itemId: parsed.itemId ?? null, at: Date.now() });
    const reply = () => {
      if (mode === "down") {
        response.writeHead(503, { "content-type": "application/json" });
        response.end(JSON.stringify({ message: "Supplier unavailable" }));
        return;
      }
      response.writeHead(200, { "content-type": "application/json" });
      response.end(JSON.stringify({ status: "SUCCESS", reference: `REC-${String(parsed.itemId).slice(-6)}`, deliveryNote: "Recovered delivery." }));
    };
    if (mode === "slow") setTimeout(reply, 900);
    else reply();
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
const callsFor = (itemId) => calls.filter((call) => call.itemId === itemId).length;

async function waitFor(probe, predicate, { polls = 30, interval = 1500 } = {}) {
  let last = null;
  for (let poll = 0; poll < polls; poll += 1) {
    last = await probe();
    if (predicate(last)) return last;
    await new Promise((resolve) => setTimeout(resolve, interval));
  }
  return last;
}
const orderOf = async (orderId) => (await req(`/admin/digital/orders/${orderId}`, { token: admin })).payload?.order ?? null;

/** Place an unpaid digital order for a plan. */
async function placeOrder(planId, key) {
  const response = await req("/digital/orders", {
    method: "POST",
    token: customer,
    body: { items: [{ planId, input: { playerId: "123456789", region: "Bangladesh" } }], idempotencyKey: key, paymentMethod: "MANUAL" },
  });
  if (!response.payload?.order) throw new Error(`order creation failed: ${JSON.stringify(response)}`);
  return response.payload.order;
}

/**
 * Put an unpaid order into the exact state a crashed worker leaves behind:
 * paid, item claimed, claim already expired.
 */
async function simulateCrash(order, { attempts = 2, expired = true, nullClaim = false } = {}) {
  const item = order.items[0];
  await prisma.digitalOrder.update({ where: { id: order.id }, data: { status: "QUEUED", paidAt: new Date() } });
  if (nullClaim) {
    // Pre-migration style claim: PROCESSING with no claim columns at all.
    await prisma.$executeRaw`
      UPDATE "DigitalOrderItem"
      SET "fulfillmentStatus" = 'PROCESSING'::"DigitalFulfillmentStatus",
          "attempts" = ${attempts},
          "claimOwner" = NULL,
          "claimExpiresAt" = NULL,
          "updatedAt" = now() - interval '10 minutes'
      WHERE "id" = ${item.id}`;
  } else {
    await prisma.digitalOrderItem.update({
      where: { id: item.id },
      data: {
        fulfillmentStatus: "PROCESSING",
        attempts,
        claimOwner: "crashed-worker-instance",
        claimExpiresAt: expired ? new Date(Date.now() - 60_000) : new Date(Date.now() + 120_000),
        lastError: null,
      },
    });
  }
  await prisma.digitalOrderEvent.create({
    data: { orderId: order.id, actorRole: "SYSTEM", eventType: "TEST_CRASH_SIMULATED", note: "Test fixture: worker claim abandoned." },
  });
  return item.id;
}

const eventsOf = (orderId) =>
  prisma.digitalOrderEvent.findMany({ where: { orderId }, select: { eventType: true, note: true }, orderBy: { createdAt: "asc" } });

try {
  const adapters = (await req("/admin/digital/suppliers", { token: admin })).payload?.adapters ?? [];
  if (!adapters.includes("mock")) {
    console.log("BLOCKED: no provider adapter named \"mock\" is configured on the API under test.");
    console.log("Restart the API with DIGITAL_PROVIDER_MOCK_URL=http://127.0.0.1:4555/fulfill DIGITAL_PROVIDER_MAX_ATTEMPTS=3 DIGITAL_PROVIDER_TIMEOUT_MS=2000 DIGITAL_RETRY_INTERVAL_MS=5000");
    mock.close();
    await prisma.$disconnect();
    process.exit(2);
  }

  const types = (await req("/admin/digital/types", { token: admin })).payload.types;
  const topupType = types.find((row) => row.code === "GAME_TOPUP");

  // ---- A. provider claim abandoned while a supplier call may be in flight ----
  const providerProduct = await req("/admin/digital/products", {
    method: "POST",
    token: admin,
    body: {
      typeId: topupType.id,
      nameEn: `Recovery Provider ${stamp}`,
      deliveryMode: "PROVIDER_API",
      supplierKey: "mock",
      status: "APPROVED",
      shortDescription: "Recovery fixture.",
      pricePaisa: 10000,
      costPaisa: 6000,
      plans: [{ name: "100 diamonds", pricePaisa: 10000, costPaisa: 6000 }],
    },
  });
  const providerPlan = providerProduct.payload?.product?.plans?.[0];

  const providerOrder = await placeOrder(providerPlan.id, `rec-provider-${stamp}`);
  const providerItemId = await simulateCrash(providerOrder);
  const recoveredProvider = await waitFor(
    () => orderOf(providerOrder.id),
    (row) => row?.items?.[0]?.fulfillmentStatus === "MANUAL_REVIEW",
  );
  const providerItem = recoveredProvider?.items?.[0];
  check(
    "an expired provider claim is recovered into review, not silently retried",
    recoveredProvider?.status === "REQUIRES_REVIEW" && providerItem?.fulfillmentStatus === "MANUAL_REVIEW",
    `${recoveredProvider?.status}; ${providerItem?.fulfillmentStatus}`,
  );
  check(
    "the recovered provider item explains that a delivery may already exist",
    /may already have delivered|supplier may already/i.test(providerItem?.lastError ?? ""),
    providerItem?.lastError,
  );
  check("recovery never calls the supplier on its own", callsFor(providerItemId) === 0, `${callsFor(providerItemId)} call(s)`);
  check(
    "recovery keeps the attempt count instead of resetting the retry budget",
    providerItem?.attempts === 2,
    `${providerItem?.attempts}`,
  );
  const providerClaim = await prisma.digitalOrderItem.findUnique({
    where: { id: providerItemId },
    select: { claimOwner: true, claimExpiresAt: true },
  });
  check("a terminal state clears the claim", providerClaim.claimOwner === null && providerClaim.claimExpiresAt === null, JSON.stringify(providerClaim));
  const providerEvents = (await eventsOf(providerOrder.id)).map((event) => event.eventType);
  check(
    "the recovery is recorded as an order event",
    providerEvents.includes("TEST_CRASH_SIMULATED") && providerEvents.includes("CLAIM_EXPIRED_REVIEW"),
    providerEvents.join(","),
  );

  // An operator can still resolve it explicitly, but only after confirming the
  // supplier did not already deliver: a plain retry must be refused, because a
  // second supplier call could deliver the product twice.
  mode = "success";
  const blindRetry = await req(`/admin/digital/orders/${providerOrder.id}/retry`, { method: "POST", token: admin, body: {} });
  check(
    "a plain retry of a maybe-delivered provider item is refused",
    blindRetry.status === 409 && callsFor(providerItemId) === 0,
    `status ${blindRetry.status}; supplier calls ${callsFor(providerItemId)}`,
  );
  const recoveredByOperator = await req(`/admin/digital/orders/${providerOrder.id}/retry`, {
    method: "POST",
    token: admin,
    body: { confirmSupplierChecked: true },
  });
  check(
    "an operator retry with supplier confirmation delivers the recovered order",
    recoveredByOperator.payload?.order?.status === "DELIVERED" && callsFor(providerItemId) === 1,
    `${recoveredByOperator.payload?.order?.status}; supplier calls ${callsFor(providerItemId)}`,
  );

  // ---- B. local (code pool) claim abandoned before any side effect ----------
  const giftType = types.find((row) => row.code === "GIFT_CARD");
  const codeProduct = await req("/admin/digital/products", {
    method: "POST",
    token: admin,
    body: {
      typeId: giftType.id,
      nameEn: `Recovery Code Pool ${stamp}`,
      deliveryMode: "CODE_POOL",
      status: "APPROVED",
      shortDescription: "Recovery fixture code pool.",
      pricePaisa: 5000,
      costPaisa: 3000,
      plans: [{ name: "Gift card", pricePaisa: 5000, costPaisa: 3000 }],
    },
  });
  const codePlan = codeProduct.payload?.product?.plans?.[0];
  await req(`/admin/digital/products/${codeProduct.payload.product.id}/codes`, {
    method: "POST",
    token: admin,
    body: { codes: [`RECOVERY-CODE-${stamp}`, `RECOVERY-CODE-LEGACY-${stamp}`], planId: codePlan.id },
  });

  const codeOrder = await placeOrder(codePlan.id, `rec-code-${stamp}`);
  const codeItemId = await simulateCrash(codeOrder, { attempts: 1 });
  const recoveredCode = await waitFor(() => orderOf(codeOrder.id), (row) => row?.items?.[0]?.fulfillmentStatus === "SUCCEEDED");
  const codeItem = recoveredCode?.items?.[0];
  const codeDeliveries = await prisma.digitalDelivery.count({ where: { itemId: codeItemId, type: "CODE" } });
  const deliveredCodes = await prisma.digitalCode.count({ where: { orderItemId: codeItemId, status: "DELIVERED" } });
  check(
    "an abandoned local claim is recovered and delivered",
    recoveredCode?.status === "DELIVERED" && codeItem?.fulfillmentStatus === "SUCCEEDED",
    `${recoveredCode?.status}; ${codeItem?.fulfillmentStatus}`,
  );
  check(
    "recovery issues exactly one code and one delivery record",
    codeDeliveries === 1 && deliveredCodes === 1,
    `deliveries ${codeDeliveries}; codes ${deliveredCodes}`,
  );
  check("the recovered delivery records a new attempt", codeItem?.attempts === 2, `${codeItem?.attempts}`);
  const codeEvents = (await eventsOf(codeOrder.id)).map((event) => event.eventType);
  check("the code-pool recovery is recorded", codeEvents.includes("CLAIM_RECOVERED") && codeEvents.includes("FULFILLED"), codeEvents.join(","));

  // ---- C. pre-migration PROCESSING row with no claim at all ----------------
  const legacyOrder = await placeOrder(codePlan.id, `rec-legacy-${stamp}`);
  const legacyItemId = await simulateCrash(legacyOrder, { attempts: 1, nullClaim: true });
  const legacyRecovered = await waitFor(() => orderOf(legacyOrder.id), (row) => row?.items?.[0]?.fulfillmentStatus === "SUCCEEDED");
  check(
    "a PROCESSING row from before the claim columns is recovered too",
    legacyRecovered?.status === "DELIVERED" && (await prisma.digitalDelivery.count({ where: { itemId: legacyItemId, type: "CODE" } })) === 1,
    `${legacyRecovered?.status}`,
  );

  // ---- D. two workers, one item -------------------------------------------
  const raceOrder = await placeOrder(providerPlan.id, `rec-race-${stamp}`);
  mode = "down";
  const firstAttempt = await req(`/admin/digital/orders/${raceOrder.id}/mark-paid`, { method: "POST", token: admin, body: {} });
  const raceItemId = raceOrder.items[0].id;
  check("a hard supplier outage leaves the item retryable", firstAttempt.payload?.order?.status === "FAILED", firstAttempt.payload?.order?.status);

  mode = "slow";
  const callsBefore = callsFor(raceItemId);
  const [retryOne, retryTwo] = await Promise.all([
    req(`/admin/digital/orders/${raceOrder.id}/retry`, { method: "POST", token: admin, body: {} }),
    req(`/admin/digital/orders/${raceOrder.id}/retry`, { method: "POST", token: admin, body: {} }),
  ]);
  const raceResult = await waitFor(() => orderOf(raceOrder.id), (row) => row?.status === "DELIVERED", { polls: 20, interval: 1000 });
  const raceCalls = callsFor(raceItemId) - callsBefore;
  check(
    "two concurrent workers deliver the item only once",
    raceResult?.status === "DELIVERED" && raceCalls === 1,
    `${raceResult?.status}; supplier calls ${raceCalls}; retry statuses ${retryOne.status}/${retryTwo.status}`,
  );
  const raceDeliveries = await prisma.digitalDelivery.count({ where: { itemId: raceItemId, type: "PROVIDER" } });
  check("a concurrent race cannot write a second delivery record", raceDeliveries === 1, `${raceDeliveries}`);

  // ---- E. already delivered ------------------------------------------------
  const duplicate = await req(`/admin/digital/orders/${raceOrder.id}/retry`, { method: "POST", token: admin, body: {} });
  const deliveredAgain = await prisma.digitalOrderItem.findUnique({
    where: { id: raceItemId },
    select: { fulfillmentStatus: true, providerRef: true },
  });
  check(
    "an already delivered item cannot be delivered again",
    duplicate.status === 409 && deliveredAgain.fulfillmentStatus === "SUCCEEDED" && callsFor(raceItemId) - callsBefore === 1,
    `retry ${duplicate.status}; ${deliveredAgain.fulfillmentStatus}; supplier calls ${callsFor(raceItemId) - callsBefore}`,
  );

  // ---- F. a live claim is not stolen --------------------------------------
  const liveOrder = await placeOrder(providerPlan.id, `rec-live-${stamp}`);
  const liveItemId = await simulateCrash(liveOrder, { attempts: 1, expired: false });
  await new Promise((resolve) => setTimeout(resolve, 7000));
  const liveItem = await prisma.digitalOrderItem.findUnique({ where: { id: liveItemId }, select: { fulfillmentStatus: true, claimOwner: true } });
  check(
    "a claim that has not expired is left to its owner",
    liveItem.fulfillmentStatus === "PROCESSING" && liveItem.claimOwner === "crashed-worker-instance",
    `${liveItem.fulfillmentStatus} / ${liveItem.claimOwner}`,
  );
} catch (error) {
  fail += 1;
  console.log(`FAIL unexpected error — ${error instanceof Error ? error.stack : error}`);
} finally {
  mock.close();
  await prisma.$disconnect();
}

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
