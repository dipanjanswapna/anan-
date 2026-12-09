/**
 * Personal-number mobile money (bKash / Nagad / Rocket / uPay) end-to-end check.
 *
 * Covers: the Admin switch (on/off, number required), checkout gating, the buyer
 * claim, the Android forwarder webhook (secret, idempotency, amount and sender
 * rules), Admin approval, and the order moving to PAID exactly once.
 *
 * Fixtures are written through Prisma; every behaviour under test goes through
 * the HTTP API. Requires DATABASE_URL, MFS_WEBHOOK_SECRET and the API on
 * http://127.0.0.1:4000.
 */
import { PrismaClient } from "@prisma/client";
import { createHash, randomBytes } from "node:crypto";

const API = "http://127.0.0.1:4000/api/v1";
const SECRET = process.env.MFS_WEBHOOK_SECRET ?? "local-dev-mfs-webhook-secret-0123456789";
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

async function req(path, { method = "GET", token, body, auth } = {}) {
  const res = await fetch(`${API}${path}`, {
    method,
    headers: {
      ...(body ? { "content-type": "application/json" } : {}),
      ...(token ? { authorization: `Bearer ${token}` } : {}),
      ...(auth ? { authorization: auth } : {}),
    },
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

async function sessionFor(userId) {
  const token = randomBytes(32).toString("base64url");
  await prisma.customerSession.create({
    data: {
      userId,
      tokenHash: createHash("sha256").update(token).digest("hex"),
      expiresAt: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000),
    },
  });
  return token;
}

const admin = await prisma.user.findFirst({ where: { role: "ADMIN", isActive: true }, select: { id: true } });
const adminToken = admin ? await sessionFor(admin.id) : null;

const category = await prisma.category.findFirst({ where: { isActive: true }, select: { id: true } });
const sellerUser = await prisma.user.findFirst({ where: { role: "SELLER" }, select: { id: true, sellerProfile: { select: { id: true } } } });
const sellerProfile =
  sellerUser?.sellerProfile ??
  (await prisma.sellerProfile.create({
    data: { userId: sellerUser.id, storeName: "ANAN MFS Store", storeSlug: `mfs-store-${stamp}`, status: "APPROVED" },
    select: { id: true },
  }));

async function makeProduct(label, pricePaisa) {
  return prisma.product.create({
    data: {
      sellerId: sellerProfile.id,
      categoryId: category.id,
      productCode: `MF${stamp}${label}`.toUpperCase().slice(0, 20),
      nameEn: `MFS fixture ${label} ${stamp}`,
      slug: `mfs-fixture-${label}-${stamp}`,
      pricePaisa,
      stockOnHand: 20,
      status: "APPROVED",
    },
  });
}

let customerSeq = 0;
async function makeCustomer(label) {
  customerSeq += 1;
  const phone = `019${String(Date.now()).slice(-5)}${String(customerSeq).padStart(3, "0")}`;
  const user = await prisma.user.create({
    data: { phone, name: `MFS ${label} shopper`, role: "CUSTOMER", isActive: true, phoneVerifiedAt: new Date() },
    select: { id: true },
  });
  const token = await sessionFor(user.id);
  const address = await prisma.customerAddress.create({
    data: {
      userId: user.id, label: "Home", recipientName: `MFS ${label}`, phone,
      division: "Dhaka", district: "Dhaka", upazila: "Savar", area: "Savar",
      addressLine: "12 Road 7", postalCode: "1340", isDefault: true,
    },
    select: { id: true },
  });
  return { token, userId: user.id, addressId: address.id, phone };
}

const setting = (enabled, accountNumber) =>
  req("/admin/mfs/settings/BKASH", { method: "PATCH", token: adminToken, body: { enabled, accountNumber } });

try {
  check("an admin and an approved seller fixture exist", Boolean(admin?.id && sellerProfile?.id && category?.id));

  // --- Admin switch ------------------------------------------------------
  await setting(false, "");
  const offMethods = await req("/payments/mfs/methods");
  check(
    "a switched-off platform is not offered at checkout",
    offMethods.status === 200 && !offMethods.payload.methods.some((row) => row.platform === "BKASH"),
    JSON.stringify(offMethods.payload.methods),
  );

  const enableWithoutNumber = await setting(true, "");
  check("a platform cannot be switched on without a number", enableWithoutNumber.status === 400, `${enableWithoutNumber.status}: ${enableWithoutNumber.payload?.message}`);

  const enabled = await setting(true, "01711111111");
  check("the admin switches bKash on with a personal number", enabled.status === 200 && enabled.payload.setting.enabled === true, `${enabled.status}`);
  const onMethods = await req("/payments/mfs/methods");
  const bkash = onMethods.payload.methods.find((row) => row.platform === "BKASH");
  check("checkout is given the number to pay", bkash?.accountNumber === "01711111111", JSON.stringify(bkash));

  // --- checkout with mobile money ---------------------------------------
  const shopper = await makeCustomer("one");
  const product = await makeProduct("a", 100000n);
  await req(`/customers/me/cart/items/${product.id}`, { method: "POST", token: shopper.token, body: { quantity: 1 } });
  const placed = await req("/customers/me/checkout", {
    method: "POST", token: shopper.token,
    body: { idempotencyKey: key("mfs"), addressId: shopper.addressId, paymentMethod: "BKASH" },
  });
  check(
    "an order is created as unpaid bKash",
    placed.status === 201 && placed.payload.order.paymentMethod === "BKASH" && placed.payload.order.paymentStatus === "UNPAID",
    `${placed.status}; ${placed.payload?.order?.paymentMethod}/${placed.payload?.order?.paymentStatus}`,
  );
  const orderId = placed.payload.order.id;
  const total = placed.payload.order.totalPaisa;

  // --- buyer claim + webhook -------------------------------------------
  const wrongSender = await req("/payments/mfs/submit", {
    method: "POST", token: shopper.token,
    body: { orderId, platform: "BKASH", senderNumber: "01899999999", trxId: `TRX${stamp}A`.toUpperCase() },
  });
  check("a buyer can submit a payment claim", wrongSender.status === 201 && wrongSender.payload.payment.status === "PENDING", `${wrongSender.status}`);

  const noSecret = await req("/payments/mfs/webhook", { method: "POST", body: { platform: "BKASH", trx_id: `TRX${stamp}A`.toUpperCase(), amount: 1, sender: "01899999999" } });
  check("the webhook refuses a request without its key", noSecret.status === 401, `${noSecret.status}`);

  const mismatch = await req("/payments/mfs/webhook", {
    method: "POST", auth: `Bearer ${SECRET}`,
    body: { platform: "BKASH", trx_id: `TRX${stamp}A`.toUpperCase(), amount: 1, sender: "01899999999" },
  });
  check("an amount mismatch does not verify the payment", mismatch.status === 200 && mismatch.payload.matched === false, `${mismatch.status}: ${mismatch.payload?.message}`);

  const senderMismatch = await req("/payments/mfs/webhook", {
    method: "POST", auth: `Bearer ${SECRET}`,
    body: { platform: "BKASH", trx_id: `TRX${stamp}A`.toUpperCase(), amount: Number(total) / 100, sender: "01722222222" },
  });
  check("a different sender does not verify the payment", senderMismatch.status === 200 && senderMismatch.payload.matched === false, `${senderMismatch.status}: ${senderMismatch.payload?.message}`);

  const correctClaim = await req("/payments/mfs/submit", {
    method: "POST", token: shopper.token,
    body: { orderId, platform: "BKASH", senderNumber: "01899999999", trxId: `TRX${stamp}A`.toUpperCase() },
  });
  check("the buyer can correct the claim details", correctClaim.status === 201, `${correctClaim.status}`);
  const matched = await req("/payments/mfs/webhook", {
    method: "POST", auth: `Bearer ${SECRET}`,
    body: { platform: "BKASH", trx_id: `TRX${stamp}A`.toUpperCase(), amount: Number(total) / 100, sender: "01899999999", raw_message: "You have received Tk ..." },
  });
  check("a matching forward verifies the payment", matched.status === 200 && matched.payload.matched === true, `${matched.status}: ${matched.payload?.message}`);

  const paidOrder = await prisma.order.findUnique({ where: { id: orderId }, select: { paymentStatus: true } });
  check("the order is marked PAID once", paidOrder?.paymentStatus === "PAID", paidOrder?.paymentStatus);

  const replay = await req("/payments/mfs/webhook", {
    method: "POST", auth: `Bearer ${SECRET}`,
    body: { platform: "BKASH", trx_id: `TRX${stamp}A`.toUpperCase(), amount: Number(total) / 100, sender: "01899999999" },
  });
  check("a repeated forward is idempotent", replay.status === 200 && replay.payload.matched === true, `${replay.status}`);

  const afterPaid = await req("/payments/mfs/submit", {
    method: "POST", token: shopper.token,
    body: { orderId, platform: "BKASH", senderNumber: "01899999999", trxId: `TRX${stamp}A`.toUpperCase() },
  });
  check("a paid order refuses another claim", afterPaid.status === 400, `${afterPaid.status}: ${afterPaid.payload?.message}`);

  // --- one reference cannot pay two orders -----------------------------
  const second = await makeCustomer("two");
  const productB = await makeProduct("b", 50000n);
  await req(`/customers/me/cart/items/${productB.id}`, { method: "POST", token: second.token, body: { quantity: 1 } });
  const placedB = await req("/customers/me/checkout", {
    method: "POST", token: second.token,
    body: { idempotencyKey: key("mfs-b"), addressId: second.addressId, paymentMethod: "BKASH" },
  });
  const reuse = await req("/payments/mfs/submit", {
    method: "POST", token: second.token,
    body: { orderId: placedB.payload.order.id, platform: "BKASH", senderNumber: "01899999999", trxId: `TRX${stamp}A`.toUpperCase() },
  });
  check("a transaction ID already used by another order is refused", reuse.status === 409, `${reuse.status}: ${reuse.payload?.message}`);

  // --- Admin approval path ---------------------------------------------
  const adminClaim = await req("/payments/mfs/submit", {
    method: "POST", token: second.token,
    body: { orderId: placedB.payload.order.id, platform: "BKASH", senderNumber: "01899999999", trxId: `TRX${stamp}B`.toUpperCase() },
  });
  check("a second claim is pending for Admin review", adminClaim.status === 201 && adminClaim.payload.payment.status === "PENDING", `${adminClaim.status}`);
  const overview = await req("/admin/mfs/overview", { token: adminToken });
  check(
    "the admin overview lists the pending claim",
    overview.status === 200 && overview.payload.payments.some((row) => row.trxId === `TRX${stamp}B`.toUpperCase() && row.status === "PENDING"),
    `${overview.status}; pending ${overview.payload?.counts?.pending}`,
  );
  const approve = await req(`/admin/mfs/payments/${adminClaim.payload.payment.id}/approve`, { method: "POST", token: adminToken, body: {} });
  check("an Admin can approve a claim by hand", approve.status === 200 && approve.payload.status === "VERIFIED", `${approve.status}: ${approve.payload?.message}`);
  const approvedOrder = await prisma.order.findUnique({ where: { id: placedB.payload.order.id }, select: { paymentStatus: true } });
  check("the approved claim marks its order paid", approvedOrder?.paymentStatus === "PAID", approvedOrder?.paymentStatus);

  const rejectTarget = await prisma.mfsPayment.findFirst({ where: { status: "PENDING" }, select: { id: true } });
  if (rejectTarget) {
    const reject = await req(`/admin/mfs/payments/${rejectTarget.id}/reject`, { method: "POST", token: adminToken, body: { note: "Test rejection" } });
    check("an Admin can reject a claim with a reason", reject.status === 200 && reject.payload.status === "REJECTED", `${reject.status}`);
  }

  // --- switched off again blocks new orders ----------------------------
  await setting(false, "01711111111");
  const shopperC = await makeCustomer("three");
  const productC = await makeProduct("c", 20000n);
  await req(`/customers/me/cart/items/${productC.id}`, { method: "POST", token: shopperC.token, body: { quantity: 1 } });
  const blocked = await req("/customers/me/checkout", {
    method: "POST", token: shopperC.token,
    body: { idempotencyKey: key("mfs-c"), addressId: shopperC.addressId, paymentMethod: "BKASH" },
  });
  check("a switched-off method cannot be used at checkout", blocked.status === 503, `${blocked.status}: ${blocked.payload?.message}`);

  // --- unpaid orders expire and release stock --------------------------
  await setting(true, "01711111111");
  const shopperD = await makeCustomer("four");
  const productD = await makeProduct("d", 40000n);
  const stockBefore = (await prisma.product.findUnique({ where: { id: productD.id }, select: { stockOnHand: true } }))?.stockOnHand ?? -1;
  await req(`/customers/me/cart/items/${productD.id}`, { method: "POST", token: shopperD.token, body: { quantity: 2 } });
  const placedD = await req("/customers/me/checkout", {
    method: "POST", token: shopperD.token,
    body: { idempotencyKey: key("mfs-d"), addressId: shopperD.addressId, paymentMethod: "BKASH" },
  });
  const orderD = placedD.payload?.order?.id;
  // Backdate the order past the payment window configured for this API process.
  const windowMinutes = Number(process.env.MFS_PAYMENT_WINDOW_MINUTES ?? 5);
  await prisma.order.update({
    where: { id: orderD },
    data: { createdAt: new Date(Date.now() - (windowMinutes + 5) * 60 * 1000) },
  });
  let expiredOrder = null;
  for (let i = 0; i < 20; i += 1) {
    await new Promise((resolve) => setTimeout(resolve, 1000));
    const row = await prisma.order.findUnique({ where: { id: orderD }, select: { status: true, paymentStatus: true } });
    if (row?.status === "CANCELLED") { expiredOrder = row; break; }
  }
  check("an unpaid mobile money order is cancelled after its window", expiredOrder?.status === "CANCELLED", `status ${expiredOrder?.status ?? "still open"}`);
  check("the expired order was never marked paid", expiredOrder?.paymentStatus === "UNPAID", expiredOrder?.paymentStatus);
  const stockAfter = (await prisma.product.findUnique({ where: { id: productD.id }, select: { stockOnHand: true } }))?.stockOnHand ?? -1;
  check("expiry restores the reserved stock", stockAfter === stockBefore, `before ${stockBefore}, after ${stockAfter}`);
  const expiredClaim = await prisma.mfsPayment.findFirst({ where: { orderId: orderD }, select: { status: true } });
  check("the abandoned claim is closed", !expiredClaim || expiredClaim.status === "REJECTED", expiredClaim?.status ?? "no claim");
  const acceptExpired = await req("/payments/mfs/submit", {
    method: "POST", token: shopperD.token,
    body: { orderId: orderD, platform: "BKASH", senderNumber: "01899999999", trxId: `TRX${stamp}D`.toUpperCase() },
  });
  check("a cancelled order accepts no new payment claim", acceptExpired.status === 400, `${acceptExpired.status}: ${acceptExpired.payload?.message}`);
} catch (error) {
  fail += 1;
  console.error("FAIL unhandled error", error);
} finally {
  console.log(`\n${pass} passed, ${fail} failed`);
  await prisma.$disconnect();
  process.exit(fail ? 1 : 0);
}
