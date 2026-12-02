import { test, expect } from "@playwright/test";
declare global {
  interface Window {
    cspViolations: string[];
  }
}
test.use({ trace: "off", video: "off", screenshot: "off" });
test("production nonce CSP permits hydration and authenticated client navigation", async ({
  page,
}) => {
  test.skip(
    process.env.E2E_PRODUCTION !== "on" || !process.env.E2E_PASSWORD,
    "Run with the production local server and credential wrapper.",
  );
  await page.addInitScript(() => {
    const state = window;
    state.cspViolations = [];
    window.addEventListener("securitypolicyviolation", (event) =>
      state.cspViolations.push(event.effectiveDirective),
    );
  });
  const response = await page.goto("/login");
  const policy = response!.headers()["content-security-policy"];
  const scriptDirective = policy
    .split(";")
    .find((value) => value.trim().startsWith("script-src "))!;
  expect(scriptDirective).toContain("'nonce-");
  expect(scriptDirective).not.toContain("unsafe-inline");
  expect(scriptDirective).not.toContain("unsafe-eval");
  await expect(page.locator('form[data-hydrated="true"]')).toBeVisible();
  await expect(page.locator("form")).toHaveAttribute("method", "post");
  expect(
    await page.locator("script").evaluateAll((scripts) =>
      scripts
        .map((element) => element as HTMLScriptElement)
        .filter(
          (script) =>
            !script.type || ["module", "text/javascript"].includes(script.type),
        )
        .every((script) => Boolean(script.nonce)),
    ),
  ).toBe(true);
  const second = await page.request.get("/login");
  expect(second.headers()["content-security-policy"]).not.toBe(policy);
  await page.getByLabel("Email", { exact: true }).fill("admin@context.local");
  await page
    .getByLabel("Password", { exact: true })
    .fill(process.env.E2E_PASSWORD!);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page).toHaveURL(/\/contexts$/);
  await page
    .getByRole("navigation", { name: "Main", exact: true })
    .getByRole("link", { name: "Knowledge", exact: true })
    .click();
  await expect(
    page.getByRole("heading", { name: "Knowledge", level: 1, exact: true }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Help", exact: true }).click();
  await expect(
    page.getByRole("dialog", { name: "Using Context Studio" }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Close", exact: true }).click();
  expect(await page.evaluate(() => window.cspViolations)).toEqual([]);
});
