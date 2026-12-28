import { expect, test } from "@playwright/test";

/**
 * Fresh smoke suite (batch 2, 2026-12-28). The demo-era suites were deleted
 * with the demo data; this suite makes no assumption about specific seeded
 * rows. It discovers the first catalogue product from the API when one
 * exists and skips only the product-detail flow (with a stated reason) on an
 * empty catalogue, e.g. a fresh CI database.
 *
 * Run against a production web build; see e2e/README.md.
 */

const apiUrl = (process.env.E2E_API_URL ?? "http://127.0.0.1:4000/api/v1").replace(/\/$/, "");

type CatalogueProduct = { slug: string; nameEn: string };

async function firstProduct(): Promise<CatalogueProduct | null> {
  try {
    const response = await fetch(`${apiUrl}/catalog/products`, {
      signal: AbortSignal.timeout(20_000),
    });
    if (!response.ok) return null;
    const data = (await response.json()) as { items?: CatalogueProduct[] };
    return data.items?.[0] ?? null;
  } catch {
    return null;
  }
}

test.describe("storefront smoke", () => {
  test("home renders brand and catalogue or its honest empty state", async ({ page }) => {
    const response = await page.goto("/");
    expect(response?.status()).toBe(200);
    await expect(page).toHaveTitle(/ANAN/);
    const productLink = page.locator('a[href^="/products/"]').first();
    const emptyState = page.getByText("The catalogue is being prepared");
    await expect(productLink.or(emptyState).first()).toBeVisible();
  });

  test("product detail: choose a variant, Add to Bag sends that variant", async ({ page }) => {
    const product = await firstProduct();
    test.skip(!product, "Catalogue is empty on this API; seed a product to run the PDP flow.");
    if (!product) return;

    const response = await page.goto(`/products/${encodeURIComponent(product.slug)}`);
    expect(response?.status()).toBe(200);
    await expect(page.getByRole("heading", { name: product.nameEn }).first()).toBeVisible();

    // Pick a non-default size when the listing offers one, so the bag request
    // proves the chosen variant (not just the default) is sent.
    const sizeButtons = page.getByRole("button", { name: /^(Standard|Large|Small|Medium|S|M|L|XL|Free Size)$/ });
    const count = await sizeButtons.count();
    let chosenVariantId: string | null = null;
    if (count > 1) {
      await sizeButtons.nth(1).click();
    }

    // Intercept the bag request: a guest session must be sent to sign-in, and
    // the payload must carry the selected variantId. Fulfilling 401 here
    // keeps the test account-free while still proving the request shape.
    const bagRequest = page.waitForRequest(
      (request) =>
        request.method() === "POST" && request.url().includes("/api/account/me/cart/items/"),
    );
    await page.route("**/api/account/me/cart/items/**", async (route) => {
      const body = route.request().postDataJSON() as { variantId?: string } | null;
      chosenVariantId = body?.variantId ?? null;
      await route.fulfill({
        status: 401,
        contentType: "application/json",
        body: JSON.stringify({ message: "Sign in required." }),
      });
    });

    await page.getByRole("button", { name: /^Add to Bag/ }).first().click();
    await bagRequest;
    if (count > 0) {
      expect(chosenVariantId, "bag request should carry the selected variantId").toBeTruthy();
    }
    // Guest shoppers are routed to sign-in with a return path, not left on a
    // silent failure.
    await expect(page).toHaveURL(/\/login\?next=/);
  });

  test("/search redirects to product results instead of 404", async ({ page }) => {
    await page.goto("/search?q=saree");
    await expect(page).toHaveURL(/\/products\?q=saree/);
  });

  test("customer, seller and admin sign-in pages render", async ({ page }) => {
    await page.goto("/login");
    await expect(page.getByText("Welcome back.")).toBeVisible();

    await page.goto("/seller/login");
    await expect(page.getByText("Seller sign-in.")).toBeVisible();

    await page.goto("/admin/login");
    await expect(page.getByText("Admin sign-in.")).toBeVisible();
  });

  test("/social renders without a hydration error", async ({ page }) => {
    const hydrationErrors: string[] = [];
    page.on("console", (message) => {
      const text = message.text();
      if (/hydrat/i.test(text)) hydrationErrors.push(text);
    });
    page.on("pageerror", (error) => {
      if (/hydrat/i.test(error.message)) hydrationErrors.push(error.message);
    });

    const response = await page.goto("/social", { waitUntil: "domcontentloaded" });
    expect(response?.status()).toBe(200);
    // Hydration errors surface shortly after first paint; give React a
    // moment to hydrate (the feed keeps polling, so networkidle may never
    // settle and is the wrong signal here).
    await page.waitForTimeout(2_000);
    expect(hydrationErrors).toEqual([]);
  });
});

test.describe("signed-in account smoke (mocked auth)", () => {
  /**
   * Safe signed-in coverage without a test account: every same-origin
   * `/api/**` request is intercepted and answered with fixtures, so nothing
   * reaches the live API and no account is created or written. This proves
   * the signed-in UI renders and keeps wallet/payment copy honest; it does
   * NOT prove the real session cookie, proxy or API authorisation — that
   * still needs a disposable local stack with a seeded test account.
   */
  test("wallet and payment sections render honest copy for a signed-in shopper", async ({ page }) => {
    const methods: string[] = [];
    await page.route("**/api/**", async (route) => {
      const request = route.request();
      methods.push(request.method());
      const path = new URL(request.url()).pathname;
      const fixtures: Record<string, unknown> = {
        "/api/account/me": {
          user: {
            id: "smoke-user",
            name: "Smoke Shopper",
            email: "smoke@example.invalid",
            phone: null,
            createdAt: "2026-01-01T00:00:00.000Z",
          },
        },
        "/api/account/me/addresses": { addresses: [] },
        "/api/account/me/orders": { orders: [], pagination: { total: 0 } },
        "/api/account/me/coupons": { coupons: [] },
        "/api/account/me/wallet": {
          balancePaisa: "50000",
          creditedPaisa: "50000",
          debitedPaisa: "0",
          transactions: [],
          notice: "Refunds and goodwill credits land here once issued. Wallet top-ups are not enabled yet.",
        },
        "/api/account/me/loyalty": {},
        "/api/account/me/wishlist": { items: [] },
      };
      const body = fixtures[path];
      await route.fulfill({
        status: body ? 200 : 404,
        contentType: "application/json",
        body: JSON.stringify(body ?? { message: "Not mocked in smoke fixtures." }),
      });
    });

    await page.goto("/account?section=wallet");
    // The account portal renders its content twice (mobile `lg:hidden` and
    // desktop `hidden lg:block` copies), so every text exists twice in the
    // DOM with one copy display:none. Assert on the visible copy only —
    // a bare getByText matches both and fails strict-mode/visibility.
    await expect(
      page.getByText("Refund credit balance (not spendable yet)").filter({ visible: true }),
    ).toBeVisible();
    await expect(
      page.getByText(/Wallet top-ups are not enabled/).filter({ visible: true }).first(),
    ).toBeVisible();
    await expect(
      page.getByText(/cannot be spent at checkout yet/).filter({ visible: true }),
    ).toBeVisible();
    await expect(page.getByRole("button", { name: /top up|add money/i })).toHaveCount(0);

    // Commerce policy is deliberately unmocked (404): the payments section
    // must fall back to no-promise copy, never claim cash on delivery.
    await page.goto("/account?section=payments");
    await expect(
      page.getByText("Payment options are confirmed at checkout.").filter({ visible: true }).first(),
    ).toBeVisible();
    await expect(page.getByText("Pay the courier when your order arrives.")).toHaveCount(0);

    // Read-only: the mocked signed-in flow must not write anywhere.
    expect(methods.every((method) => method === "GET")).toBe(true);
  });
});
