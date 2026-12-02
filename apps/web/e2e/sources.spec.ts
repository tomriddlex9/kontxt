import { test, expect } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { SourceConnectionV2Schema } from "../src/lib/contracts/schemas";
test.use({ trace: "off", video: "off", screenshot: "off" });
const password = process.env.E2E_PASSWORD;
test.describe("source metadata registration", () => {
  test.skip(!password, "Use the local credential wrapper.");
  test("registers scoped metadata, keeps verification unclaimed and persists disabling", async ({
    page,
  }) => {
    await page.goto("/login");
    await page.getByLabel("Email", { exact: true }).fill("admin@context.local");
    await page.getByLabel("Password", { exact: true }).fill(password!);
    await page.getByRole("button", { name: "Sign in", exact: true }).click();
    await expect(page).toHaveURL(/\/contexts$/);
    await page.goto("/data?tab=sources");
    await page.getByRole("button", { name: "Add source", exact: true }).click();
    const dialog = page.getByRole("dialog", {
      name: "Add source",
      exact: true,
    });
    const name = `Browser source ${Date.now()}`;
    await dialog.getByLabel("Source name", { exact: true }).fill(name);
    await dialog
      .getByLabel("Source type", { exact: true })
      .selectOption("databricks");
    await expect(
      dialog.locator('input[type="password"],input[type="file"]'),
    ).toHaveCount(0);
    const modalA11y = await new AxeBuilder({ page })
      .include('[role="dialog"]')
      .withTags(["wcag2a", "wcag2aa", "wcag21aa"])
      .analyze();
    expect(
      modalA11y.violations.map((item) => ({
        id: item.id,
        targets: item.nodes.map((node) => node.target),
      })),
    ).toEqual([]);
    const response = page.waitForResponse(
      (response) =>
        new URL(response.url()).pathname === "/api/v2/sources" &&
        response.request().method() === "POST",
    );
    await dialog
      .getByRole("button", { name: "Register source", exact: true })
      .click();
    const registered = await response;
    expect(registered.ok()).toBe(true);
    const sourceId = SourceConnectionV2Schema.parse(await registered.json()).id;
    try {
      await expect(dialog).not.toBeVisible();
      await expect(page).toHaveURL(/tab=sources.*source=/);
      const details = page
        .getByRole("heading", { name, exact: true })
        .locator("..")
        .locator("..")
        .locator("..");
      await expect(details).toContainText("Live provider verification");
      await expect(details).toContainText("Not run");
      await expect(details).toContainText("Connector setup is planned");
      // Audit the settled page after its success notification has disappeared.
      await expect(
        page.getByText("Source metadata registered", { exact: true }),
      ).toBeHidden();
      const pageA11y = await new AxeBuilder({ page })
        .exclude("nextjs-portal")
        .withTags(["wcag2a", "wcag2aa", "wcag21aa"])
        .analyze();
      expect(
        pageA11y.violations.map((item) => ({
          id: item.id,
          targets: item.nodes.map((node) => node.target),
        })),
      ).toEqual([]);
      await page
        .getByRole("button", { name: "Disable source", exact: true })
        .click();
      await expect(details).toContainText("Disabled");
      await page.reload();
      await expect(details).toContainText("Disabled");
      await expect(
        page.getByRole("button", { name: "Disable source", exact: true }),
      ).toHaveCount(0);
    } finally {
      // Only disable this test's disposable source, even if a later assertion fails.
      const cleanup = await page.request.post(
        `/api/v2/sources/${sourceId}:disable`,
        { data: {}, headers: { origin: new URL(page.url()).origin } },
      );
      expect(cleanup.ok()).toBe(true);
    }
  });
});
