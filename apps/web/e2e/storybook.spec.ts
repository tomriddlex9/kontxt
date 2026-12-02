import { test, expect } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
test.use({ trace: "retain-on-failure" });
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

test.describe("area accessibility", () => {
  test.skip(!storybook, "Set STORYBOOK_URL to a running Storybook server.");
  for (const id of [
    "assembly-steps--describe",
    "assembly-steps--knowledge",
    "assembly-steps--mappings",
    "assembly-steps--precedence",
    "assembly-steps--examples",
    "assembly-steps--publish-blocked",
    "context-state--needs-attention",
    "shared-errorstate--permission-denied",
    "admin-healthmetrics--no-samples",
    "admin-healthmetrics--recorded-samples",
    "admin-clientform--new-client",
    "admin-clientform--scoped-agent",
    "admin-onetimesecret--masked",
    "data-sources-registry--registered",
    "data-sources-registry--loading",
    "data-sources-registry--empty",
    "data-sources-registry--error",
    "data-sources-registry--permission-denied",
    "data-sources-registry--every-status",
    "data-sources-detail--not-configured",
    "data-sources-detail--local-only",
    "data-sources-detail--needs-attention",
    "data-sources-registration--default",
    "data-sources-registration--no-owner",
  ]) {
    test(`${id} passes WCAG checks`, async ({ page }) => {
      await page.goto(`${storybook}/iframe.html?id=${id}&viewMode=story`);
      if (
        id === "admin-onetimesecret--masked" ||
        id.startsWith("data-sources-registration")
      )
        await expect(page.getByRole("dialog")).toBeVisible();
      else if (id === "data-sources-registry--loading")
        await expect(
          page.getByRole("status", { name: "Loading sources" }),
        ).toBeVisible();
      else await expect(page.locator("#storybook-root")).not.toBeEmpty();
      const result = await new AxeBuilder({ page })
        .include(
          id === "admin-onetimesecret--masked" ||
            id.startsWith("data-sources-registration")
            ? '[role="dialog"]'
            : "#storybook-root",
        )
        .withTags(["wcag2a", "wcag2aa", "wcag21aa"])
        .analyze();
      expect(result.violations).toEqual([]);
    });
  }
});

test("mapping table supports Enter selection and A/R review without a pointer", async ({
  page,
}) => {
  test.skip(!storybook, "Set STORYBOOK_URL to a running Storybook server.");
  await page.goto(
    `${storybook}/iframe.html?id=assembly-steps--mappings&viewMode=story`,
  );
  const summary = page.getByText("Edit mappings as a table", { exact: true });
  await summary.focus();
  await page.keyboard.press("Enter");
  const term = page.getByRole("button", {
    name: "Select mapping for Employee service tenure",
    exact: true,
  });
  await term.focus();
  await page.keyboard.press("Enter");
  const row = page.getByRole("row").filter({ has: term });
  await expect(row).toContainText("suggested");
  await page.keyboard.press("a");
  await expect(row).toContainText("confirmed");
  await page.keyboard.press("r");
  await expect(row).toContainText("unmapped");
  await expect(row.getByRole("combobox")).toHaveValue("none");
});
