import { test, expect } from "@playwright/test";
import type {
  ContextDetail,
  MappingSampleResult,
} from "../src/lib/contracts/models";
test.use({ trace: "off", video: "off", screenshot: "off" });
test("candidate mapping sample returns real masked data without saving a mapping", async ({
  page,
}) => {
  test.skip(!process.env.E2E_PASSWORD, "Use the local credential wrapper.");
  await page.goto("/login");
  await page.getByLabel("Email", { exact: true }).fill("owner@context.local");
  await page
    .getByLabel("Password", { exact: true })
    .fill(process.env.E2E_PASSWORD!);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page).toHaveURL(/\/contexts$/);
  const created = await page.request.post("/api/contexts/ctx_wfa:clone", {
    headers: { origin: new URL(page.url()).origin },
    data: { name: "Mapping sample candidate audit" },
  });
  expect(created.ok()).toBe(true);
  const before = (await created.json()) as ContextDetail;
  await page.goto(`/contexts/${before.id}/assemble?step=data&term=g_cert`);
  const region = page.getByRole("region", { name: /^Sample test for/ });
  await region
    .getByLabel("Candidate mapping to test", { exact: true })
    .selectOption("hris.employee.full_name");
  await region
    .getByLabel("Synthetic employee", { exact: true })
    .selectOption("E1042");
  const sampled = page.waitForResponse((response) =>
    response.url().includes("/bindings/g_cert:sample"),
  );
  await region
    .getByRole("button", { name: "Test on a sample", exact: true })
    .click();
  const response = await sampled;
  expect(response.ok()).toBe(true);
  const result = (await response.json()) as MappingSampleResult;
  expect({
    available: result.available,
    masked: result.masked,
    reason: result.reason ?? null,
  }).toEqual({ available: true, masked: true, reason: null });
  await expect(
    region.getByText("Resolved sample · personal data masked", { exact: true }),
  ).toBeVisible();
  await expect(region).toContainText("[Masked personal data]");
  const after = (await (
    await page.request.get(`/api/contexts/${before.id}`)
  ).json()) as ContextDetail;
  expect(after.assembly.revision).toBe(before.assembly.revision);
  expect(after.assembly.mappings).toEqual(before.assembly.mappings);
  expect(after.assembly.tests).toEqual(before.assembly.tests);
});
