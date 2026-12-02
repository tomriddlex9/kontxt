import { test, expect } from "@playwright/test";
test.use({ trace: "off", video: "off", screenshot: "off" });
const password = process.env.E2E_PASSWORD;
test.describe("machine caller administration", () => {
  test.skip(!password, "Use the local credential wrapper.");
  test("registers explicit scopes, shows secrets once, rotates and disables", async ({
    page,
  }) => {
    await page.goto("/login");
    await page.getByLabel("Email", { exact: true }).fill("admin@context.local");
    await page.getByLabel("Password", { exact: true }).fill(password!);
    await page.getByRole("button", { name: "Sign in", exact: true }).click();
    await expect(page).toHaveURL(/\/contexts$/);
    await page.goto("/admin?tab=api");
    await page.getByRole("button", { name: "Register API client" }).click();
    const name = `Browser scoped app ${Date.now()}`;
    await page.getByLabel("Client name", { exact: true }).fill(name);
    await page.getByLabel("Caller type", { exact: true }).selectOption("agent");
    await page.getByLabel("Requests per second", { exact: true }).fill("5");
    await page.locator('input[type="checkbox"][value="ctx_wfa"]').check();
    await page.locator('input[type="checkbox"][value="E1042"]').check();
    await page
      .getByRole("button", { name: "Create client", exact: true })
      .click();
    const secret = page.getByRole("dialog", {
      name: "Save this client secret",
    });
    await expect(secret).toBeVisible();
    await expect(
      secret.getByLabel("Client secret", { exact: true }),
    ).toHaveAttribute("type", "password");
    await secret.getByRole("button", { name: "I've saved it" }).click();
    await expect(page.getByLabel("Client secret", { exact: true })).toHaveCount(
      0,
    );
    const row = page.getByRole("row").filter({ hasText: name });
    await expect(row).toContainText("5 requests/second");
    await row.getByRole("button", { name: "Rotate secret" }).click();
    await page.getByRole("button", { name: "Generate replacement" }).click();
    await expect(secret).toBeVisible();
    await expect(
      secret.getByLabel("Client secret", { exact: true }),
    ).toHaveAttribute("type", "password");
    await secret.getByRole("button", { name: "I've saved it" }).click();
    await row.getByRole("button", { name: "Disable", exact: true }).click();
    await expect(row).toContainText("Disabled");
    await page.reload();
    await expect(page.getByRole("row").filter({ hasText: name })).toContainText(
      "Disabled",
    );
  });
});
