/**
 * Non-production seed for the order-lifecycle browser suites.
 *
 * It writes only test rows with unique `@anan.test` emails and random session
 * tokens. The raw tokens are written to a git-ignored fixtures file that the
 * Playwright specs read. Never point this script at a production database.
 */
import { createHash, randomBytes, randomInt } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { PrismaClient } from "@prisma/client";

const here = path.dirname(fileURLToPath(import.meta.url));
const fixturesPath =
  process.env.E2E_FIXTURES_FILE ??
  path.resolve(here, "../../../apps/web/e2e/.order-lifecycle-fixtures.json");

const suffix = `${Date.now().toString(36)}${randomBytes(2).toString("hex")}`;
const now = new Date();
const prisma = new PrismaClient();

function phone(index) {
  return `+88017${String(randomInt(10000000, 99999999))}${index}`.slice(0, 14);
}

async function createUser({ name, email, role, isSuperAdmin = false }) {
  const normalizedEmail = email.toLowerCase();
  return prisma.user.create({
    data: {
      name,
      email,
      normalizedEmail,
      phone: phone(role.length % 10),
      normalizedPhone: phone(role.length % 10),
      role,
      isSuperAdmin,
      isActive: true,
      emailVerifiedAt: now,
      phoneVerifiedAt: now,
    },
  });
}

async function issueSession(userId) {
  const token = randomBytes(32).toString("base64url");
  await prisma.customerSession.create({
    data: {
      userId,
      tokenHash: createHash("sha256").update(token).digest("hex"),
      expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000),
      userAgent: "ANAN order-lifecycle E2E seed",
      ipAddress: "127.0.0.1",
      lastUsedIp: "127.0.0.1",
    },
  });
  return token;
}

async function main() {
  const category =
    (await prisma.category.findUnique({ where: { slug: "e2e-order-lifecycle" } })) ??
    (await prisma.category.create({
      data: { nameEn: "E2E Order Lifecycle", slug: "e2e-order-lifecycle", isActive: true },
    }));

  const admin = await createUser({
    name: "E2E Admin",
    email: `e2e-admin-${suffix}@anan.test`,
    role: "ADMIN",
    isSuperAdmin: true,
  });
  const customerA = await createUser({
    name: `E2E Customer A ${suffix}`,
    email: `e2e-customer-a-${suffix}@anan.test`,
    role: "CUSTOMER",
  });
  const customerB = await createUser({
    name: `E2E Customer B ${suffix}`,
    email: `e2e-customer-b-${suffix}@anan.test`,
    role: "CUSTOMER",
  });
  const sellerAUser = await createUser({
    name: "E2E Seller A",
    email: `e2e-seller-a-${suffix}@anan.test`,
    role: "SELLER",
  });
  const sellerBUser = await createUser({
    name: "E2E Seller B",
    email: `e2e-seller-b-${suffix}@anan.test`,
    role: "SELLER",
  });

  const sellerA = await prisma.sellerProfile.create({
    data: {
      userId: sellerAUser.id,
      storeName: `E2E Store A ${suffix}`,
      storeSlug: `e2e-store-a-${suffix}`,
      status: "APPROVED",
      verifiedAt: now,
      contactEmail: sellerAUser.email,
      contactPhone: sellerAUser.phone,
      commissionRateBps: 500,
    },
  });
  const sellerB = await prisma.sellerProfile.create({
    data: {
      userId: sellerBUser.id,
      storeName: `E2E Store B ${suffix}`,
      storeSlug: `e2e-store-b-${suffix}`,
      status: "APPROVED",
      verifiedAt: now,
      contactEmail: sellerBUser.email,
      contactPhone: sellerBUser.phone,
      commissionRateBps: 500,
    },
  });

  const productA = await prisma.product.create({
    data: {
      sellerId: sellerA.id,
      categoryId: category.id,
      productCode: String(randomInt(10000000, 99999999)),
      nameEn: `E2E Alpha Product ${suffix}`,
      slug: `e2e-alpha-${suffix}`,
      pricePaisa: 100000n,
      stockOnHand: 10,
      status: "APPROVED",
      createdByUserId: sellerAUser.id,
      reviewedByUserId: admin.id,
      publishedAt: now,
    },
  });
  const productB = await prisma.product.create({
    data: {
      sellerId: sellerB.id,
      categoryId: category.id,
      productCode: String(randomInt(10000000, 99999999)),
      nameEn: `E2E Beta Product ${suffix}`,
      slug: `e2e-beta-${suffix}`,
      pricePaisa: 120000n,
      stockOnHand: 10,
      status: "APPROVED",
      createdByUserId: sellerBUser.id,
      reviewedByUserId: admin.id,
      publishedAt: now,
    },
  });

  const addressSnapshot = {
    recipientName: `E2E Receiver ${suffix}`,
    phone: customerA.phone,
    addressLine: "House 1, Road 2",
    area: "Banani",
    upazila: "Gulshan",
    district: "Dhaka",
    division: "Dhaka",
    postalCode: "1213",
  };

  const orderA = await prisma.order.create({
    data: {
      userId: customerA.id,
      idempotencyKey: `e2e-order-a-${suffix}`,
      status: "PENDING_SELLER_ACCEPTANCE",
      paymentMethod: "SSLCOMMERZ",
      paymentStatus: "PAID",
      subtotalPaisa: 100000n,
      deliveryFeePaisa: 0n,
      totalPaisa: 100000n,
      addressSnapshot,
      createdAt: new Date(now.getTime() - 60_000),
    },
  });
  const sellerOrderA = await prisma.sellerOrder.create({
    data: {
      orderId: orderA.id,
      sellerId: sellerA.id,
      status: "PENDING_ACCEPTANCE",
      subtotalPaisa: 100000n,
      deliveryFeePaisa: 0n,
      commissionRateBps: 500,
    },
  });
  await prisma.orderItem.create({
    data: {
      orderId: orderA.id,
      sellerOrderId: sellerOrderA.id,
      productId: productA.id,
      productNameEn: productA.nameEn,
      quantity: 1,
      unitPricePaisa: 100000n,
      lineTotalPaisa: 100000n,
    },
  });

  const orderB = await prisma.order.create({
    data: {
      userId: customerB.id,
      idempotencyKey: `e2e-order-b-${suffix}`,
      status: "PROCESSING",
      paymentMethod: "SSLCOMMERZ",
      paymentStatus: "PAID",
      subtotalPaisa: 120000n,
      deliveryFeePaisa: 0n,
      totalPaisa: 120000n,
      addressSnapshot: { ...addressSnapshot, recipientName: `E2E Receiver B ${suffix}`, phone: customerB.phone },
    },
  });
  const sellerOrderB = await prisma.sellerOrder.create({
    data: {
      orderId: orderB.id,
      sellerId: sellerB.id,
      status: "ACCEPTED",
      subtotalPaisa: 120000n,
      deliveryFeePaisa: 0n,
      commissionRateBps: 500,
    },
  });
  await prisma.orderItem.create({
    data: {
      orderId: orderB.id,
      sellerOrderId: sellerOrderB.id,
      productId: productB.id,
      productNameEn: productB.nameEn,
      quantity: 1,
      unitPricePaisa: 120000n,
      lineTotalPaisa: 120000n,
    },
  });

  const orderC = await prisma.order.create({
    data: {
      userId: customerA.id,
      idempotencyKey: `e2e-order-c-${suffix}`,
      status: "DELIVERED",
      paymentMethod: "CASH_ON_DELIVERY",
      paymentStatus: "UNPAID",
      subtotalPaisa: 100000n,
      deliveryFeePaisa: 0n,
      totalPaisa: 100000n,
      addressSnapshot,
      createdAt: new Date(now.getTime() - 120_000),
    },
  });
  const sellerOrderC = await prisma.sellerOrder.create({
    data: {
      orderId: orderC.id,
      sellerId: sellerA.id,
      status: "DELIVERED",
      subtotalPaisa: 100000n,
      deliveryFeePaisa: 0n,
      commissionRateBps: 500,
    },
  });
  await prisma.orderItem.create({
    data: {
      orderId: orderC.id,
      sellerOrderId: sellerOrderC.id,
      productId: productA.id,
      productNameEn: productA.nameEn,
      quantity: 1,
      unitPricePaisa: 100000n,
      lineTotalPaisa: 100000n,
    },
  });
  await prisma.codSettlement.create({
    data: {
      sellerOrderId: sellerOrderC.id,
      sellerId: sellerA.id,
      status: "COLLECTED",
      expectedAmountPaisa: 100000n,
      collectedAmountPaisa: 100000n,
      collectedAt: now,
    },
  });

  // ---- Multi-seller order (partial cancellation + seller isolation) ----
  const orderM = await prisma.order.create({
    data: {
      userId: customerA.id,
      idempotencyKey: `e2e-order-m-${suffix}`,
      status: "PENDING_SELLER_ACCEPTANCE",
      paymentMethod: "CASH_ON_DELIVERY",
      paymentStatus: "UNPAID",
      subtotalPaisa: 440000n,
      deliveryFeePaisa: 0n,
      totalPaisa: 440000n,
      addressSnapshot,
      createdAt: new Date(now.getTime() - 180_000),
    },
  });
  const sellerOrderMA = await prisma.sellerOrder.create({
    data: {
      orderId: orderM.id,
      sellerId: sellerA.id,
      status: "PENDING_ACCEPTANCE",
      subtotalPaisa: 200000n,
      deliveryFeePaisa: 0n,
      commissionRateBps: 500,
    },
  });
  const orderItemMA = await prisma.orderItem.create({
    data: {
      orderId: orderM.id,
      sellerOrderId: sellerOrderMA.id,
      productId: productA.id,
      productNameEn: productA.nameEn,
      quantity: 2,
      unitPricePaisa: 100000n,
      lineTotalPaisa: 200000n,
    },
  });
  const sellerOrderMB = await prisma.sellerOrder.create({
    data: {
      orderId: orderM.id,
      sellerId: sellerB.id,
      status: "PENDING_ACCEPTANCE",
      subtotalPaisa: 240000n,
      deliveryFeePaisa: 0n,
      commissionRateBps: 500,
    },
  });
  await prisma.orderItem.create({
    data: {
      orderId: orderM.id,
      sellerOrderId: sellerOrderMB.id,
      productId: productB.id,
      productNameEn: productB.nameEn,
      quantity: 2,
      unitPricePaisa: 120000n,
      lineTotalPaisa: 240000n,
    },
  });

  // ---- One delivered paid order per Playwright project for the return flow ----
  async function seedReturnOrder(label, customer) {
    const order = await prisma.order.create({
      data: {
        userId: customer.id,
        idempotencyKey: `e2e-return-${label}-${suffix}`,
        status: "DELIVERED",
        paymentMethod: "SSLCOMMERZ",
        paymentStatus: "PAID",
        subtotalPaisa: 200000n,
        deliveryFeePaisa: 0n,
        totalPaisa: 200000n,
        addressSnapshot: { ...addressSnapshot, recipientName: `E2E Return ${label} ${suffix}`, phone: customer.phone },
        createdAt: new Date(now.getTime() - 240_000),
      },
    });
    const sellerOrder = await prisma.sellerOrder.create({
      data: {
        orderId: order.id,
        sellerId: sellerA.id,
        status: "DELIVERED",
        subtotalPaisa: 200000n,
        deliveryFeePaisa: 0n,
        commissionRateBps: 500,
      },
    });
    const item = await prisma.orderItem.create({
      data: {
        orderId: order.id,
        sellerOrderId: sellerOrder.id,
        productId: productA.id,
        productNameEn: productA.nameEn,
        quantity: 2,
        unitPricePaisa: 100000n,
        lineTotalPaisa: 200000n,
      },
    });
    return { orderId: order.id, sellerOrderId: sellerOrder.id, orderItemId: item.id };
  }
  const returnDesktop = await seedReturnOrder("desktop", customerA);
  const returnMobile = await seedReturnOrder("mobile", customerA);

  // ---- One in-transit shipment per Playwright project for webhook replay ----
  const webhookSecret = `e2e-redx-${randomBytes(12).toString("hex")}`;
  await prisma.courierSetting.upsert({
    where: { provider: "REDX" },
    create: { provider: "REDX", webhookSecret },
    update: { webhookSecret },
  });
  async function seedWebhookOrder(label) {
    const order = await prisma.order.create({
      data: {
        userId: customerB.id,
        idempotencyKey: `e2e-webhook-${label}-${suffix}`,
        status: "PROCESSING",
        paymentMethod: "CASH_ON_DELIVERY",
        paymentStatus: "UNPAID",
        subtotalPaisa: 100000n,
        deliveryFeePaisa: 0n,
        totalPaisa: 100000n,
        addressSnapshot: { ...addressSnapshot, recipientName: `E2E Webhook ${label} ${suffix}`, phone: customerB.phone },
        createdAt: new Date(now.getTime() - 300_000),
      },
    });
    const sellerOrder = await prisma.sellerOrder.create({
      data: {
        orderId: order.id,
        sellerId: sellerA.id,
        status: "SHIPPED",
        subtotalPaisa: 100000n,
        deliveryFeePaisa: 0n,
        commissionRateBps: 500,
      },
    });
    await prisma.orderItem.create({
      data: {
        orderId: order.id,
        sellerOrderId: sellerOrder.id,
        productId: productA.id,
        productNameEn: productA.nameEn,
        quantity: 1,
        unitPricePaisa: 100000n,
        lineTotalPaisa: 100000n,
      },
    });
    const consignment = `E2E-REDX-${label}-${suffix}`;
    await prisma.courierShipment.create({
      data: {
        sellerOrderId: sellerOrder.id,
        courierName: "RedX",
        trackingNumber: consignment,
        status: "IN_TRANSIT",
        provider: "REDX",
        consignmentId: consignment,
        merchantOrderId: sellerOrder.id,
        providerStatus: "in transit",
        shippedAt: new Date(now.getTime() - 120_000),
      },
    });
    return { orderId: order.id, sellerOrderId: sellerOrder.id, consignment };
  }
  const webhookDesktop = await seedWebhookOrder("desktop");
  const webhookMobile = await seedWebhookOrder("mobile");

  const [tokenCustomerA, tokenCustomerB, tokenSellerA, tokenAdmin] = await Promise.all([
    issueSession(customerA.id),
    issueSession(customerB.id),
    issueSession(sellerAUser.id),
    issueSession(admin.id),
  ]);

  const fixtures = {
    tokens: {
      customerA: tokenCustomerA,
      customerB: tokenCustomerB,
      sellerA: tokenSellerA,
      admin: tokenAdmin,
    },
    orderA: { id: orderA.id },
    orderB: { id: orderB.id },
    sellerOrderA: { id: sellerOrderA.id },
    sellerOrderB: { id: sellerOrderB.id },
    sellerOrderC: { id: sellerOrderC.id },
    productNameA: productA.nameEn,
    productNameB: productB.nameEn,
    customerAName: customerA.name,
    multiSeller: {
      orderId: orderM.id,
      sellerOrderAId: sellerOrderMA.id,
      sellerOrderBId: sellerOrderMB.id,
      orderItemId: orderItemMA.id,
      productNameA: productA.nameEn,
      productNameB: productB.nameEn,
    },
    returns: { desktop: returnDesktop, mobile: returnMobile },
    webhooks: { secret: webhookSecret, desktop: webhookDesktop, mobile: webhookMobile },
  };

  mkdirSync(path.dirname(fixturesPath), { recursive: true });
  writeFileSync(fixturesPath, JSON.stringify(fixtures, null, 2), { mode: 0o600 });
  console.log(`Order lifecycle E2E fixtures seeded: ${fixturesPath}`);
  console.log(`Orders: ${orderA.id}, ${orderB.id}`);
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
