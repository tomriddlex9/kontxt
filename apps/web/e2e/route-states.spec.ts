import { test, expect, type Page } from "@playwright/test";
test.use({ trace: "off", video: "off", screenshot: "off" });
async function login(page: Page, email = "admin@context.local") {
  await page.goto("/login");
  await page.getByLabel("Email", { exact: true }).fill(email);
  await page
    .getByLabel("Password", { exact: true })
    .fill(process.env.E2E_PASSWORD!);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page).toHaveURL(/\/(contexts|ask)$/);
}
test.describe("route state audit", () => {
  test.skip(!process.env.E2E_PASSWORD, "Use the local credential wrapper.");
  test("knowledge filters and Inbox tabs persist URLs and expose recoverable errors", async ({
    page,
  }) => {
    await login(page);
    await page.goto("/knowledge");
    await page
      .getByLabel("Search knowledge", { exact: true })
      .fill("NO_MATCH_FOR_ROUTE_AUDIT");
    await page
      .getByRole("button", { name: "Apply filters", exact: true })
      .click();
    await expect(page).toHaveURL(/q=NO_MATCH_FOR_ROUTE_AUDIT/);
    await expect(
      page.getByText("No Knowledge Products match", { exact: true }),
    ).toBeVisible();
    await page.reload();
    await expect(
      page.getByText("No Knowledge Products match", { exact: true }),
    ).toBeVisible();
    await page
      .getByRole("button", { name: "Clear filters", exact: true })
      .last()
      .click();
    await expect(page).toHaveURL(/\/knowledge\/?\??$/);
    await expect(page.getByRole("table")).toBeVisible();
    await page.goto("/inbox");
    await page.getByRole("tab", { name: /^Done/ }).click();
    await expect(page).toHaveURL(/group=done/);
    await page.reload();
    await expect(page.getByRole("tab", { name: /^Done/ })).toHaveAttribute(
      "aria-selected",
      "true",
    );
    await page.route("**/api/access-requests", (route) =>
      route.fulfill({
        status: 503,
        contentType: "application/json",
        body: JSON.stringify({
          code: "temporarily_unavailable",
          message: "Access requests unavailable for this check.",
        }),
      }),
    );
    await page.reload();
    await expect(
      page
        .getByRole("alert")
        .filter({ hasText: "Access requests unavailable for this check." }),
    ).toBeVisible();
    await page.unroute("**/api/access-requests");
    await page
      .getByRole("alert")
      .filter({ hasText: "Access requests unavailable for this check." })
      .getByRole("button", { name: "Retry", exact: true })
      .click();
    await expect(
      page
        .getByRole("alert")
        .filter({ hasText: "Access requests unavailable for this check." }),
    ).toHaveCount(0);
  });
  test("unknown dynamic IDs render genuine not-found pages", async ({
    page,
  }) => {
    await login(page);
    for (const route of [
      "/contexts/ctx_unknown_audit",
      "/contexts/ctx_unknown_audit/assemble",
      "/knowledge/kp_unknown_audit",
      "/data/products/dp_unknown_audit",
      "/contexts/ctx_wfa/runs/run_unknown_audit",
    ]) {
      await page.goto(route);
      await expect(
        page.getByRole("heading", {
          name: "This page does not exist",
          exact: true,
        }),
      ).toBeVisible();
    }
  });
  test("keyboard search activates a result and asker citation proof performs no policy fetch", async ({
    page,
  }) => {
    await login(page, "owner@context.local");
    await page.keyboard.press("ControlOrMeta+k");
    await page
      .getByLabel("Search pages and knowledge")
      .fill("Privilege leave eligibility");
    await page.keyboard.press("Tab");
    await page.keyboard.press("Enter");
    await expect(page).toHaveURL(/\/contexts\/ctx_pl_elig$/);
    await page.getByRole("button", { name: "Sign out", exact: true }).click();
    await expect(page).toHaveURL(/\/login$/);
    await login(page, "priya@context.local");
    await page
      .getByLabel("Your question")
      .fill(
        "Can I take 5 days leave from 14 Dec then work from Dubai for 10 days?",
      );
    await page.getByRole("button", { name: "Ask", exact: true }).click();
    await expect(page.locator("article h2")).toContainText("Yes");
    await page.getByText("Why this answer?", { exact: true }).click();
    let policyRequests = 0;
    page.on("request", (request) => {
      if (new URL(request.url()).pathname.startsWith("/api/knowledge/"))
        policyRequests++;
    });
    await page
      .getByRole("button", { name: "View cited rule", exact: true })
      .first()
      .click();
    await expect(
      page.getByRole("dialog", { name: "Recorded citation proof" }),
    ).toBeVisible();
    expect(policyRequests).toBe(0);
    await expect(page.getByRole("dialog")).toContainText(
      "does not fetch or grant access to the full policy",
    );
    await page
      .getByRole("button", { name: "Close proof", exact: true })
      .click();
  });
});
