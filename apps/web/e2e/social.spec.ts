import { expect, test } from "@playwright/test";

/**
 * ANAN Social end-to-end coverage.
 *
 * The demo seed (`prisma/seed-social.ts`) is the only source of the content
 * asserted here: five creators, twelve published posts, five active stories.
 * The suite checks the parts that broke most often — the theme switch, the
 * responsive shell, dark surfaces and the comment sheet — against a real
 * browser rather than a component snapshot.
 */

const scope = ".social-scope";

test.describe("social feed", () => {
  test("renders creators and posts from the database", async ({ page }) => {
    await page.goto("/social");
    await expect(page.getByRole("link", { name: "ANAN Social home" })).toBeVisible();
    await expect(page.getByRole("button", { name: /For you/ })).toBeVisible();

    const seeded = page.locator("article").filter({ hasText: "Jamdani season is here" });
    await expect(seeded).toBeVisible();
    await expect(seeded.locator("img").first()).toHaveAttribute("src", /images\.unsplash\.com/);
    await expect(seeded.getByText("Ayesha Rahman")).toBeVisible();
  });

  test("a signed-out like explains why it cannot be saved", async ({ page }) => {
    await page.goto("/social");
    const post = page.locator("article").filter({ hasText: "Jamdani season is here" });
    await expect(post).toBeVisible();
    await post.getByRole("button", { name: "Like post" }).click();
    await expect(post.getByText("Sign in to like posts.")).toBeVisible();
  });

  test("the comment sheet locks the page and closes with Escape", async ({ page }) => {
    await page.goto("/social");
    const post = page.locator("article").filter({ hasText: "Jamdani season is here" });
    await expect(post).toBeVisible();
    await post.getByRole("button", { name: "Open comments" }).click();

    const sheet = page.getByRole("dialog", { name: "Comments" });
    await expect(sheet).toBeVisible();
    await expect(sheet.getByText("The drape is perfect")).toBeVisible();
    expect(await page.evaluate(() => document.body.style.overflow)).toBe("hidden");

    await page.keyboard.press("Escape");
    await expect(sheet).toBeHidden();
    expect(await page.evaluate(() => document.body.style.overflow)).not.toBe("hidden");
  });
});

test.describe("social appearance", () => {
  test("the appearance menu switches to a real dark theme and persists", async ({ page }) => {
    await page.goto("/social");
    const socialScope = page.locator(scope).first();

    await page.getByRole("button", { name: /^Appearance:/ }).click();
    const menu = page.getByRole("menu", { name: "Appearance" });
    await expect(menu).toBeVisible();
    await expect(menu.getByRole("menuitemradio")).toHaveCount(3);

    await menu.getByRole("menuitemradio", { name: /Dark/ }).click();
    await expect(socialScope).toHaveClass(/dark/);
    expect(await page.evaluate(() => document.documentElement.dataset.socialTheme)).toBe("dark");
    expect(await page.evaluate(() => document.body.classList.contains("social-dark-body"))).toBe(true);

    // The header and page canvas must actually paint dark, not just carry a class.
    const header = page.locator("header").first();
    const headerBackground = await header.evaluate((element) => getComputedStyle(element).backgroundColor);
    expect(headerBackground).not.toBe("rgb(255, 255, 255)");
    const cardBackground = await page
      .locator("article")
      .first()
      .evaluate((element) => getComputedStyle(element).backgroundColor);
    expect(cardBackground).not.toBe("rgb(255, 255, 255)");

    await page.reload();
    await expect(page.locator(scope).first()).toHaveClass(/dark/);
    expect(await page.evaluate(() => document.documentElement.dataset.socialTheme)).toBe("dark");
  });

  test("light mode restores white surfaces", async ({ page }) => {
    await page.goto("/social");
    await page.getByRole("button", { name: /^Appearance:/ }).click();
    await page.getByRole("menuitemradio", { name: /Light/ }).click();
    await expect(page.locator(scope).first()).not.toHaveClass(/dark/);
    const headerBackground = await page
      .locator("header")
      .first()
      .evaluate((element) => getComputedStyle(element).backgroundColor);
    expect(headerBackground).not.toBe("rgb(15, 16, 20)");
  });

  test("leaving Social removes the document dark hints", async ({ page }) => {
    // The storefront link is hidden on phones, so this journey is desktop-only.
    test.skip((page.viewportSize()?.width ?? 0) < 640, "Shop link is hidden on phones");
    await page.goto("/social");
    await page.getByRole("button", { name: /^Appearance:/ }).click();
    await page.getByRole("menuitemradio", { name: /Dark/ }).click();
    await expect(page.locator(scope).first()).toHaveClass(/dark/);

    await page.getByRole("link", { name: /Shop/ }).click();
    await page.waitForURL(/\/products/);
    expect(await page.evaluate(() => document.documentElement.dataset.socialTheme ?? null)).toBeNull();
    expect(await page.evaluate(() => document.body.classList.contains("social-dark-body"))).toBe(false);
  });
});

test.describe("social discovery", () => {
  test("explore shows the ranked grid with real media", async ({ page }) => {
    await page.goto("/social/explore");
    await expect(page.getByRole("heading", { name: "Explore" })).toBeVisible();
    const tiles = page.locator('a[href^="/social/p/"]');
    await expect(tiles.first()).toBeVisible();
    expect(await tiles.count()).toBeGreaterThanOrEqual(9);
    await expect(tiles.first().locator("img, video")).toBeVisible();
  });

  test("a grid tile opens the post detail page", async ({ page }) => {
    await page.goto("/social/explore");
    const tile = page.locator('a[href^="/social/p/"]').first();
    const href = await tile.getAttribute("href");
    await tile.click();
    await expect(page).toHaveURL(new RegExp(`${href?.replace(/[/\\]/g, "\\$&")}$`));
    await expect(page.locator("article, main").first()).toBeVisible();
  });

  test("reels play published videos and open the comment sheet", async ({ page }) => {
    await page.goto("/social/reels");
    const reel = page.locator('section[aria-label^="Reel"], article[aria-label^="Reel"]').first();
    await expect(reel).toBeVisible();
    expect(await page.locator("video").count()).toBeGreaterThanOrEqual(2);

    await reel.getByRole("button", { name: "Comments" }).click();
    const sheet = page.getByRole("dialog", { name: "Comments" });
    await expect(sheet).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(sheet).toBeHidden();
  });

  test("creator profiles render from the seeded profile", async ({ page }) => {
    await page.goto("/social/creators/ayesha.styles");
    await expect(page.getByRole("heading", { name: /Ayesha Rahman/ })).toBeVisible();
    await expect(page.getByText("@ayesha.styles")).toBeVisible();
    for (const label of ["Posts", "Followers", "Reach"]) {
      await expect(page.getByText(label, { exact: true }).first()).toBeVisible();
    }
    const posts = page.locator('a[href^="/social/p/"]');
    expect(await posts.count()).toBeGreaterThanOrEqual(2);
  });

  test("search finds seeded creators and hashtags", async ({ page }) => {
    await page.goto("/social/search");
    const input = page.getByPlaceholder(/Search creators/);
    await input.fill("jamdani");
    await expect(page.getByRole("heading", { level: 2, name: "Posts" })).toBeVisible();
    await expect(page.locator("article").first()).toBeVisible();
  });

  test("signed-out saved and notifications explain the sign-in requirement", async ({ page }) => {
    await page.goto("/social/saved");
    await expect(page.getByRole("heading", { name: "Saved" })).toBeVisible();
    await expect(page.getByRole("link", { name: "Sign in" })).toBeVisible();
    await expect(page.getByText(/Please sign in to continue|Sign in to view saved posts|Nothing saved yet/)).toBeVisible();

    await page.goto("/social/notifications");
    await expect(page.getByRole("heading", { name: "Notifications" })).toBeVisible();
    await expect(page.getByRole("link", { name: "Sign in" })).toBeVisible();
  });
});

test.describe("social responsive shell", () => {
  test.use({ viewport: { width: 834, height: 1112 } });

  test("tablet shows the icon rail and hides the phone tab bar", async ({ page }) => {
    await page.goto("/social");
    const rail = page.locator(".social-rail");
    await expect(rail).toBeVisible();
    await expect(page.locator(".social-bottom-nav")).toBeHidden();
    await expect(page.locator(".social-header")).toBeHidden();
    await expect(rail.getByRole("link", { name: "Create" })).toBeVisible();
    await expect(rail.getByRole("link", { name: "Profile", exact: true })).toBeVisible();
    // Tablet rail is icon-only: labels stay in the accessibility tree but not on screen.
    await expect(page.locator(".social-rail-label").first()).toBeHidden();
  });

  test("tablet layouts leave no horizontal overflow", async ({ page }) => {
    await page.goto("/social/explore");
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(overflow).toBeLessThanOrEqual(1);
  });
});

test.describe("social identity", () => {
  test("every account has a profile: the old creator studio redirects there", async ({ page }) => {
    await page.goto("/social/creator");
    await page.waitForURL(/\/social\/me$/);
    await expect(page.getByRole("heading", { name: "Your creator profile" })).toBeVisible();
    await expect(page.getByText(/Every ANAN account is a creator/)).toBeVisible();
  });

  test("the rail has no separate creator studio entry", async ({ page }) => {
    await page.goto("/social");
    await expect(page.locator(".social-rail").getByRole("link", { name: "Creator Studio" })).toHaveCount(0);
  });
});

test.describe("social desktop shell", () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  test("desktop shows the labelled sidebar and the feed right rail", async ({ page }) => {
    await page.goto("/social");
    const rail = page.locator(".social-rail");
    await expect(rail).toBeVisible();
    await expect(page.locator(".social-rail-label").first()).toBeVisible();
    await expect(rail.getByRole("link", { name: "Home", exact: true })).toBeVisible();
    await expect(rail.getByRole("link", { name: "Search", exact: true })).toBeVisible();
    await expect(page.locator(".social-header")).toBeHidden();
    await expect(page.getByText("Shop the feed")).toBeVisible();
  });
});

test.describe("social phone shell", () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

  test("phone shows five bottom tabs with a central create button", async ({ page }) => {
    await page.goto("/social");
    const tabs = page.locator(".social-bottom-nav");
    await expect(tabs).toBeVisible();
    await expect(page.locator(".social-rail")).toBeHidden();
    await expect(page.getByRole("link", { name: "ANAN Social home" })).toBeVisible();
    await expect(page.getByRole("button", { name: /^Appearance:/ })).toBeVisible();
    for (const label of ["Home", "Explore", "Create", "Reels", "Profile"]) {
      await expect(tabs.getByRole("link", { name: label })).toBeVisible();
    }

    // Nothing may overflow the viewport horizontally.
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(overflow).toBeLessThanOrEqual(1);
  });

  test("the create tab opens the shoppable composer or its sign-in gate", async ({ page }) => {
    await page.goto("/social/create");
    await expect(page.getByRole("heading", { name: "Create", exact: true })).toBeVisible();
    await expect(page.locator(".social-bottom-nav")).toBeVisible();
    // Signed-out browsers see the gate instead of a broken form.
    const gate = page.getByRole("heading", { name: /Sign in to create|Create your creator profile/ });
    const modes = page.getByRole("button", { name: /^Post/ });
    await expect(gate.or(modes).first()).toBeVisible();
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(overflow).toBeLessThanOrEqual(1);
  });
});
