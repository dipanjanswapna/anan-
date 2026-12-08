/**
 * Variant-aware commerce end-to-end check.
 *
 * Covers: cart identity per colour/size, API validation of variants, checkout
 * snapshotting, exact-variant stock deduction, concurrent purchase of the last
 * unit, restoration on cancellation / seller rejection / acceptance expiry, and
 * the legacy non-variant paths.
 *
 * The products, customers and addresses are fixtures written through Prisma, so
 * the script needs DATABASE_URL for the same database the API uses. Everything
 * that is being verified (cart, checkout, cancellation, rejection) goes through
 * the HTTP API exactly as the web client does.
 *
 * Requires: API on http://127.0.0.1:4000 started with
 *   ORDER_EXPIRY_POLL_INTERVAL_MS=3000
 * Run with `node apps/api/test/variant-inventory.e2e.mjs`.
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
let barcodeSeq = 0;
const barcode = () => `89${String(Date.now()).slice(-8)}${String((barcodeSeq += 1)).padStart(3, "0")}`;
const key = (label) => `${label}-${stamp}-${Math.random().toString(36).slice(2, 8)}`.slice(0, 40);

const category = await prisma.category.findFirst({ where: { isActive: true, parentId: { not: null } }, select: { id: true } });
const sellerUser = await prisma.user.findUnique({ where: { phone: "01700000002" }, select: { id: true, sellerProfile: { select: { id: true } } } });
const sellerProfile =
  sellerUser?.sellerProfile ??
  (await prisma.sellerProfile.create({
    data: { userId: sellerUser.id, storeName: "ANAN Demo Store", storeSlug: `demo-store-${stamp}`, status: "APPROVED" },
    select: { id: true },
  }));

async function makeProduct(label, { variants = [], stock = 0 } = {}) {
  return prisma.product.create({
    data: {
      sellerId: sellerProfile.id,
      categoryId: category.id,
      productCode: `VT${stamp}${label}`.toUpperCase().slice(0, 20),
      nameEn: `Variant fixture ${label} ${stamp}`,
      slug: `variant-fixture-${label}-${stamp}`,
      pricePaisa: 50000,
      stockOnHand: stock,
      status: "APPROVED",
      variants: {
        create: variants.map((variant, index) => ({
          colorName: variant.colorName ?? "Maroon",
          colorHex: "#800000",
          size: variant.size,
          sku: `SKU-${stamp}-${label}-${variant.size}-${index}`.toUpperCase(),
          barcode: barcode(),
          stockOnHand: variant.stock,
          sortOrder: index,
        })),
      },
    },
    include: { variants: true },
  });
}

async function makeCustomer(label) {
  const phone = `019${String(Date.now()).slice(-6)}${label === "second" ? "22" : "11"}`;
  const user = await prisma.user.create({
    data: { phone, name: `Variant ${label} shopper`, role: "CUSTOMER", isActive: true, phoneVerifiedAt: new Date() },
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
      recipientName: `Variant ${label}`,
      phone,
      division: "Dhaka",
      district: "Dhaka",
      upazila: "Banani",
      area: "Banani",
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
const checkout = (token, addressId, label) =>
  req("/customers/me/checkout", { method: "POST", token, body: { idempotencyKey: key(label), addressId } });
const stockOf = async (variantId) =>
  (await prisma.productVariant.findUnique({ where: { id: variantId }, select: { stockOnHand: true } }))?.stockOnHand ?? null;

async function waitFor(probe, predicate, { polls = 20, interval = 1000 } = {}) {
  let last = null;
  for (let poll = 0; poll < polls; poll += 1) {
    last = await probe();
    if (predicate(last)) return last;
    await new Promise((resolve) => setTimeout(resolve, interval));
  }
  return last;
}

try {
  check("a leaf category and approved seller fixture exist", Boolean(category?.id && sellerProfile?.id));

  const sellerLogin = await req("/auth/demo", { method: "POST", body: { role: "SELLER" } });
  const sellerToken = sellerLogin.payload?.sessionToken;

  const first = await makeCustomer("first");
  const second = await makeCustomer("second");

  // --- validation -------------------------------------------------------
  const twoSizes = await makeProduct("multi", {
    variants: [
      { size: "M", stock: 2 },
      { size: "L", stock: 1 },
    ],
    stock: 3,
  });
  const [variantM, variantL] = twoSizes.variants;
  const plain = await makeProduct("plain", { stock: 3 });
  const single = await makeProduct("single", { variants: [{ size: "Free Size", stock: 1 }], stock: 1 });
  const singleVariant = single.variants[0];

  const missingVariant = await addToCart(first.token, twoSizes.id, 1);
  check(
    "a product with variants is not added without a colour and size",
    missingVariant.status === 400 && /colour and size/i.test(missingVariant.payload?.message ?? ""),
    `${missingVariant.status}: ${missingVariant.payload?.message}`,
  );

  const foreignVariant = await addToCart(first.token, twoSizes.id, 1, singleVariant.id);
  check(
    "a variant that belongs to another product is rejected",
    foreignVariant.status === 400 && /not available for this product/i.test(foreignVariant.payload?.message ?? ""),
    `${foreignVariant.status}: ${foreignVariant.payload?.message}`,
  );

  const variantOnPlain = await addToCart(first.token, plain.id, 1, variantM.id);
  check(
    "a variant cannot be attached to a product that has none",
    variantOnPlain.status === 400 && /does not have colour or size/i.test(variantOnPlain.payload?.message ?? ""),
    `${variantOnPlain.status}: ${variantOnPlain.payload?.message}`,
  );

  const overStock = await addToCart(first.token, twoSizes.id, 5, variantM.id);
  check(
    "quantity above the variant's stock is rejected with the variant message",
    overStock.status === 400 && /Only 2 left in Maroon, size M/i.test(overStock.payload?.message ?? ""),
    `${overStock.status}: ${overStock.payload?.message}`,
  );

  // --- cart identity ----------------------------------------------------
  const addedM = await addToCart(first.token, twoSizes.id, 2, variantM.id);
  const addedL = await addToCart(first.token, twoSizes.id, 1, variantL.id);
  const cart = await req("/customers/me/cart", { token: first.token });
  const cartLines = cart.payload?.items ?? [];
  const lineM = cartLines.find((line) => line.variant?.id === variantM.id);
  const lineL = cartLines.find((line) => line.variant?.id === variantL.id);
  check(
    "two colours/sizes of one product are two cart lines",
    addedM.status === 201 && addedL.status === 201 && cartLines.length === 2 && Boolean(lineM && lineL),
    `statuses ${addedM.status}/${addedL.status}; lines ${cartLines.length}`,
  );
  check(
    "the cart line identifies the exact variant",
    lineM?.variant?.colorName === "Maroon" && lineM?.variant?.size === "M" && lineM?.maxQuantity === 2 && lineM?.quantity === 2,
    JSON.stringify(lineM?.variant ?? null),
  );
  check("the cart subtotal counts both variant lines", cart.payload?.subtotalPaisa === "150000", `${cart.payload?.subtotalPaisa}`);

  // --- checkout ---------------------------------------------------------
  const orderOne = await checkout(first.token, first.addressId, "order-one");
  const orderOneItems = orderOne.payload?.order?.sellerOrders?.[0]?.items ?? [];
  const boughtM = orderOneItems.find((item) => item.variantSize === "M");
  check(
    "checkout stores the purchased variant snapshot",
    orderOne.status === 201 &&
      boughtM?.variantId === variantM.id &&
      boughtM?.variantColorName === "Maroon" &&
      boughtM?.variantSize === "M" &&
      Boolean(boughtM?.variantSku),
    `${orderOne.status}; ${JSON.stringify(boughtM ?? null)}`,
  );
  const stockAfterM = { m: await stockOf(variantM.id), l: await stockOf(variantL.id) };
  const plainProductAfter = await prisma.product.findUnique({ where: { id: twoSizes.id }, select: { stockOnHand: true } });
  check(
    "checkout deducts only the purchased variants and the aggregate",
    stockAfterM.m === 0 && stockAfterM.l === 0 && plainProductAfter.stockOnHand === 0,
    `M ${stockAfterM.m} / L ${stockAfterM.l} / product ${plainProductAfter.stockOnHand}`,
  );

  // --- concurrency: last unit -------------------------------------------
  const racedAddOne = await addToCart(first.token, single.id, 1, singleVariant.id);
  const racedAddTwo = await addToCart(second.token, single.id, 1, singleVariant.id);
  const [raceOne, raceTwo] = await Promise.all([
    checkout(first.token, first.addressId, "race-one"),
    checkout(second.token, second.addressId, "race-two"),
  ]);
  const raceStatuses = [raceOne.status, raceTwo.status].sort();
  check(
    "only one of two concurrent buyers gets the last variant unit",
    racedAddOne.status === 201 && racedAddTwo.status === 201 && raceStatuses[0] === 201 && raceStatuses.filter((status) => status === 400).length === 1,
    `checkout ${raceOne.status}/${raceTwo.status}: ${raceOne.payload?.message ?? ""}${raceTwo.payload?.message ?? ""}`,
  );
  check("the raced variant never oversells below zero", (await stockOf(singleVariant.id)) === 0, `${await stockOf(singleVariant.id)}`);

  // --- restoration ------------------------------------------------------
  const cancelled = await req(`/customers/me/orders/${orderOne.payload.order.id}/cancel`, { method: "POST", token: first.token });
  const stockAfterCancel = { m: await stockOf(variantM.id), l: await stockOf(variantL.id) };
  const productAfterCancel = await prisma.product.findUnique({ where: { id: twoSizes.id }, select: { stockOnHand: true } });
  check(
    "customer cancellation restores the exact variants",
    cancelled.status === 201 && stockAfterCancel.m === 2 && stockAfterCancel.l === 1 && productAfterCancel.stockOnHand === 3,
    `M ${stockAfterCancel.m} / L ${stockAfterCancel.l} / product ${productAfterCancel.stockOnHand}`,
  );

  // Seller rejection of a variant order.
  const rejectOrder = await (async () => {
    // The failed race left the losing shopper's cart untouched; clear it so the
    // rejection scenario is about one line only.
    await prisma.cartItem.deleteMany({ where: { userId: second.userId } });
    await addToCart(second.token, twoSizes.id, 1, variantM.id);
    return checkout(second.token, second.addressId, "seller-reject");
  })();
  const afterRejectPurchase = await stockOf(variantM.id);
  const sellerOrderId = rejectOrder.payload?.order?.sellerOrders?.[0]?.id;
  const rejected = await req(`/sellers/me/orders/${sellerOrderId}/reject`, { method: "POST", token: sellerToken, body: {} });
  check(
    "seller rejection restores the rejected variant",
    rejected.status === 201 && afterRejectPurchase === 1 && (await stockOf(variantM.id)) === 2,
    `status ${rejected.status}; after purchase ${afterRejectPurchase}; after reject ${await stockOf(variantM.id)}`,
  );

  // Acceptance expiry restores the variant through the auto-expiry worker.
  await addToCart(second.token, twoSizes.id, 1, variantL.id);
  const expiring = await checkout(second.token, second.addressId, "expiry");
  const expiringSellerOrder = expiring.payload?.order?.sellerOrders?.[0]?.id;
  await prisma.sellerOrder.update({
    where: { id: expiringSellerOrder },
    data: { acceptanceDeadlineAt: new Date(Date.now() - 60_000) },
  });
  const restoredByExpiry = await waitFor(() => stockOf(variantL.id), (value) => value === 1);
  const expiredStatus = await prisma.sellerOrder.findUnique({ where: { id: expiringSellerOrder }, select: { status: true } });
  check(
    "the 24h acceptance expiry restores the variant automatically",
    restoredByExpiry === 1 && expiredStatus.status === "CANCELLED",
    `stock ${restoredByExpiry}; seller order ${expiredStatus.status}`,
  );

  // --- legacy and non-variant -------------------------------------------
  await prisma.cartItem.create({
    data: { userId: second.userId, productId: twoSizes.id, variantId: null, quantity: 1 },
  });
  const legacyCheckout = await checkout(second.token, second.addressId, "legacy");
  check(
    "a cart line without a variant on a variant product is sent back for a choice",
    legacyCheckout.status === 400 && /Choose a colour and size/i.test(legacyCheckout.payload?.message ?? ""),
    `${legacyCheckout.status}: ${legacyCheckout.payload?.message}`,
  );
  await prisma.cartItem.deleteMany({ where: { userId: second.userId } });
  await addToCart(second.token, plain.id, 2);
  const plainOrder = await checkout(second.token, second.addressId, "plain");
  const plainItem = plainOrder.payload?.order?.sellerOrders?.[0]?.items?.[0];
  const plainStock = await prisma.product.findUnique({ where: { id: plain.id }, select: { stockOnHand: true } });
  check(
    "a product without variants still checks out as a legacy line",
    plainOrder.status === 201 && plainItem?.variantId === null && plainStock.stockOnHand === 1,
    `status ${plainOrder.status}; stock ${plainStock.stockOnHand}`,
  );
  // A plain product's line must never gain a variant snapshot. (A row whose
  // variant was later deleted keeps its snapshot via onDelete: SetNull — that
  // is the documented purchase record, not an invented variant.) The check is
  // scoped to the line this run created so reseeded history cannot mask it.
  const inventedSnapshots = plainItem
    ? await prisma.orderItem.count({
        where: {
          id: plainItem.id,
          OR: [{ variantSku: { not: null } }, { variantSize: { not: null } }, { variantColorName: { not: null } }],
        },
      })
    : 0;
  const variantlessLines = await prisma.orderItem.count({ where: { variantId: null } });

  check(
    "historical order lines keep a null variant instead of an invented one",
    inventedSnapshots === 0,
    `${variantlessLines} variant-less line(s); ${inventedSnapshots} with an invented snapshot`,
  );
} catch (error) {
  fail += 1;
  console.log(`FAIL unexpected error — ${error instanceof Error ? error.stack : error}`);
} finally {
  // Fixtures are approved so the checkout can price them; hide them again so
  // the public catalogue is not polluted by rows without artwork.
  await prisma.product.updateMany({ where: { nameEn: { startsWith: "Variant fixture" } }, data: { status: "DRAFT" } });
  await prisma.$disconnect();
}

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
