import { test, expect } from "@playwright/test";
test.use({ trace: "off", video: "off", screenshot: "off" });
test("explicit fixture mode covers every main screen and the four recorded packages", async ({
  page,
}) => {
  test.skip(
    process.env.E2E_FIXTURES !== "on",
    "Run only against explicit local fixture mode.",
  );
  await page.goto("/login");
  await page.getByLabel("Email", { exact: true }).fill("admin@context.local");
  await page.getByLabel("Password", { exact: true }).fill("fixture-password");
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page).toHaveURL(/\/(contexts|ask)$/, { timeout: 30000 });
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
      page.getByText("Mock fixture mode", { exact: true }),
    ).toBeVisible();
  }
  for (const [question, expected] of [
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
  ]) {
    await page.goto("/ask");
    await page.getByLabel("Your question").fill(question);
    await page.getByRole("button", { name: "Ask", exact: true }).click();
    await expect(page.locator("article h2")).toContainText(expected);
    await page.getByText("Technical trace", { exact: true }).click();
    await page
      .getByRole("link", { name: "Open the full run", exact: true })
      .click();
    await expect(page.locator("article h2")).toContainText(expected);
  }
});

test("mapping samples remain usable on a narrow screen", async ({ page }) => {
  test.skip(
    process.env.E2E_FIXTURES !== "on",
    "Run only against explicit local fixture mode.",
  );
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/login");
  await page.getByLabel("Email", { exact: true }).fill("owner@context.local");
  await page.getByLabel("Password", { exact: true }).fill("fixture-password");
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page).toHaveURL(/\/contexts$/, { timeout: 30000 });
  const created = await page.request.post("/api/contexts/ctx_wfa:clone", {
    headers: { origin: new URL(page.url()).origin },
    data: { name: "Narrow fixture sample audit" },
  });
  expect(created.ok()).toBe(true);
  const context = await created.json();
  await page.goto(`/contexts/${context.id}/assemble?step=data&term=g_balance`);
  const region = page.getByRole("region", { name: /^Sample test for/ });
  await region
    .getByLabel("Synthetic employee", { exact: true })
    .selectOption("E1042");
  await region
    .getByRole("button", { name: "Test on a sample", exact: true })
    .click();
  await expect(
    region.getByText("Resolved sample", { exact: true }),
  ).toBeVisible();
  await expect(region).toContainText("Value: 18");
  const geometry = await region.evaluate((element) => ({
    documentWidth: document.documentElement.scrollWidth,
    viewport: window.innerWidth,
    panel: Math.round(element.getBoundingClientRect().width),
    selects: [...element.querySelectorAll("select")].map((select) =>
      Math.round(select.getBoundingClientRect().width),
    ),
  }));
  expect(geometry.documentWidth, JSON.stringify(geometry)).toBeLessThanOrEqual(
    geometry.viewport,
  );
});
