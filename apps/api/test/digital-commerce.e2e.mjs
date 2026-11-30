/**
 * Digital commerce end-to-end check.
 *
 * Requires: API on http://127.0.0.1:4000 (development demo login enabled) and a
 * migrated local PostgreSQL. Run with `node apps/api/test/digital-commerce.e2e.mjs`.
 *
 * The script creates uniquely named test products, so repeated runs do not
 * collide. It is not part of CI and leaves generated products/orders behind.
 */
const API = "http://127.0.0.1:4000/api/v1";
let pass = 0, fail = 0;
const check = (name, ok, detail = "") => {
  if (ok) { pass += 1; console.log(`PASS ${name}${detail ? ` — ${detail}` : ""}`); }
  else { fail += 1; console.log(`FAIL ${name}${detail ? ` — ${detail}` : ""}`); }
};

async function req(path, { method = "GET", token, body } = {}) {
  const res = await fetch(`${API}${path}`, {
    method,
    headers: { ...(body ? { "content-type": "application/json" } : {}), ...(token ? { authorization: `Bearer ${token}` } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  let payload = null;
  try { payload = await res.json(); } catch { payload = null; }
  return { status: res.status, payload };
}

const login = async (role) => (await req("/auth/demo", { method: "POST", body: { role } })).payload.sessionToken;
const admin = await login("ADMIN");
const customer = await login("CUSTOMER");
const seller = await login("SELLER");

const types = [
  { code: "GIFT_CARD", nameEn: "Gift Cards & Wallet Codes", defaultDeliveryMode: "CODE_POOL", description: "Region-locked digital codes delivered from secure stock.", inputSchema: [{ key: "region", label: "Region", type: "select", required: true, options: ["Global", "Bangladesh", "India", "United States"] }] },
  { code: "GAME_TOPUP", nameEn: "Gaming Top-up", defaultDeliveryMode: "PROVIDER_API", description: "Player-ID based game credits.", inputSchema: [{ key: "player_id", label: "Player ID", type: "number", required: true, placeholder: "e.g. 123456789" }, { key: "server", label: "Server / Region", type: "select", required: true, options: ["Bangladesh", "India", "Global"] }] },
  { code: "AI_SUBSCRIPTION", nameEn: "AI Subscription & Tools", defaultDeliveryMode: "MANUAL", description: "Authorised AI subscription provisioning only.", inputSchema: [{ key: "contact_email", label: "Contact email", type: "email", required: true }, { key: "duration", label: "Duration", type: "select", required: true, options: ["1 month", "3 months", "12 months"] }] },
  { code: "DIGITAL_DOWNLOAD", nameEn: "Digital Downloads & Content", defaultDeliveryMode: "INSTANT_DOWNLOAD", description: "Downloadable guides, templates and e-books.", inputSchema: [{ key: "note", label: "Order note (optional)", type: "textarea", required: false }] },
];
const typeIds = {};
for (const type of types) {
  const created = await req("/admin/digital/types", { method: "POST", token: admin, body: type });
  if (created.status === 201) typeIds[type.code] = created.payload.type.id;
  else {
    const list = await req("/admin/digital/types", { token: admin });
    typeIds[type.code] = list.payload.types.find((row) => row.code === type.code)?.id;
  }
}
check("admin creates configurable product types", Object.values(typeIds).every(Boolean), `${Object.keys(typeIds).length} types`);

const stamp = Date.now().toString(36);
const makeProduct = (body) => req("/admin/digital/products", { method: "POST", token: admin, body });

const gift = await makeProduct({
  typeId: typeIds.GIFT_CARD, nameEn: `ANAN Demo Gift Code ${stamp}`, deliveryMode: "CODE_POOL", status: "APPROVED",
  shortDescription: "A demo wallet code fulfilled from encrypted ANAN stock.", instructions: "Redeem the code in the wallet store for the region you chose.",
  pricePaisa: 50000, costPaisa: 42000, plans: [{ name: "৳500 code", pricePaisa: 50000, costPaisa: 42000, stockLabel: "৳500" }],
});
const giftProduct = gift.payload.product, giftPlan = giftProduct?.plans?.[0];
check("admin creates an approved code-pool product", gift.status === 201 && giftPlan, `status ${gift.status}`);

const codes = await req(`/admin/digital/products/${giftProduct.id}/codes`, { method: "POST", token: admin, body: { codes: [`ANAN-GIFT-${stamp}-1`, `ANAN-GIFT-${stamp}-2`], planId: giftPlan.id } });
check("admin adds encrypted code stock", codes.status === 201 && codes.payload.added === 2, `${codes.payload?.added} added`);
const dupe = await req(`/admin/digital/products/${giftProduct.id}/codes`, { method: "POST", token: admin, body: { codes: [`ANAN-GIFT-${stamp}-1`] } });
check("duplicate codes are rejected", dupe.status === 409 || dupe.status === 400, `status ${dupe.status}`);

const topup = await makeProduct({
  typeId: typeIds.GAME_TOPUP, nameEn: `Free Fire Diamonds Demo ${stamp}`, deliveryMode: "PROVIDER_API", supplierKey: "freefire-demo", status: "APPROVED",
  shortDescription: "Demo top-up routed to the manual review queue until a provider adapter is configured.", instructions: "We verify your Player ID before dispatch.",
  pricePaisa: 9900, plans: [{ name: "100 diamonds", pricePaisa: 9900 }],
});
check("admin creates a provider-routed top-up product", topup.status === 201 && topup.payload.product.status === "APPROVED", `status ${topup.status}`);

const ai = await makeProduct({
  typeId: typeIds.AI_SUBSCRIPTION, nameEn: `ChatGPT Plus Demo ${stamp}`, deliveryMode: "MANUAL", status: "DRAFT",
  shortDescription: "Authorised provisioning channel required before this listing can be published.", pricePaisa: 250000,
  plans: [{ name: "1 month", pricePaisa: 250000, durationDays: 30 }],
});
check("AI subscription stays a draft without an authorised channel", ai.status === 201 && ai.payload.product.status === "DRAFT");

const ebook = await makeProduct({
  typeId: typeIds.DIGITAL_DOWNLOAD, nameEn: `ANAN Seller Playbook ${stamp}`, deliveryMode: "INSTANT_DOWNLOAD", status: "APPROVED",
  downloadUrl: "https://example.com/anan/seller-playbook.pdf", pricePaisa: 15000, plans: [{ name: "PDF download", pricePaisa: 15000 }],
});
check("admin creates an instant-download product", ebook.status === 201, `status ${ebook.status}`);

const list = await req("/digital/products?limit=48");
const listed = list.payload.items.map((item) => item.slug);
check("storefront lists approved digital products only", list.status === 200 && listed.includes(giftProduct.slug) && listed.includes(topup.payload.product.slug) && !listed.includes(ai.payload.product.slug), `${list.payload.total} public products`);
const detail = await req(`/digital/products/${giftProduct.slug}`);
check("public detail exposes the dynamic input schema", detail.status === 200 && detail.payload.product.type.inputSchema[0]?.key === "region");
check("public detail hides cost and download URL", detail.payload.product.costPaisa === undefined && detail.payload.product.downloadUrl === undefined);

const buyer = async (items, key = `e2e-${stamp}-${Math.random().toString(36).slice(2)}`) => req("/digital/orders", { method: "POST", token: customer, body: { items, idempotencyKey: key, paymentMethod: "MANUAL" } });
const giftKey = `e2e-gift-${stamp}`;
const buyGift = await buyer([{ planId: giftPlan.id, input: { region: "Bangladesh" } }], giftKey);
check("customer creates a pending digital order", buyGift.status === 201 && buyGift.payload.order.status === "PENDING_PAYMENT", `status ${buyGift.status}`);
const giftOrder = buyGift.payload.order;
const replay = await req("/digital/orders", { method: "POST", token: customer, body: { items: [{ planId: giftPlan.id, input: { region: "Bangladesh" } }], idempotencyKey: giftKey } });
check("order creation is idempotent", replay.status === 201 && replay.payload.duplicate === true && replay.payload.order.id === giftOrder.id, `duplicate ${replay.payload?.duplicate}`);
check("unpaid orders are not fulfilled", giftOrder.items[0]?.fulfillmentStatus === "QUEUED");

const paidGift = await req(`/admin/digital/orders/${giftOrder.id}/mark-paid`, { method: "POST", token: admin, body: { reference: "TEST-BKASH-1" } });
const deliveredCode = paidGift.payload?.order?.items?.[0]?.deliveries?.[0]?.code;
check("code-pool order delivers automatically after payment", paidGift.payload?.order?.status === "DELIVERED" && typeof deliveredCode === "string" && deliveredCode.includes("••••"), `status ${paidGift.payload?.order?.status}; admin sees ${deliveredCode}`);
const myOrder = await req(`/digital/orders/${giftOrder.id}`, { token: customer });
const buyerCode = myOrder.payload?.order?.items?.[0]?.deliveries?.[0]?.code;
check("verified buyer can read the delivered code and admin only sees a mask", typeof buyerCode === "string" && buyerCode.startsWith("ANAN-GIFT-") && buyerCode !== deliveredCode, buyerCode);

const buySecond = await buyer([{ planId: giftPlan.id, input: { region: "Global" } }]);
await req(`/admin/digital/orders/${buySecond.payload.order.id}/mark-paid`, { method: "POST", token: admin, body: {} });
const third = await buyer([{ planId: giftPlan.id, input: { region: "India" } }]);
const stockOut = await req(`/admin/digital/orders/${third.payload.order.id}/mark-paid`, { method: "POST", token: admin, body: {} });
check("empty code stock routes to review, never to a fake code", stockOut.payload?.order?.status === "REQUIRES_REVIEW" && /No codes/.test(stockOut.payload?.order?.items?.[0]?.lastError ?? ""), `status ${stockOut.payload?.order?.status}`);

const badTopup = await buyer([{ planId: topup.payload.product.plans[0].id, input: { serverId: "Bangladesh" } }]);
check("missing dynamic required field is rejected", badTopup.status === 400 || badTopup.status === 409, `status ${badTopup.status}`);
const goodTopup = await buyer([{ planId: topup.payload.product.plans[0].id, input: { playerId: "123456789", region: "Bangladesh" } }]);
const paidTopup = await req(`/admin/digital/orders/${goodTopup.payload.order.id}/mark-paid`, { method: "POST", token: admin, body: {} });
check("provider route waits for an authorised adapter", paidTopup.payload?.order?.status === "REQUIRES_REVIEW" && /adapter/i.test(paidTopup.payload?.order?.items?.[0]?.lastError ?? ""), paidTopup.payload?.order?.items?.[0]?.lastError);
const manual = await req(`/admin/digital/orders/${goodTopup.payload.order.id}/items/${paidTopup.payload.order.items[0].id}/deliver`, { method: "POST", token: admin, body: { note: "Supplier ref FF-778812 — 100 diamonds sent to Player 123456789." } });
check("admin can record a manual delivery", manual.payload?.order?.status === "DELIVERED", `status ${manual.payload?.order?.status}`);
const customerTopup = await req(`/digital/orders/${goodTopup.payload.order.id}`, { token: customer });
check("customer sees the manual delivery note", /FF-778812/.test(customerTopup.payload?.order?.items?.[0]?.deliveries?.[0]?.note ?? ""));

const buyEbook = await buyer([{ planId: ebook.payload.product.plans[0].id, input: {} }]);
const paidEbook = await req(`/admin/digital/orders/${buyEbook.payload.order.id}/mark-paid`, { method: "POST", token: admin, body: {} });
check("download product releases its link after payment", paidEbook.payload?.order?.status === "DELIVERED" && /seller-playbook/.test(paidEbook.payload?.order?.items?.[0]?.deliveries?.[0]?.note ?? ""));

const refund = await req(`/admin/digital/orders/${third.payload.order.id}/refund`, { method: "POST", token: admin, body: { note: "Out of stock, customer informed." } });
check("admin can refund a reviewed order", refund.payload?.order?.status === "REFUNDED", `status ${refund.payload?.order?.status}`);
const reused = await req(`/admin/digital/products/${giftProduct.id}/codes`, { token: admin });
check("code stock counts stay consistent", reused.payload?.counts?.DELIVERED === 2, JSON.stringify(reused.payload?.counts));

const sellerDenied = await req("/admin/digital/summary", { token: seller });
const customerDenied = await req("/admin/digital/orders", { token: customer });
check("admin digital APIs reject seller and customer sessions", sellerDenied.status === 403 && customerDenied.status === 403, `${sellerDenied.status}/${customerDenied.status}`);
const outsider = await req(`/digital/orders/${giftOrder.id}`, { token: seller });
check("digital orders are private to their buyer", outsider.status === 404, `status ${outsider.status}`);

const summary = await req("/admin/digital/summary", { token: admin });
check("admin summary reports orders, stock and low-stock products", summary.status === 200 && summary.payload.orders.DELIVERED >= 1 && Array.isArray(summary.payload.lowStock), JSON.stringify(summary.payload.orders));

console.log(`\n${pass} passed, ${fail} failed`);
console.log(JSON.stringify({ giftSlug: giftProduct.slug, topupSlug: topup.payload.product.slug, ebookSlug: ebook.payload.product.slug, aiSlug: ai.payload.product.slug }, null, 2));
process.exit(fail ? 1 : 0);
