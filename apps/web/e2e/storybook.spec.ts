import { test, expect } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
const storybook = process.env.STORYBOOK_URL;
test.describe("component accessibility", () => {
  test.skip(!storybook, "Set STORYBOOK_URL to a running Storybook server.");
  for (const story of ["missing-data", "yes-with-conditions", "no"]) {
    test(`${story} passes WCAG accessibility checks`, async ({ page }) => {
      await page.goto(
        `${storybook}/iframe.html?id=ask-answercard--${story}&viewMode=story`,
      );
      await expect(page.locator("article")).toBeVisible();
      const result = await new AxeBuilder({ page })
        .withTags(["wcag2a", "wcag2aa", "wcag21aa"])
        .analyze();
      expect(result.violations).toEqual([]);
    });
  }
});
