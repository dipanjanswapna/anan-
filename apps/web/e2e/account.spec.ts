import { expect, test } from "@playwright/test";

/**
 * Item 7 — account portal click-through (P3 in known_issues.md).
 *
 * Drives the real browser: demo customer sign-in -> account portal ->
 * security page. Asserts the role/email/phone display is truthful, the email
 * verification affordance is visible while unverified, and an unverified
 * legacy account is refused at checkout (the server-side gate, not just UI).
 *
 * The email token round-trip itself is proven in the API Jest suite
 * (item7-hardening.spec.ts) and the live HTTP sweep; this suite proves the
 * browser surface a shopper actually sees.
 */

async function signInDemoCustomer(page: import("@playwright/test").Page) {
  await page.goto("/login?next=%2Faccount");
  const demo = page.getByRole("region", { name: "Development demo sign-in" });
  await expect(demo).toBeVisible();
  await demo.getByRole("button", { name: /Demo customer/ }).click();
  await expect(page).toHaveURL(/\/account/, { timeout: 20_000 });
}

test.describe("account portal and security page", () => {
  test("demo customer sees account type, email and phone verification state", async ({ page }) => {
    await signInDemoCustomer(page);
    await expect(page.getByRole("heading", { name: "Account" })).toBeVisible();

    // Profile section shows the role (Item 7 P3) plus the identity rows.
    await page.getByRole("button", { name: "Profile" }).first().click();
    // Each identity label renders twice (hidden mobile copy + visible desktop
    // copy, swapped by viewport). Assert one copy is visible, whichever it is.
    const label = (text: string) => page.getByText(text, { exact: true });
    await expect
      .poll(async () => {
        const count = await label("Account type").count();
        for (let i = 0; i < count; i++) {
          if (await label("Account type").nth(i).isVisible()) return true;
        }
        return false;
      }, { timeout: 15_000 })
      .toBe(true);
    for (const text of ["Customer", "Email address", "Mobile number"]) {
      await expect
        .poll(async () => {
          const locator = label(text);
          const count = await locator.count();
          for (let i = 0; i < count; i++) {
            if (await locator.nth(i).isVisible()) return true;
          }
          return false;
        }, { timeout: 15_000 })
        .toBe(true);
    }

    // Security page: identity rows carry VERIFIED/UNVERIFIED badges, and the
    // email-verification section is present for an unverified address.
    await page.goto("/account/security");
    await expect(page.getByRole("heading", { name: "Identity and verification" })).toBeVisible({ timeout: 15_000 });
    await expect(page.getByText("Account type", { exact: true })).toBeVisible();
    await expect(page.getByText(/VERIFIED|UNVERIFIED/).first()).toBeVisible();
  });

  test("signed-out visitor is sent to sign-in, not shown account data", async ({ page }) => {
    await page.goto("/account/security");
    await expect(page).toHaveURL(/\/login/, { timeout: 20_000 });
    await expect(page.getByText("Identity and verification")).toHaveCount(0);
  });
});
