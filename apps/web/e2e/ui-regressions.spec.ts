import { test, expect, type Page } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import type { Bootstrap } from "../src/lib/contracts/models";

test.use({ trace: "off", video: "off", screenshot: "off" });
async function login(page: Page) {
  await page.goto("/login");
  await page.getByLabel("Email", { exact: true }).fill("admin@context.local");
  await page
    .getByLabel("Password", { exact: true })
    .fill(process.env.E2E_PASSWORD!);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page).toHaveURL(/\/contexts$/);
}

test.describe("UI usability regressions", () => {
  test.skip(!process.env.E2E_PASSWORD, "Use the local credential wrapper.");

  test("password visibility, sticky navigation and a short mobile drawer remain usable", async ({
    page,
  }) => {
    await page.goto("/login");
    const password = page.getByLabel("Password", { exact: true });
    await expect(password).toHaveAttribute("type", "password");
    await page.getByRole("button", { name: "Show password" }).click();
    await expect(password).toHaveAttribute("type", "text");
    await page.getByRole("button", { name: "Hide password" }).click();
    await expect(password).toHaveAttribute("type", "password");
    await login(page);
    await page.goto("/contexts?state=all");
    const live = page.locator('a[href="/contexts?state=live"]').first();
    await live.focus();
    await expect(
      page.getByRole("link", { name: "View all", exact: true }),
    ).toBeVisible();
    await live.press("Escape");
    await expect(
      page.getByRole("link", { name: "View all", exact: true }),
    ).toHaveCount(0);
    await page.evaluate(() => window.scrollTo(0, 600));
    await expect
      .poll(
        async () =>
          (
            await page
              .getByRole("navigation", { name: "Breadcrumb" })
              .boundingBox()
          )?.y,
      )
      .toBeGreaterThanOrEqual(0);
    await expect
      .poll(
        async () =>
          (
            await page
              .getByRole("navigation", { name: "Breadcrumb" })
              .boundingBox()
          )?.y,
      )
      .toBeLessThan(56);
    await page.setViewportSize({ width: 375, height: 400 });
    await page.getByRole("button", { name: "Open menu" }).click();
    const drawer = page.getByRole("dialog", { name: "Context Studio" });
    await expect(
      drawer.getByRole("link", { name: "Contexts", exact: true }),
    ).toHaveAttribute("aria-current", "page");
    await drawer
      .getByRole("button", { name: "Sign out", exact: true })
      .scrollIntoViewIfNeeded();
    await expect(
      drawer.getByRole("button", { name: "Sign out", exact: true }),
    ).toBeInViewport();
    await page.keyboard.press("Escape");
    await expect(drawer).not.toBeVisible();
    await expect(page.getByRole("button", { name: "Open menu" })).toBeFocused();
  });

  test("catalog filters preserve fast typing and Knowledge status cards change the collection", async ({
    page,
  }) => {
    await login(page);
    const search = page.getByLabel("Search Contexts", { exact: true });
    await search.pressSequentially("Work from abroad", { delay: 5 });
    await page.getByLabel("State", { exact: true }).selectOption("all");
    await search.press("Enter");
    await expect(page).toHaveURL(/q=Work\+from\+abroad/);
    await page.reload();
    await expect(
      page.getByLabel("Search Contexts", { exact: true }),
    ).toHaveValue("Work from abroad");
    const collection = page.getByRole("region", { name: "Context list" });
    await expect(
      collection.locator('a[href^="/contexts/"]').first(),
    ).toBeVisible();
    await page.goto("/knowledge");
    await page.getByRole("link", { name: /^Retired/ }).click();
    await expect(page).toHaveURL(/view=retired/);
    await expect(page.getByRole("link", { name: /^Retired/ })).toHaveAttribute(
      "aria-current",
      "true",
    );
    await page
      .getByLabel("Search knowledge", { exact: true })
      .fill("missing-review-policy");
    await page
      .getByRole("button", { name: "Apply filters", exact: true })
      .click();
    await expect(page).toHaveURL(/view=retired/);
    await expect(
      page.getByText("No Knowledge Products match", { exact: true }),
    ).toBeVisible();
    await page
      .getByRole("button", { name: "Clear filters", exact: true })
      .first()
      .click();
    await expect(page.getByRole("table")).toBeVisible();
  });

  test("structured history has readable links and URL pagination inside a phone-sized table region", async ({
    page,
  }) => {
    await login(page);
    const response = await page.request.get("/api/bootstrap");
    expect(response.ok()).toBe(true);
    const allowed = (await response.json()) as Bootstrap;
    // Use actual authorized synthetic runs so server rendering and browser data agree.
    let runId = "";
    for (
      let index = 0;
      index < Math.max(1, 21 - allowed.runs.length);
      index++
    ) {
      const run = await page.request.post("/api/contexts/ctx_wfa:run", {
        headers: { Origin: new URL(page.url()).origin },
        data: {
          employee_id: "E1042",
          inputs: {
            days: 5,
            start_date: new Date(Date.now() + 30 * 86400000)
              .toISOString()
              .slice(0, 10),
            abroad_days: 10,
            destination: "Dubai",
          },
        },
      });
      expect(run.ok()).toBe(true);
      runId = (await run.json()).run_id as string;
    }
    await expect
      .poll(async () => {
        const current = await page.request.get("/api/bootstrap");
        const data = (await current.json()) as Bootstrap;
        return (
          data.runs.some((run) => run.id === runId) && data.runs.length >= 21
        );
      })
      .toBe(true);
    const refreshed = await page.request.get("/api/bootstrap");
    const count = ((await refreshed.json()) as Bootstrap).runs.length;
    await page.setViewportSize({ width: 375, height: 812 });
    await page.goto("/runs");
    const table = page.getByRole("region", { name: "Saved runs table" });
    await expect(
      page.getByText(`1–20 of ${count} saved runs`, { exact: true }),
    ).toBeVisible();
    await expect(table.locator(`a[href$="/runs/${runId}"]`)).toContainText(
      "Structured request",
    );
    await expect(
      table.getByRole("link", { name: "", exact: true }),
    ).toHaveCount(0);
    await table.focus();
    await expect(table).toBeFocused();
    expect(
      await table.evaluate(
        (element) => element.scrollWidth > element.clientWidth,
      ),
    ).toBe(true);
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
    const pages = page.getByRole("navigation", { name: "Saved runs pages" });
    await pages.getByRole("button", { name: "Next", exact: true }).click();
    await expect(page).toHaveURL(/page=2/);
    await page.reload();
    await expect(
      page.getByText(`21–${Math.min(40, count)} of ${count} saved runs`, {
        exact: true,
      }),
    ).toBeVisible();
    await page.goto(`/runs?page=${Math.ceil(count / 20)}`);
    await expect(table.getByRole("link")).toHaveCount(count % 20 || 20);
    await expect(
      pages.getByRole("button", { name: "Next", exact: true }),
    ).toBeDisabled();
  });

  test("the multiline question composer submits from the keyboard", async ({
    page,
  }) => {
    await login(page);
    await page.goto("/ask");
    const question = page.getByLabel("Your question", { exact: true });
    await expect(question).toHaveAttribute("rows", "3");
    await question.fill(
      "Can Priya take 5 days leave from 14 Dec then work from Dubai for 10 days?",
    );
    await expect(
      page.getByRole("button", { name: "Ask", exact: true }),
    ).toBeEnabled();
    await question.press("ControlOrMeta+Enter");
    await expect(page.locator("article h2")).toContainText("Yes");
  });

  test("principal pages pass full-page WCAG checks", async ({ page }) => {
    test.setTimeout(180000);
    for (const route of [
      "/login",
      "/contexts",
      "/ask",
      "/inbox",
      "/knowledge",
      "/data",
      "/data?tab=sources",
      "/runs",
      "/settings",
      "/admin",
    ]) {
      if (route === "/contexts") await login(page);
      await page.goto(route);
      await expect(
        page.getByRole("heading", { level: 1 }).first(),
      ).toBeVisible();
      const result = await new AxeBuilder({ page })
        .exclude("nextjs-portal")
        .withTags(["wcag2a", "wcag2aa", "wcag21aa"])
        .analyze();
      expect(
        result.violations.map((item) => ({
          id: item.id,
          nodes: item.nodes.map((node) => node.target),
        })),
        route,
      ).toEqual([]);
    }
  });
});
