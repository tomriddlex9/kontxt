import { test, expect } from "@playwright/test";
test.use({ trace: "off", video: "off", screenshot: "off" });

const email = process.env.E2E_EMAIL;
const password = process.env.E2E_PASSWORD;
test.describe("integrated Context Studio", () => {
  test.skip(
    !email || !password,
    "Set E2E_EMAIL and E2E_PASSWORD for an existing local account; all services must run.",
  );
  test.beforeEach(async ({ page }) => {
    await page.goto("/login");
    await page.getByLabel("Email", { exact: true }).fill(email!);
    await page.getByLabel("Password", { exact: true }).fill(password!);
    await page.getByRole("button", { name: "Sign in", exact: true }).click();
    await expect(page).toHaveURL(/\/(contexts|ask)$/);
  });
  test("rules produce four saved explainable outcomes", async ({ page }) => {
    const cases = [
      [
        "Can Priya take 5 days leave from 14 Dec then work from Dubai for 10 days?",
        "Yes",
      ],
      [
        "Can Rahul take 5 days leave from 14 Dec then work from Dubai for 12 days?",
        "No",
      ],
      [
        "Can Arjun take 2 days leave from 14 Dec then work from Singapore for 5 days?",
        "No",
      ],
      [
        "Can Meera take 5 days leave from 14 Dec then work from London for 8 days?",
        "Can't decide",
      ],
    ];
    for (const [question, outcome] of cases) {
      await page.goto("/ask");
      await page.getByLabel("Your question").fill(question);
      await page.getByRole("button", { name: "Ask", exact: true }).click();
      await expect(page.locator("article h2")).toContainText(outcome);
      await page.getByText("Why this answer?", { exact: true }).click();
      await expect(page.locator("article")).toContainText("Sources");
      await page.getByText("Technical trace", { exact: true }).click();
      await page.getByRole("link", { name: "Open the full run" }).click();
      await expect(
        page.getByRole("heading", { name: "Saved run" }),
      ).toBeVisible();
      await page.reload();
      await expect(page.locator("article h2")).toContainText(outcome);
    }
  });
  test("unknown saved runs do not produce invented outcomes", async ({
    page,
  }) => {
    await page.goto("/contexts/ctx_wfa/runs/run_unknown");
    await expect(
      page.getByRole("heading", { name: "This page does not exist" }),
    ).toBeVisible();
  });
});
