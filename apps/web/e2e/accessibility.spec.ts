import { test, expect } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";

/**
 * Accessibility audit for the public storefront.
 *
 * Axe checks the automated WCAG rules (missing alt text, label problems,
 * colour contrast, heading order, landmark basics). It cannot judge whether
 * text makes sense, so this is a floor, not a certificate: a pass means "no
 * automated violations", and the failure output lists each rule with the
 * element that broke it.
 */

const PAGES = [
  { name: "home", path: "/" },
  { name: "product listing", path: "/products" },
  { name: "categories", path: "/categories" },
  { name: "login", path: "/login" },
];

for (const page of PAGES) {
  test(`a11y: ${page.name} has no critical or serious violations`, async ({ page: browserPage }) => {
    await browserPage.goto(page.path, { waitUntil: "domcontentloaded" });
    await browserPage.waitForTimeout(1500);
    const results = await new AxeBuilder({ page: browserPage })
      .withTags(["wcag2a", "wcag2aa"])
      .analyze();
    const blocking = results.violations.filter(
      (violation) => violation.impact === "critical" || violation.impact === "serious",
    );
    const summary = blocking
      .map((violation) => `${violation.id} (${violation.impact}): ${violation.nodes.length} node(s), e.g. ${violation.nodes[0]?.target.join(" ")}`)
      .join("\n");
    expect(blocking, summary).toEqual([]);
  });
}

test("a11y: product page images carry alt text", async ({ page }) => {
  await page.goto("/products", { waitUntil: "domcontentloaded" });
  await page.waitForTimeout(1500);
  const firstCard = page.locator("a[href^='/products/']").first();
  await firstCard.click();
  await page.waitForTimeout(1500);
  const results = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa"]).analyze();
  const imageProblems = results.violations.filter((violation) =>
    violation.nodes.some((node) => node.target.some((target) => String(target).includes("img"))),
  );
  const summary = imageProblems.map((violation) => `${violation.id}: ${violation.nodes[0]?.target.join(" ")}`).join("\n");
  expect(imageProblems, summary).toEqual([]);
});
