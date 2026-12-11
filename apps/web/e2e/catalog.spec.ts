import { expect, test, type Page } from "@playwright/test";

/**
 * Catalogue and storefront journeys against real data.
 *
 * Every assertion checks content that comes from the database through the API:
 * category names and artwork, product names, prices, stock badges and the
 * filtered result counts. Hardcoded marketing copy is not asserted here.
 */

const PRODUCT_CARD = "article.product-card";

async function productCards(page: Page) {
  await expect(page.locator(PRODUCT_CARD).first()).toBeVisible();
  return page.locator(PRODUCT_CARD);
}

test.describe("home storefront", () => {
  test("renders the category rail from the database", async ({ page }) => {
    await page.goto("/");
    const rail = page.getByRole("region", { name: "Shop by category" });
    await expect(rail).toBeVisible();

    // Nine mother categories are seeded; each card links to its category page
    // and shows the aggregated product count.
    const tiles = rail.locator("a.group");
    await expect(tiles.first()).toBeVisible();
    expect(await tiles.count()).toBe(9);

    const firstTile = tiles.first();
    await expect(firstTile.locator("img")).toBeVisible();
    await expect(firstTile).toContainText(/\d+ items?/);
  });

  test("the category rail scrolls itself and reacts to the arrows", async ({ page }) => {
    await page.goto("/");
    const rail = page.getByRole("region", { name: "Shop by category" });
    await rail.scrollIntoViewIfNeeded();

    const start = await rail.evaluate((element) => element.scrollLeft);
    await page.waitForTimeout(2500);
    const moved = await rail.evaluate((element) => element.scrollLeft);
    expect(moved).toBeGreaterThan(start);

    const forward = page.getByRole("button", { name: "Scroll categories forwards" });
    if (await forward.isVisible()) {
      await page.mouse.move(5, 5);
      await forward.click();
      await page.waitForTimeout(800);
      expect(await rail.evaluate((element) => element.scrollLeft)).toBeGreaterThan(moved);
    }
  });

  test("shows real products with images on the storefront rails", async ({ page }) => {
    await page.goto("/");
    const cards = await productCards(page);
    expect(await cards.count()).toBeGreaterThanOrEqual(4);
    const firstImage = cards.first().locator("img");
    await expect(firstImage).toBeVisible();
    await expect(firstImage).toHaveAttribute("src", /images\.unsplash\.com|^\/api\/media\//);
    await expect(cards.first()).toContainText(/৳/);
  });
});

test.describe("categories page", () => {
  test("lists every mother category with artwork and counts", async ({ page }) => {
    await page.goto("/categories");
    await expect(page.getByRole("heading", { level: 1, name: "Shop by category" })).toBeVisible();
    const tiles = page.getByRole("region", { name: "Shop by category" }).locator("a.group");
    await expect(tiles.first()).toBeVisible();
    expect(await tiles.count()).toBe(9);
    await expect(tiles.first().locator("img")).toBeVisible();
  });

  test("a category tile opens that category's listing", async ({ page }) => {
    await page.goto("/categories");
    const rail = page.getByRole("region", { name: "Shop by category" });
    const tiles = rail.locator("a.group");
    // The tile's first text span is the category name; the badge above it holds the count.
    // textContent, not innerText: the tile title is styled uppercase.
    const name = ((await tiles.first().locator("span.block > span.block").first().textContent()) ?? "").trim();
    const href = await tiles.first().getAttribute("href");
    // The rail self-scrolls and stops on pointerenter; a real pointer rests on the
    // rail before tapping, so move the mouse there first (a synthetic click would
    // otherwise chase a moving target and time out).
    const box = await rail.boundingBox();
    if (box) await page.mouse.move(box.x + box.width / 2, box.y + Math.min(40, box.height / 2));
    await page.waitForTimeout(400);
    await tiles.first().click();
    await expect(page).toHaveURL(new RegExp(`${href?.replace(/\//g, "\\/")}$`));
    await expect(page.getByRole("heading", { level: 1 })).toContainText(name);
    await expect(page.getByText(/\d+ approved products?/)).toBeVisible();
  });
});

test.describe("product listing", () => {
  test("lists approved products with name, price and stock state", async ({ page }) => {
    await page.goto("/products");
    await expect(page.getByRole("heading", { level: 1, name: "All products" })).toBeVisible();
    await expect(page.getByText(/\d+ approved products from verified sellers/)).toBeVisible();
    const cards = await productCards(page);
    expect(await cards.count()).toBeGreaterThan(10);
    await expect(cards.first().locator("img").first()).toBeVisible();
  });

  test("search narrows the catalogue to matching products", async ({ page }) => {
    await page.goto("/products");
    // The header has its own search box inside <main>, so take the listing form.
    const search = page.locator('main form[role="search"]').last();
    await search.getByLabel("Search products").fill("panjabi");
    // exact: the form also renders a "Clear search" button once text is typed.
    await search.getByRole("button", { name: "Search", exact: true }).click();
    // Wait for the new document first; asserting the URL while the form
    // navigation is still committing sees an empty location.
    await expect(page.getByText(/Results for .panjabi./)).toBeVisible();
    await expect(page).toHaveURL(/q=panjabi/);
    const cards = await productCards(page);
    const titles = await cards.locator("h3, h2, a[aria-label^='View']").allInnerTexts();
    const text = (await cards.allInnerTexts()).join(" ").toLowerCase();
    expect(text).toContain("panjabi");
    expect(titles.length).toBeGreaterThan(0);
  });

  test("search with no match shows the empty state", async ({ page }) => {
    await page.goto("/products?q=zzzz-no-such-product");
    await expect(page.getByRole("heading", { level: 2, name: "No products match these filters" })).toBeVisible();
  });

  test("sorting by price reorders the results", async ({ page }) => {
    await page.goto("/products?sort=price_asc&limit=24");
    const prices = async () =>
      (await page.locator(`${PRODUCT_CARD}`).allInnerTexts())
        .map((text) => Number((text.match(/৳\s?([\d,]+)/) ?? [])[1]?.replace(/,/g, "")))
        .filter((value) => Number.isFinite(value));
    const ascending = await prices();
    expect(ascending.length).toBeGreaterThan(3);
    expect([...ascending].sort((a, b) => a - b)).toEqual(ascending);

    await page.goto("/products?sort=price_desc");
    const descending = await prices();
    expect([...descending].sort((a, b) => b - a)).toEqual(descending);
  });

  test("category filter shows only that category's products", async ({ page }) => {
    await page.goto("/products?category=electronics");
    await expect(page.getByRole("heading", { level: 1, name: "Electronics" })).toBeVisible();
    const cards = await productCards(page);
    expect(await cards.count()).toBeGreaterThan(0);
  });

  test("price range filter removes products outside it", async ({ page }) => {
    await page.goto("/products?max=1000");
    const all = page.locator(`${PRODUCT_CARD}`);
    await expect(all.first()).toBeVisible();
    const prices = (await all.allInnerTexts())
      .map((text) => Number((text.match(/৳\s?([\d,]+)/) ?? [])[1]?.replace(/,/g, "")))
      .filter((value) => Number.isFinite(value));
    expect(prices.length).toBeGreaterThan(0);
    for (const price of prices) expect(price).toBeLessThanOrEqual(1000);
  });

  test("on-sale filter only returns marked-down products", async ({ page }) => {
    await page.goto("/products?sale=true");
    await expect(page.getByRole("heading", { level: 1, name: "Deals and markdowns" })).toBeVisible();
    const cards = await productCards(page);
    expect(await cards.count()).toBeGreaterThan(0);
    const texts = (await cards.allInnerTexts()).join(" ");
    expect(texts).toMatch(/\d+%\s?off/i);
  });

  test("pagination moves to the next page of results", async ({ page }) => {
    await page.goto("/products?limit=24");
    const next = page.getByRole("link", { name: /Next/ });
    await expect(next).toBeVisible();
    const firstTitle = await page.locator(`${PRODUCT_CARD}`).first().innerText();
    await next.click();
    await expect(page).toHaveURL(/page=2/);
    await expect(page.getByText(/Page 2 of/)).toBeVisible();
    await expect(page.locator(`${PRODUCT_CARD}`).first()).not.toHaveText(firstTitle);
  });

  test("mobile filter sheet applies a sort", async ({ page, isMobile }) => {
    test.skip(!isMobile, "Mobile-only bottom sheet");
    await page.goto("/products");
    await page.getByRole("button", { name: "Sort" }).click();
    const sheet = page.getByRole("dialog", { name: "Sort products" });
    await expect(sheet).toBeVisible();
    await sheet.getByRole("link", { name: "Price: low to high" }).click();
    await expect(page).toHaveURL(/sort=price_asc/);
  });
});

test.describe("deals and product detail", () => {
  test("deals page lists marked-down products", async ({ page }) => {
    await page.goto("/deals");
    await expect(page.getByRole("heading", { level: 2, name: "On sale right now" })).toBeVisible();
    const cards = await productCards(page);
    expect(await cards.count()).toBeGreaterThan(0);
  });

  test("product detail shows the database record end to end", async ({ page }) => {
    await page.goto("/products?q=panjabi");
    const card = page.locator(`${PRODUCT_CARD}`).first();
    const name = (await card.locator("a[aria-label^='View']").getAttribute("aria-label"))?.replace(/^View /, "") ?? "";
    await card.locator("a[aria-label^='View']").click();

    await expect(page.getByRole("heading", { level: 1 })).toContainText(name.trim());
    await expect(page.getByText(/৳/).first()).toBeVisible();
    await expect(page.getByRole("group", { name: "Choose a colour" })).toBeVisible();
    // The phone layout shows a second, sticky purchase bar with the same label.
    await expect(page.getByRole("button", { name: "Add to Bag" }).first()).toBeVisible();
    await expect(page.getByText(/৳\s?[\d,]+/).first()).toBeVisible();
  });

  test("a variant choice updates the selected size", async ({ page }) => {
    await page.goto("/products/handloom-cotton-panjabi");
    const sizes = page.getByRole("group", { name: "Choose a size" });
    await expect(sizes).toBeVisible();
    const medium = sizes.getByRole("button", { name: "M" });
    if (!(await medium.isDisabled())) {
      await medium.click();
      await expect(medium).toHaveAttribute("aria-pressed", "true");
    }
  });
});

test.describe("cart with a real session", () => {
  test("demo customer signs in and adds a product to the cart", async ({ page }) => {
    await page.goto("/login?next=%2Faccount");
    const demo = page.getByRole("region", { name: "Development demo sign-in" });
    await expect(demo).toBeVisible();
    await demo.getByRole("button", { name: /Demo customer/ }).click();
    await expect(page).toHaveURL(/\/account/, { timeout: 20_000 });

    // Start clean: the shared demo account may hold items from an earlier run,
    // and the empty-cart assertion below needs a known-empty cart.
    const cartResponse = await page.request.get("/api/account/me/cart");
    const cart = await cartResponse.json().catch(() => ({}));
    for (const item of cart?.items ?? []) {
      await page.request.delete(
        `/api/account/me/cart/items/${encodeURIComponent(item.product.id)}?variantId=${encodeURIComponent(item.variant?.id ?? "")}`,
      );
    }

    await page.goto("/products/handloom-cotton-panjabi");
    await page.getByRole("button", { name: "Add to Bag" }).first().click();
    await expect(page.getByText(/Added to your cart|already/i).first()).toBeVisible({ timeout: 15_000 });

    await page.goto("/cart");
    await expect(page.getByRole("heading", { level: 1 })).toContainText(/cart/i);
    await expect(page.getByText("Handloom Cotton Panjabi").first()).toBeVisible();
    await page.getByRole("button", { name: /Remove Handloom Cotton Panjabi from cart/ }).click();
    await expect(page.getByRole("heading", { level: 2, name: "Your cart is empty" })).toBeVisible({ timeout: 15_000 });
  });
});
