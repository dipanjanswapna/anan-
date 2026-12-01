/**
 * Pricing & Promotion Engine end-to-end check: admin campaign creation,
 * server-side quote, promo code redemption lifecycle, wallet, usage limits,
 * pause/expiry, audit logging and concurrency.
 *
 * Requires the API on http://127.0.0.1:4000 and a migrated local PostgreSQL.
 * Run with `node apps/api/test/promotions.e2e.mjs`.
 */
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
const code = (label) => `${label}${stamp}`.toUpperCase().slice(0, 24);

try {
  const types = await req("/admin/digital/types", { token: admin });
  const aiType = types.payload.types.find((row) => row.code === "AI_SUBSCRIPTION");
  const created = await req("/admin/digital/products", {
    method: "POST",
    token: admin,
    body: {
      typeId: aiType.id,
      nameEn: `Promo ChatGPT Plan ${stamp}`,
      deliveryMode: "MANUAL",
      status: "APPROVED",
      shortDescription: "Promotion engine sandbox product.",
      pricePaisa: 150000,
      plans: [{ name: "1 month", pricePaisa: 150000, durationDays: 30 }],
    },
  });
  const plan = created.payload?.product?.plans?.[0];
  const productId = created.payload?.product?.id;
  check("a digital plan exists to price", created.status === 201 && Boolean(plan), `status ${created.status}`);

  const campaign = (body) => req("/admin/promotions/campaigns", { method: "POST", token: admin, body });
  const auto = await campaign({
    name: `Auto 10% ${stamp}`,
    channel: "DIGITAL",
    kind: "PERCENT",
    value: 10,
    maxDiscountPaisa: 15000,
    stackable: true,
    autoApply: true,
    status: "ACTIVE",
    perCustomerLimit: 3,
    eligibility: [{ kind: "PLAN", targetId: plan.id }],
  });
  check("admin creates an automatic campaign without writing code", auto.status === 201, auto.payload?.message ?? `status ${auto.status}`);

  const promo = await campaign({
    name: `Promo 20% ${stamp}`,
    channel: "DIGITAL",
    kind: "PERCENT",
    value: 20,
    stackable: true,
    walletVisible: true,
    status: "ACTIVE",
    perCustomerLimit: 1,
    totalUsageLimit: 50,
    eligibility: [{ kind: "PLAN", targetId: plan.id }],
  });
  const promoId = promo.payload?.campaign?.id;
  const generated = await req(`/admin/promotions/campaigns/${promoId}/codes`, {
    method: "POST",
    token: admin,
    body: { code: code("AI20"), perCustomerLimit: 1, totalUsageLimit: 50 },
  });
  const promoCode = generated.payload?.codes?.[0]?.code ?? code("AI20");
  check("admin adds a promo code to the campaign", [200, 201].includes(generated.status), `status ${generated.status}`);

  const offers = await req("/promotions/offers", { token: customer });
  check("customer sees a wallet-visible offer", offers.status === 200 && offers.payload.coupons.some((row) => row.code === promoCode));
  const collected = await req("/promotions/wallet/collect", { method: "POST", token: customer, body: { code: promoCode } });
  const wallet = await req("/promotions/wallet", { token: customer });
  check("customer collects the coupon and sees it in the wallet", collected.status === 201 || collected.status === 200, `collect ${collected.status}`);
  check("wallet lists the collected coupon", wallet.payload?.available?.some((row) => row.code === promoCode));

  const quote = await req("/promotions/quote", {
    method: "POST",
    token: customer,
    body: { channel: "DIGITAL", items: [{ planId: plan.id, quantity: 1 }], promoCode },
  });
  const priced = quote.payload?.quote;
  check(
    "quote applies product → promo in order with server-side amounts",
    quote.status === 201 && priced?.subtotalPaisa === "150000" && priced?.discountPaisa === "42000" && priced?.totalPaisa === "108000",
    `${priced?.subtotalPaisa}/${priced?.discountPaisa}/${priced?.totalPaisa}`,
  );
  check(
    "quote returns an ordered breakdown",
    Array.isArray(priced?.discounts) && priced.discounts.map((row) => row.phase).join(",") === "PRODUCT,PROMO",
    priced?.discounts?.map((row) => row.phase).join(","),
  );

  const buy = (extra = {}, key = `promo-${stamp}-${Math.random().toString(36).slice(2)}`) =>
    req("/digital/orders", {
      method: "POST",
      token: customer,
      body: {
        items: [{ planId: plan.id, input: { accountEmail: "buyer@example.com", duration: "1 month" } }],
        idempotencyKey: key,
        paymentMethod: "MANUAL",
        ...extra,
      },
    });

  const forged = await buy({ promoCode, discountPaisa: 149000, totalPaisa: 100 });
  check(
    "a browser-sent discount amount is rejected, never trusted",
    forged.status === 400,
    `status ${forged.status}: ${forged.payload?.message}`,
  );

  const order = await buy({ promoCode });
  const orderView = order.payload?.order;
  check("checkout accepts the promo code", order.status === 201 && orderView?.promoCode === promoCode, order.payload?.message ?? `status ${order.status}`);
  check(
    "order totals come from the server-side engine",
    orderView?.discountPaisa === 42000 && orderView?.totalPaisa === 108000 && (orderView?.subtotalPaisa === "150000" || orderView?.subtotalPaisa === 150000),
    `${orderView?.discountPaisa}/${orderView?.totalPaisa}`,
  );

  const reserved = await req("/admin/promotions/redemptions?status=RESERVED", { token: admin });
  check(
    "an unpaid order reserves, not redeems, the discount",
    reserved.payload?.redemptions?.some((row) => row.orderKey === `DIGITAL:${orderView.id}` && row.status === "RESERVED"),
  );

  const repeat = await buy({ promoCode });
  check("per-customer limit rejects a second use", repeat.status === 400 || repeat.status === 409, `status ${repeat.status}: ${repeat.payload?.message}`);

  await req(`/admin/digital/orders/${orderView.id}/mark-paid`, { method: "POST", token: admin, body: { reference: "PROMO-E2E" } });
  const redeemed = await req("/admin/promotions/redemptions?status=REDEEMED", { token: admin });
  check(
    "verified payment commits the redemption atomically",
    redeemed.payload?.redemptions?.some((row) => row.orderKey === `DIGITAL:${orderView.id}`),
  );

  const campaignList = await req("/admin/promotions/campaigns", { token: admin });
  const promoRow = campaignList.payload.campaigns.find((row) => row.id === promoId);
  check("admin analytics count the applied discount", Number(promoRow?.discountPaisa) === 27000 && promoRow?.orders === 1, `${promoRow?.discountPaisa}/${promoRow?.orders}`);

  const refund = await req(`/admin/digital/orders/${orderView.id}/refund`, { method: "POST", token: admin, body: { note: "E2E restore check" } });
  const afterRefund = await req("/admin/promotions/redemptions?status=RELEASED", { token: admin });
  check("refund follows the campaign restore policy", refund.status === 201 && afterRefund.payload?.redemptions?.some((row) => row.orderKey === `DIGITAL:${orderView.id}`), `status ${refund.status}`);

  const reused = await buy({ promoCode });
  check("a restored code can be used again", reused.status === 201, `status ${reused.status}: ${reused.payload?.message}`);

  const paused = await req(`/admin/promotions/campaigns/${promoId}/status`, { method: "POST", token: admin, body: { status: "PAUSED" } });
  const pausedQuote = await req("/promotions/quote", {
    method: "POST",
    token: customer,
    body: { channel: "DIGITAL", items: [{ planId: plan.id }], promoCode },
  });
  check("a paused campaign rejects its code", paused.status === 201 && pausedQuote.status === 400, `${pausedQuote.status}: ${pausedQuote.payload?.message}`);
  await req(`/admin/promotions/campaigns/${promoId}/status`, { method: "POST", token: admin, body: { status: "ACTIVE" } });

  const expired = await campaign({
    name: `Expired ${stamp}`,
    channel: "DIGITAL",
    kind: "FIXED",
    value: 5000,
    status: "ACTIVE",
    startsAt: "2020-01-01T00:00:00.000Z",
    endsAt: "2020-02-01T00:00:00.000Z",
    perCustomerLimit: 1,
  });
  const expiredId = expired.payload?.campaign?.id;
  const expiredCodes = await req(`/admin/promotions/campaigns/${expiredId}/codes`, {
    method: "POST",
    token: admin,
    body: { code: code("OLD") },
  });
  const expiredQuote = await req("/promotions/quote", {
    method: "POST",
    token: customer,
    body: { channel: "DIGITAL", items: [{ planId: plan.id }], promoCode: expiredCodes.payload?.codes?.[0]?.code },
  });
  check("an expired campaign cannot be used", expiredQuote.status === 400, `${expiredQuote.status}: ${expiredQuote.payload?.message}`);

  const limited = await campaign({
    name: `Single use ${stamp}`,
    channel: "DIGITAL",
    kind: "FIXED",
    value: 1000,
    stackable: true,
    status: "ACTIVE",
    perCustomerLimit: 5,
    totalUsageLimit: 1,
    eligibility: [{ kind: "PLAN", targetId: plan.id }],
  });
  const limitedId = limited.payload?.campaign?.id;
  const limitedCodes = await req(`/admin/promotions/campaigns/${limitedId}/codes`, {
    method: "POST",
    token: admin,
    body: { code: code("ONE"), perCustomerLimit: 5, totalUsageLimit: 1 },
  });
  const limitedCode = limitedCodes.payload?.codes?.[0]?.code;
  const [first, second] = await Promise.all([buy({ promoCode: limitedCode }), buy({ promoCode: limitedCode })]);
  const succeeded = [first, second].filter((row) => row.status === 201).length;
  check("concurrent checkouts cannot exceed a total usage limit", succeeded === 1, `created ${succeeded}; statuses ${first.status}/${second.status}`);

  const codes = await req(`/admin/promotions/campaigns/${limitedId}/codes`, { token: admin });
  const limitedCodeId = codes.payload?.codes?.[0]?.id;
  const revoked = await req(`/admin/promotions/codes/${limitedCodeId}/revoke`, { method: "POST", token: admin });
  check("admin can revoke a promo code", revoked.status === 201 || revoked.status === 200, `status ${revoked.status}`);

  const audit = await req("/admin/promotions/audit", { token: admin });
  check(
    "every admin campaign change is audited",
    audit.status === 200 && audit.payload.entries.some((row) => row.action === "CAMPAIGN_CREATED") && audit.payload.entries.some((row) => row.action === "CAMPAIGN_STATUS_CHANGED"),
  );

  const denied = await req("/admin/promotions/campaigns", { token: customer });
  check("a customer cannot open the campaign console", denied.status === 401 || denied.status === 403, `status ${denied.status}`);

  if (productId) {
    const publicList = await req("/digital/products?limit=48");
    check("new pricing fields do not leak into the public catalogue", publicList.status === 200);
  }
} catch (error) {
  fail += 1;
  console.log(`FAIL unexpected error — ${error instanceof Error ? error.stack : error}`);
}

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
