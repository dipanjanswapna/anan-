/**
 * Cart and checkout pricing end-to-end check.
 *
 * Covers: variant price overrides through cart → quote → order, per-seller
 * delivery by destination division, the free-delivery threshold, the DEFAULT
 * rate for an unknown division, server-authoritative quote/order agreement,
 * and address ownership on the quote endpoint.
 *
 * Fixtures are written through Prisma; every behaviour under test goes through
 * the HTTP API. Requires DATABASE_URL and the API on http://127.0.0.1:4000.
 * Run with `node apps/api/test/cart-checkout.e2e.mjs`.
 */
import { PrismaClient } from "@prisma/client";
import { createHash, randomBytes } from "node:crypto";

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

const stamp = Date.now().toString(36);
const key = (label) => `${label}-${stamp}-${Math.random().toString(36).slice(2, 8)}`.slice(0, 40);

const category = await prisma.category.findFirst({ where: { isActive: true, parentId: { not: null } }, select: { id: true } });
const sellerUser = await prisma.user.findUnique({ where: { phone: "01700000002" }, select: { id: true, sellerProfile: { select: { id: true } } } });
const sellerProfile =
  sellerUser?.sellerProfile ??
  (await prisma.sellerProfile.create({
    data: { userId: sellerUser.id, storeName: "ANAN Demo Store", storeSlug: `checkout-store-${stamp}`, status: "APPROVED" },
    select: { id: true },
  }));

async function makeProduct(label, { pricePaisa, stock = 5, variantPrice = null, withVariant = true }) {
  return prisma.product.create({
    data: {
      sellerId: sellerProfile.id,
      categoryId: category.id,
      productCode: `CH${stamp}${label}`.toUpperCase().slice(0, 20),
      nameEn: `Checkout fixture ${label} ${stamp}`,
      slug: `checkout-fixture-${label}-${stamp}`,
      pricePaisa,
      stockOnHand: stock,
      status: "APPROVED",
      ...(withVariant
        ? {
            variants: {
              create: [
                {
                  colorName: "Maroon",
                  colorHex: "#800000",
                  size: "M",
                  sku: `SKU-${stamp}-${label}`.toUpperCase(),
                  barcode: `88${String(Date.now()).slice(-9)}${label}`.slice(0, 14),
                  stockOnHand: stock,
                  pricePaisa: variantPrice,
                },
              ],
            },
          }
        : {}),
    },
    include: { variants: true },
  });
}

let customerSeq = 0;
async function makeCustomer(label, { division, district }) {
  customerSeq += 1;
  const phone = `018${String(Date.now()).slice(-5)}${String(customerSeq).padStart(3, "0")}`;
  const user = await prisma.user.create({
    data: { phone, name: `Checkout ${label} shopper`, role: "CUSTOMER", isActive: true, phoneVerifiedAt: new Date() },
    select: { id: true },
  });
  const token = randomBytes(32).toString("base64url");
  await prisma.customerSession.create({
    data: {
      userId: user.id,
      tokenHash: createHash("sha256").update(token).digest("hex"),
      expiresAt: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000),
    },
  });
  const address = await prisma.customerAddress.create({
    data: {
      userId: user.id,
      label: "Home",
      recipientName: `Checkout ${label}`,
      phone,
      division,
      district,
      upazila: "Sadar",
      area: "Sadar",
      addressLine: "12 Road 7",
      postalCode: "1213",
      isDefault: true,
    },
    select: { id: true },
  });
  return { token, userId: user.id, addressId: address.id };
}

const addToCart = (token, productId, quantity, variantId) =>
  req(`/customers/me/cart/items/${productId}`, {
    method: "POST",
    token,
    body: { quantity, ...(variantId ? { variantId } : {}) },
  });
const quote = (token, addressId, promoCode) =>
  req("/customers/me/checkout/quote", { method: "POST", token, body: { addressId, ...(promoCode ? { promoCode } : {}) } });
const checkout = (token, addressId, idempotencyKey, promoCode) =>
  req("/customers/me/checkout", {
    method: "POST",
    token,
    body: { idempotencyKey, addressId, ...(promoCode ? { promoCode } : {}) },
  });

try {
  check("a leaf category and approved seller fixture exist", Boolean(category?.id && sellerProfile?.id));

  const dhakaShopper = await makeCustomer("first", { division: "Dhaka", district: "Dhaka" });
  const unknownShopper = await makeCustomer("second", { division: "Cox's Bazar", district: "Cox's Bazar" });
  const foreignShopper = await makeCustomer("third", { division: "Sylhet", district: "Sylhet" });

  // --- variant price override -------------------------------------------
  const variantPriced = await makeProduct("variant-price", { pricePaisa: 50000n, variantPrice: 55000n });
  const plain = await makeProduct("plain", { pricePaisa: 30000n, withVariant: false });
  const variantId = variantPriced.variants[0].id;
  const added = await addToCart(dhakaShopper.token, variantPriced.id, 2, variantId);
  check("the variant-priced product can be added", added.status === 201, `${added.status}`);

  const cart = await req("/customers/me/cart", { token: dhakaShopper.token });
  const line = cart.payload?.items?.[0];
  check(
    "the cart charges the variant price, not the product price",
    line?.unitPricePaisa === "55000" && line?.product?.pricePaisa === "55000" && cart.payload?.subtotalPaisa === "110000",
    `line ${line?.unitPricePaisa}; subtotal ${cart.payload?.subtotalPaisa}`,
  );

  // --- quote: Dhaka delivery --------------------------------------------
  const firstQuote = await quote(dhakaShopper.token, dhakaShopper.addressId);
  const quoteBody = firstQuote.payload ?? {};
  // Read the configured Dhaka fee instead of assuming it: Admin may have
  // changed the zone rate, and this test must verify wiring, not the amount.
  const dhakaRate = await prisma.deliveryRate.findFirst({ where: { division: "DHAKA" }, select: { feePaisa: true, freeAboveSubtotalPaisa: true } });
  const dhakaFee = String(dhakaRate?.feePaisa ?? 7000n);
  check(
    "the quote prices the Dhaka zone and returns a delivery window",
    firstQuote.status === 201 &&
      quoteBody.quote?.subtotalPaisa === "110000" &&
      quoteBody.delivery?.totalPaisa === dhakaFee &&
      quoteBody.delivery?.minDays === 1 &&
      quoteBody.delivery?.maxDays === 3,
    `${firstQuote.status}; delivery ${JSON.stringify(quoteBody.delivery ?? null)}`,
  );
  check(
    "the quoted total equals subtotal minus discount plus delivery",
    BigInt(quoteBody.quote?.totalPaisa ?? "-1") ===
      BigInt(quoteBody.quote?.subtotalPaisa ?? "0") - BigInt(quoteBody.quote?.discountPaisa ?? "0") + BigInt(quoteBody.delivery?.totalPaisa ?? "0"),
    `total ${quoteBody.quote?.totalPaisa}; discount ${quoteBody.quote?.discountPaisa}`,
  );
  check(
    "the quote names the seller shipment it charges for",
    quoteBody.delivery?.sellers?.length === 1 && quoteBody.delivery.sellers[0].deliveryFeePaisa === dhakaFee,
    JSON.stringify(quoteBody.delivery?.sellers ?? null),
  );

  // --- quote: unknown division uses DEFAULT, never Dhaka ----------------
  await addToCart(unknownShopper.token, plain.id, 1);
  const unknownQuote = await quote(unknownShopper.token, unknownShopper.addressId);
  check(
    "an unrecognised division is charged the DEFAULT rate",
    unknownQuote.status === 201 && unknownQuote.payload?.delivery?.totalPaisa === "15000",
    `${unknownQuote.status}; delivery ${unknownQuote.payload?.delivery?.totalPaisa}`,
  );

  // --- quote: address ownership -----------------------------------------
  const foreignQuote = await quote(foreignShopper.token, dhakaShopper.addressId);
  check(
    "another customer's address cannot be priced",
    foreignQuote.status === 404,
    `${foreignQuote.status}: ${foreignQuote.payload?.message}`,
  );
  const emptyQuote = await quote(foreignShopper.token, foreignShopper.addressId);
  check(
    "an empty cart has no quote",
    emptyQuote.status === 400 && /cart is empty/i.test(emptyQuote.payload?.message ?? ""),
    `${emptyQuote.status}: ${emptyQuote.payload?.message}`,
  );

  // --- checkout stores the quoted money --------------------------------
  const orderKey = key("quote-order");
  const placed = await checkout(dhakaShopper.token, dhakaShopper.addressId, orderKey);
  const order = placed.payload?.order;
  check(
    "checkout stores the quote's delivery fee and total",
    placed.status === 201 &&
      order?.deliveryFeePaisa === quoteBody.delivery?.totalPaisa &&
      order?.totalPaisa === quoteBody.quote?.totalPaisa &&
      order?.subtotalPaisa === quoteBody.quote?.subtotalPaisa,
    `${placed.status}; delivery ${order?.deliveryFeePaisa}; total ${order?.totalPaisa}`,
  );
  check(
    "the seller order carries its own delivery fee",
    order?.sellerOrders?.[0]?.deliveryFeePaisa === dhakaFee,
    `${order?.sellerOrders?.[0]?.deliveryFeePaisa}`,
  );
  check(
    "the order line snapshots the variant price",
    order?.sellerOrders?.[0]?.items?.[0]?.unitPricePaisa === "55000",
    `${order?.sellerOrders?.[0]?.items?.[0]?.unitPricePaisa}`,
  );

  const replay = await checkout(dhakaShopper.token, dhakaShopper.addressId, orderKey);
  check("replaying the same idempotency key returns the same order", replay.payload?.replayed === true && replay.payload?.order?.id === order?.id);

  // --- free delivery threshold, per seller ------------------------------
  // The big-ticket price must reach the configured threshold, whatever an
  // Admin has set it to; read it from the rate row.
  const thresholdPaisa = dhakaRate?.freeAboveSubtotalPaisa ?? 250000n;
  const bigTicket = await makeProduct("big-ticket", { pricePaisa: thresholdPaisa, variantPrice: thresholdPaisa });
  const freeShopper = await makeCustomer("first", { division: "Dhaka", district: "Dhaka" });
  await addToCart(freeShopper.token, bigTicket.id, 1, bigTicket.variants[0].id);
  const freeQuote = await quote(freeShopper.token, freeShopper.addressId);
  check(
    "delivery is free at the configured threshold",
    freeQuote.status === 201 &&
      freeQuote.payload?.delivery?.totalPaisa === "0" &&
      freeQuote.payload?.delivery?.sellers?.[0]?.freeShippingApplied === true,
    `${freeQuote.status}; ${JSON.stringify(freeQuote.payload?.delivery?.sellers?.[0] ?? null)}`,
  );

  // A second seller in the same cart adds a second delivery charge.
  const otherSellerUser = await prisma.user.create({
    data: { phone: `017${String(Date.now()).slice(-8)}`, name: "Second checkout seller", role: "SELLER", isActive: true, phoneVerifiedAt: new Date() },
    select: { id: true },
  });
  const otherSeller = await prisma.sellerProfile.create({
    data: { userId: otherSellerUser.id, storeName: `Second store ${stamp}`, storeSlug: `second-store-${stamp}`, status: "APPROVED" },
    select: { id: true },
  });
  const otherProduct = await prisma.product.create({
    data: {
      sellerId: otherSeller.id,
      categoryId: category.id,
      productCode: `CH2${stamp}`.toUpperCase().slice(0, 20),
      nameEn: `Second seller fixture ${stamp}`,
      slug: `second-seller-fixture-${stamp}`,
      pricePaisa: 20000n,
      stockOnHand: 2,
      status: "APPROVED",
      variants: {
        create: [{ colorName: "Navy", colorHex: "#001f3f", size: "M", sku: `SKU2-${stamp}`.toUpperCase(), barcode: `77${String(Date.now()).slice(-9)}`.slice(0, 14), stockOnHand: 2 }],
      },
    },
    include: { variants: true },
  });
  const multi = await makeCustomer("second", { division: "Chattogram", district: "Chattogram" });
  await addToCart(multi.token, plain.id, 1);
  await addToCart(multi.token, otherProduct.id, 1, otherProduct.variants[0].id);
  const multiQuote = await quote(multi.token, multi.addressId);
  check(
    "a two-seller cart is charged delivery per seller",
    multiQuote.status === 201 &&
      multiQuote.payload?.delivery?.sellers?.length === 2 &&
      BigInt(multiQuote.payload?.delivery?.totalPaisa ?? "0") === 20000n,
    `${multiQuote.status}; ${JSON.stringify(multiQuote.payload?.delivery ?? null)}`,
  );

  const orderDetail = await req(`/customers/me/orders/${order?.id}`, { token: freeShopper.token });
  check("another customer cannot read the order", orderDetail.status === 404, `${orderDetail.status}`);
} catch (error) {
  fail += 1;
  console.log(`FAIL unexpected error — ${error instanceof Error ? error.stack : error}`);
} finally {
  // Fixtures are approved so the checkout can price them; hide them again so
  // the public catalogue and its Playwright checks are not polluted by rows
  // that have no artwork. Orders keep their product snapshots.
  await prisma.product.updateMany({
    where: { OR: [{ nameEn: { startsWith: "Checkout fixture" } }, { nameEn: { startsWith: "Second seller fixture" } }] },
    data: { status: "DRAFT" },
  });
  await prisma.sellerProfile.updateMany({ where: { storeName: { startsWith: "Second store " } }, data: { status: "PENDING" } });
  await prisma.$disconnect();
}

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
