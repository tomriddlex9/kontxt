import { test, expect, type Page } from "@playwright/test";
const password = process.env.E2E_PASSWORD;
test.use({ trace: "off", video: "off", screenshot: "off" });
async function signIn(page: Page, email: string) {
  await page.goto("/login");
  await page.getByLabel("Email", { exact: true }).fill(email);
  await page.getByLabel("Password", { exact: true }).fill(password!);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page).toHaveURL(/\/(contexts|ask)$/);
}
test.describe("application screens and isolation", () => {
  test.skip(!password, "Set the local E2E credential.");
  test("all principal screens load through real service contracts", async ({
    page,
  }) => {
    await signIn(page, "admin@context.local");
    for (const [route, title] of [
      ["/ask", "Ask about your policies"],
      ["/contexts", "Contexts"],
      ["/inbox", "Inbox"],
      ["/knowledge", "Knowledge"],
      ["/data", "Data and glossary"],
      ["/runs", "Run history"],
      ["/settings", "Configuration"],
      ["/admin", "Admin"],
      ["/audit", "Access and audit"],
    ]) {
      await page.goto(route);
      await expect(
        page.getByRole("heading", { name: title, exact: true, level: 1 }),
      ).toBeVisible();
      await expect(
        page.getByText("Local synthetic data", { exact: true }),
      ).toBeVisible();
    }
    await page.goto("/contexts/ctx_wfa");
    await expect(
      page.getByRole("heading", {
        name: "Work from abroad after leave",
        level: 1,
      }),
    ).toBeVisible();
    await page.goto("/data/products/dp_hris");
    await expect(page.getByRole("table")).toBeVisible();
    await page.goto("/knowledge/kp_remote_002?v=1.3");
    await expect(
      page.getByRole("heading", { name: "Remote Work Policy", level: 1 }),
    ).toBeVisible();
  });
  test("asker permissions, cookies and mutation origins are enforced", async ({
    page,
    context,
  }) => {
    await signIn(page, "priya@context.local");
    const cookies = await context.cookies();
    const session = cookies.find((cookie) => cookie.name === "cs_session");
    expect(session?.httpOnly).toBe(true);
    expect(session?.sameSite).toBe("Lax");
    expect(await page.evaluate(() => document.cookie)).not.toContain(
      "cs_session",
    );
    const me = await page.request.get("/api/auth/me");
    expect(await me.json()).not.toHaveProperty("access_token");
    expect(
      (
        await page.request.post("/api/auth/preview", {
          data: { employeeId: "E1042" },
        })
      ).status(),
    ).toBe(403);
    expect(
      (
        await page.request.post("/api/contexts", {
          headers: { Origin: "https://untrusted.example" },
          data: { name: "Forbidden" },
        })
      ).status(),
    ).toBe(403);
    await page.goto("/contexts");
    await expect(
      page.getByRole("heading", { name: "Access required" }),
    ).toBeVisible();
    await page.goto("/ask");
    await page
      .getByLabel("Your question")
      .fill("Can Rahul take 5 days leave from 14 Dec?");
    await page.getByRole("button", { name: "Ask", exact: true }).click();
    await expect(
      page.getByRole("alert").filter({ has: page.locator("p") }),
    ).toBeVisible();
    await expect(page.locator("article")).toHaveCount(0);
  });
  test("mobile navigation and keyboard search remain within the viewport", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 375, height: 812 });
    await signIn(page, "owner@context.local");
    await page.getByRole("button", { name: "Open menu" }).click();
    await page.getByRole("button", { name: "Close menu" }).click();
    await page.keyboard.press("ControlOrMeta+k");
    await expect(page.getByRole("dialog")).toBeVisible();
    await page.getByLabel("Search pages and knowledge").fill("abroad");
    await expect(
      page.getByRole("dialog").locator('a[href="/contexts/ctx_wfa"]'),
    ).toBeVisible();
    await page.keyboard.press("Escape");
    for (const route of [
      "/ask",
      "/contexts",
      "/contexts/ctx_wfa",
      "/contexts/ctx_wfa/assemble",
      "/inbox",
      "/knowledge",
      "/knowledge/kp_remote_002?v=1.3",
      "/data",
      "/data?tab=glossary",
      "/data?tab=sources",
      "/data/products/dp_hris",
      "/runs",
    ]) {
      await page.goto(route);
      await expect(page.locator("h1").first()).toBeVisible();
      const dimensions = await page.evaluate(() => ({
        width: document.documentElement.scrollWidth,
        viewport: innerWidth,
        overflow: [...document.querySelectorAll("body *")]
          .map((element) => ({
            element,
            rect: element.getBoundingClientRect(),
          }))
          .filter(({ rect }) => rect.right > innerWidth + 1 && rect.width > 0)
          .slice(0, 8)
          .map(({ element, rect }) => ({
            tag: element.tagName,
            class:
              typeof element.className === "string" ? element.className : "svg",
            left: rect.left,
            right: rect.right,
            width: rect.width,
          })),
      }));
      expect(
        dimensions.width,
        JSON.stringify({ route, ...dimensions }),
      ).toBeLessThanOrEqual(dimensions.viewport);
    }
    await page.goto("/admin");
    await expect(
      page.getByRole("heading", { name: "Access required" }),
    ).toBeVisible();
  });
  test("preview keeps a persistent person banner and attenuates runtime scope", async ({
    page,
  }) => {
    await signIn(page, "owner@context.local");
    await page.getByRole("button", { name: "Preview as…" }).click();
    await page.getByRole("menuitem").filter({ hasText: "Priya" }).click();
    await expect(
      page.getByRole("status").filter({ hasText: /Previewing as Priya/ }),
    ).toBeVisible();
    await page.goto("/ask");
    await page
      .getByLabel("Your question")
      .fill(
        "Can I take 5 days leave from 14 Dec then work from Dubai for 10 days?",
      );
    await page.getByRole("button", { name: "Ask", exact: true }).click();
    await expect(page.locator("article h2")).toContainText("Yes");
    await page
      .getByLabel("Your question")
      .fill("Can Rahul take 5 days leave from 14 Dec?");
    await page.getByRole("button", { name: "Ask", exact: true }).click();
    await expect(
      page.getByRole("alert").filter({ has: page.locator("p") }),
    ).toBeVisible();
    await page
      .getByRole("button", { name: "Stop previewing", exact: true })
      .click();
    await expect(page.getByText(/Previewing as Priya/)).toHaveCount(0);
  });
  test("unpublished runtime selections and catalog outages never offer an answer", async ({
    page,
  }) => {
    await signIn(page, "admin@context.local");
    await page.goto("/contexts/ctx_meals_abroad");
    await expect(
      page
        .getByRole("status")
        .filter({ hasText: "No published runtime artifact" }),
    ).toBeVisible();
    await expect(
      page.getByRole("button", { name: "Try it", exact: true }),
    ).toBeDisabled();
    await page.goto("/ask?context=ctx_meals_abroad");
    await expect(
      page
        .getByRole("status")
        .filter({ hasText: "no published runtime artifact" }),
    ).toBeVisible();
    await expect(
      page.getByRole("button", { name: "Ask", exact: true }),
    ).toBeDisabled();
    await expect(
      page.getByRole("link", { name: "Review Assembly and readiness" }),
    ).toHaveAttribute(
      "href",
      "/contexts/ctx_meals_abroad/assemble?step=publish",
    );
    await page.route("**/api/runtime/contexts", (route) =>
      route.fulfill({
        status: 503,
        contentType: "application/json",
        body: JSON.stringify({
          code: "unavailable",
          message: "Catalog unavailable for this check.",
        }),
      }),
    );
    await page.goto("/ask");
    await expect(
      page
        .getByRole("alert")
        .filter({ hasText: "Catalog unavailable for this check." }),
    ).toBeVisible();
    await expect(
      page.getByRole("button", { name: "Ask", exact: true }),
    ).toBeDisabled();
    await page.unroute("**/api/runtime/contexts");
    await page.getByRole("button", { name: "Retry", exact: true }).click();
    await expect(page.getByLabel("Published Context")).toBeEnabled();
    await page.getByLabel("Published Context").selectOption("ctx_wfa");
    await expect(page).toHaveURL(/context=ctx_wfa/);
  });
});
