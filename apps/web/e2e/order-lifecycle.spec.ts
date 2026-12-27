import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { expect, test, type BrowserContext } from "@playwright/test";

/**
 * Order lifecycle browser checks. The stack must be seeded first:
 *   node apps/api/scripts/e2e-seed-order-lifecycle.mjs
 *
 * The seeded sessions are real CustomerSession rows; every request below is
 * authorised by the real API, not by a mock.
 */
const fixturesPath = process.env.E2E_FIXTURES_FILE ?? path.resolve(__dirname, ".order-lifecycle-fixtures.json");

type Fixtures = {
  tokens: { customerA: string; customerB: string; sellerA: string; admin: string };
  orderA: { id: string };
  orderB: { id: string };
  sellerOrderA: { id: string };
  sellerOrderB: { id: string };
  sellerOrderC: { id: string };
  productNameA: string;
  productNameB: string;
  customerAName: string;
  multiSeller: {
    orderId: string;
    sellerOrderAId: string;
    sellerOrderBId: string;
    orderItemId: string;
    productNameA: string;
    productNameB: string;
  };
  returns: {
    desktop: { orderId: string; sellerOrderId: string; orderItemId: string };
    mobile: { orderId: string; sellerOrderId: string; orderItemId: string };
  };
  webhooks: {
    secret: string;
    desktop: { orderId: string; sellerOrderId: string; consignment: string };
    mobile: { orderId: string; sellerOrderId: string; consignment: string };
  };
};

if (!existsSync(fixturesPath)) {
  throw new Error(
    `Order lifecycle E2E fixtures not found at ${fixturesPath}. Run: node apps/api/scripts/e2e-seed-order-lifecycle.mjs`,
  );
}
const fixtures = JSON.parse(readFileSync(fixturesPath, "utf8")) as Fixtures;
const origin = new URL(process.env.E2E_BASE_URL ?? "http://127.0.0.1:3001").origin;
const apiUrl = process.env.E2E_API_URL ?? "http://127.0.0.1:4000/api/v1";
const projectKey = (name: string) => (name.includes("mobile") ? "mobile" : "desktop") as "mobile" | "desktop";

async function signIn(context: BrowserContext, token: string) {
  await context.addCookies([
    { name: "anan_session", value: token, url: origin, httpOnly: true, sameSite: "Lax" },
  ]);
}

const ref = (id: string) => `#${id.slice(-8).toUpperCase()}`;

test("customer sees only their own order and cannot open another customer's order", async ({ page, context }) => {
  await signIn(context, fixtures.tokens.customerA);

  await page.goto("/orders");
  const ownOrder = page.locator("article").filter({ hasText: fixtures.orderA.id });
  await expect(ownOrder).toBeVisible();
  await expect(ownOrder).toContainText(fixtures.productNameA);
  await expect(page.locator("article").filter({ hasText: fixtures.orderB.id })).toHaveCount(0);

  await page.goto(`/orders/${fixtures.orderA.id}`);
  await expect(page.getByRole("heading", { name: `Order ${fixtures.orderA.id}` })).toBeVisible();
  await expect(page.getByText(fixtures.productNameA)).toBeVisible();

  await page.goto(`/orders/${fixtures.orderB.id}`);
  await expect(page.getByRole("alert").filter({ hasText: "Order not found" })).toBeVisible();
});

test("customer cannot cancel a paid order from the order list", async ({ page, context }) => {
  await signIn(context, fixtures.tokens.customerA);
  await page.goto("/orders");

  const ownOrder = page.locator("article").filter({ hasText: fixtures.orderA.id });
  await ownOrder.getByRole("button", { name: "Cancel order" }).click();
  const dialog = page.getByRole("alertdialog", { name: "Cancel this order?" });
  await dialog.getByRole("button", { name: "Cancel order" }).click();

  await expect(page.getByRole("alert").filter({ hasText: "already paid online" })).toBeVisible();
});

test("seller sees only their own orders and cannot open another seller's invoice", async ({ page, context }) => {
  await signIn(context, fixtures.tokens.sellerA);

  await page.goto("/seller/orders");
  const ownOrder = page.locator("article").filter({ hasText: ref(fixtures.sellerOrderA.id) });
  await expect(ownOrder).toBeVisible();
  await expect(ownOrder).toContainText(fixtures.productNameA);
  await expect(ownOrder).toContainText("Awaiting acceptance");
  await expect(page.getByText(fixtures.productNameB)).toHaveCount(0);
  await expect(page.getByText(ref(fixtures.sellerOrderB.id))).toHaveCount(0);

  await page.goto(`/seller/orders/${fixtures.sellerOrderB.id}/invoice`);
  await expect(page.getByRole("alert").filter({ hasText: "Seller order not found" })).toBeVisible();
});

test("admin sees the order in order management and can open its invoice", async ({ page, context }) => {
  await signIn(context, fixtures.tokens.admin);

  await page.goto("/admin/orders");
  await expect(page.getByRole("heading", { name: "Order management" })).toBeVisible();
  const orderCard = page.locator("article").filter({ hasText: ref(fixtures.orderA.id) });
  await expect(orderCard).toBeVisible();
  await expect(orderCard).toContainText(fixtures.customerAName);

  await page.goto(`/admin/orders/${fixtures.orderA.id}/invoice`);
  await expect(page.getByRole("button", { name: "Print invoice" })).toBeVisible();
  await expect(page.getByText(fixtures.productNameA)).toBeVisible();
});

test("customer is refused on the admin orders page", async ({ page, context }) => {
  await signIn(context, fixtures.tokens.customerA);
  await page.goto("/admin/orders");
  await expect(page.getByRole("alert").filter({ hasText: "admin session" })).toBeVisible();
});

test("customer sees both stores in one multi-seller order and a partial cancel keeps the rest", async ({ page, context }) => {
  const multi = fixtures.multiSeller;
  await signIn(context, fixtures.tokens.customerA);

  await page.goto(`/orders/${multi.orderId}`);
  await expect(page.locator("article")).toHaveCount(2);
  await expect(page.getByText(multi.productNameA)).toBeVisible();
  await expect(page.getByText(multi.productNameB)).toBeVisible();

  // The storefront only offers whole-order cancel; the API supports selected
  // quantities. This call runs from the real browser context with the real
  // customer session, then the UI is checked again.
  const response = await context.request.post(`${origin}/api/account/me/orders/${multi.orderId}`, {
    data: { items: [{ orderItemId: multi.orderItemId, quantity: 1 }] },
  });
  expect(response.ok()).toBeTruthy();
  const body = (await response.json()) as { partial?: boolean };
  expect(body.partial).toBe(true);

  await page.goto(`/orders/${multi.orderId}`);
  await expect(page.getByText(multi.productNameA)).toBeVisible();
  await expect(page.getByText(multi.productNameB)).toBeVisible();
});

test("seller sees only their own seller order inside a multi-seller order", async ({ page, context }) => {
  const multi = fixtures.multiSeller;
  await signIn(context, fixtures.tokens.sellerA);

  await page.goto("/seller/orders");
  const ownOrder = page.locator("article").filter({ hasText: ref(multi.sellerOrderAId) });
  await expect(ownOrder).toBeVisible();
  await expect(ownOrder).toContainText(multi.productNameA);
  await expect(page.getByText(ref(multi.sellerOrderBId))).toHaveCount(0);
  await expect(page.getByText(multi.productNameB)).toHaveCount(0);
});

test("duplicate courier webhook is a no-op", async ({ page, context }, testInfo) => {
  const project = projectKey(testInfo.project.name);
  const hook = fixtures.webhooks[project];
  await signIn(context, fixtures.tokens.customerB);

  const payload = {
    tracking_number: hook.consignment,
    invoice_number: hook.sellerOrderId,
    status: "delivered",
    message_en: "E2E duplicate webhook check",
    timestamp: "2026-12-27T00:00:00.000Z",
  };
  const first = await context.request.post(`${apiUrl}/delivery/webhooks/redx`, {
    headers: { authorization: fixtures.webhooks.secret },
    data: payload,
  });
  expect(first.ok()).toBeTruthy();
  const firstBody = (await first.json()) as { matched?: boolean };
  expect(firstBody.matched).toBe(true);

  const second = await context.request.post(`${apiUrl}/delivery/webhooks/redx`, {
    headers: { authorization: fixtures.webhooks.secret },
    data: payload,
  });
  expect(second.ok()).toBeTruthy();
  const secondBody = (await second.json()) as { duplicate?: boolean };
  expect(secondBody.duplicate).toBe(true);

  await page.goto(`/orders/${hook.orderId}`);
  await expect(page.locator("article").first()).toContainText("Delivered");
});

test("partial return request reaches the seller and admin review screens", async ({ page, context }, testInfo) => {
  const project = projectKey(testInfo.project.name);
  const target = fixtures.returns[project];
  await signIn(context, fixtures.tokens.customerA);

  await page.goto(`/orders/${target.orderId}`);
  await expect(page.getByText("Request a return")).toBeVisible();

  // One of two units is returned: the item-level path, from the browser context.
  const response = await context.request.post(`${origin}/api/account/me/orders/seller-orders/${target.sellerOrderId}/returns`, {
    data: { reason: "DAMAGED", details: "E2E partial return", items: [{ orderItemId: target.orderItemId, quantity: 1 }] },
  });
  expect(response.ok()).toBeTruthy();
  const body = (await response.json()) as { returnRequest: { id: string; items: Array<{ quantity: number }> } };
  expect(body.returnRequest.items[0]?.quantity).toBe(1);

  await page.goto(`/orders/${target.orderId}`);
  await expect(page.getByText("Return request · Requested")).toBeVisible();

  await signIn(context, fixtures.tokens.sellerA);
  await page.goto("/seller/returns");
  const sellerCard = page.locator("article").filter({ hasText: `Return · ${body.returnRequest.id}` });
  await expect(sellerCard).toBeVisible();
  await sellerCard.getByRole("button", { name: "Approve return" }).click();
  await expect(page.locator("article").filter({ hasText: `Return · ${body.returnRequest.id}` })).toContainText("Approved");

  await signIn(context, fixtures.tokens.admin);
  await page.goto("/admin/returns");
  const adminCard = page.locator("article").filter({ hasText: `Order ${target.orderId}` });
  await expect(adminCard).toBeVisible();
  await expect(adminCard).toContainText("Approved");
  await expect(adminCard.getByRole("button", { name: "Confirm item received" })).toBeVisible();
});

test("COD delivery shows collected cash but does not settle it", async ({ page, context }) => {
  await signIn(context, fixtures.tokens.admin);
  await page.goto("/admin/delivery");
  await page.getByRole("button", { name: "COD settlement" }).click();

  const row = page.locator("div.rounded-xl").filter({ hasText: `order ${fixtures.sellerOrderC.id.slice(-8)}` });
  await expect(row).toBeVisible();
  await expect(row).toContainText("Collected");
  await expect(row.getByRole("button", { name: "Mark remitted" })).toBeVisible();
  await expect(row.getByRole("button", { name: "Settle seller" })).toHaveCount(0);
});
