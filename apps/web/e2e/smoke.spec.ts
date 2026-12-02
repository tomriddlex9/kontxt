import { test, expect } from "@playwright/test";
test.use({ trace: "off", video: "off", screenshot: "off" });
test("standard URL supports sign-in and a normal policy question", async ({
  page,
}) => {
  test.skip(!process.env.E2E_PASSWORD, "Use the local credential wrapper.");
  await page.goto("/login");
  await page.getByLabel("Email", { exact: true }).fill("admin@context.local");
  await page
    .getByLabel("Password", { exact: true })
    .fill(process.env.E2E_PASSWORD!);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page).toHaveURL(/\/contexts$/);
  await page.goto("/ask");
  await page
    .getByLabel("Your question")
    .fill(
      "Can Priya take 5 days leave from 14 Dec then work from Dubai for 10 days?",
    );
  await page.getByRole("button", { name: "Ask", exact: true }).click();
  await expect(page.locator("article h2")).toContainText("Yes");
});
