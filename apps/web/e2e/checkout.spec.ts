import { expect, test } from "@playwright/test";

const PRODUCT_URL = "/products/handloom-cotton-panjabi";

async function signInDemoCustomer(page: import("@playwright/test").Page) {
  await page.goto("/login?next=%2Faccount");
  const demo = page.getByRole("region", { name: "Development demo sign-in" });
  await expect(demo).toBeVisible();
  await demo.getByRole("button", { name: /Demo customer/ }).click();
  await expect(page).toHaveURL(/\/account/, { timeout: 20_000 });
}

async function clearCart(page: import("@playwright/test").Page) {
  const response = await page.request.get("/api/account/me/cart");
  const cart = await response.json().catch(() => ({}));
  for (const item of cart?.items ?? []) {
    await page.request.delete(
      `/api/account/me/cart/items/${encodeURIComponent(item.product.id)}?variantId=${encodeURIComponent(item.variant?.id ?? "")}`,
    );
  }
}

async function ensureAddress(page: import("@playwright/test").Page, label: string, division: string, district: string) {
  const list = await (await page.request.get("/api/account/me/addresses")).json().catch(() => ({}));
  const existing = (list?.addresses ?? []).find((address: { label: string; division: string }) => address.label === label && address.division === division);
  if (existing) return existing.id as string;
  const created = await page.request.post("/api/account/me/addresses", {
    data: {
      label,
      recipientName: "Demo Shopper",
      phone: "01700000000",
      division,
      district,
      upazila: "Sadar",
      area: "Sadar",
      addressLine: "House 1, Road 1",
      isDefault: false,
    },
  });
  const body = await created.json();
  return body.address.id as string;
}

test.describe("checkout with a real session", () => {
  test("demo customer adds a variant, prices delivery by address and places a COD order", async ({ page }) => {
    await signInDemoCustomer(page);
    await clearCart(page);

    await page.goto(PRODUCT_URL);
    const sizeGroup = page.getByRole("group", { name: "Choose a size" });
    await expect(sizeGroup).toBeVisible();
    const medium = sizeGroup.getByRole("button", { name: "M" });
    if (!(await medium.isDisabled())) await medium.click();
    await page.getByRole("button", { name: "Add to Bag" }).first().click();
    await expect(page.getByText(/Added to your cart|already/i).first()).toBeVisible({ timeout: 15_000 });

    const dhakaId = await ensureAddress(page, "E2E Dhaka", "Dhaka", "Dhaka");
    const sylhetId = await ensureAddress(page, "E2E Sylhet", "Sylhet", "Sylhet");

    await page.goto("/checkout");
    const placeButton = page.getByRole("button", { name: /Place COD order/ });

    async function goToReview() {
      await page.getByRole("button", { name: "Continue to payment" }).click();
      await page.getByRole("button", { name: "Review order" }).click();
      await expect(placeButton).toBeVisible({ timeout: 15_000 });
    }

    // Choose the Dhaka address: Dhaka's published rate applies.
    // The fee is rendered twice (totals row + per-seller row), so use .first()
    // to avoid the strict-mode duplicate. On mobile (below lg) the summary
    // starts collapsed behind "Order summary"; open it first. On desktop the
    // summary is always expanded and the button is inert (pointer-events-
    // none), so only click it on a phone-sized viewport.
    await page.locator("label").filter({ hasText: "E2E Dhaka" }).click();
    if ((page.viewportSize()?.width ?? 9999) < 1024) {
      const summaryButton = page.getByRole("button", { name: /Order summary/ });
      await summaryButton.scrollIntoViewIfNeeded();
      await summaryButton.click();
    }
    await expect(page.getByText("৳70").first()).toBeVisible({ timeout: 15_000 });
    await goToReview();
    const dhakaTotal = (await placeButton.textContent()) ?? "";

    // Switching to Sylhet changes both the delivery fee and the total.
    await page.getByRole("button", { name: "Edit" }).first().click();
    await page.locator("label").filter({ hasText: "E2E Sylhet" }).click();
    await expect(page.getByText("৳120").first()).toBeVisible({ timeout: 15_000 });
    await goToReview();
    await expect(placeButton).not.toHaveText(dhakaTotal);

    // Place the order from the Dhaka address.
    await page.getByRole("button", { name: "Edit" }).first().click();
    await page.locator("label").filter({ hasText: "E2E Dhaka" }).click();
    await expect(page.getByText("৳70").first()).toBeVisible({ timeout: 15_000 });
    await goToReview();
    await placeButton.click();
    await expect(page).toHaveURL(/\/orders\/[^/]+\?placed=1/, { timeout: 30_000 });
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  });
});
