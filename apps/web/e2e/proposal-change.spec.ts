import { test, expect } from "@playwright/test";
import type { ContextDetail, AgentRun } from "../src/lib/contracts/models";
test.use({ trace: "off", video: "off", screenshot: "off" });
test("a human changes an agent proposal and reloads its preserved original plus amendment", async ({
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
  await page
    .getByRole("button", { name: "Create Context", exact: true })
    .click();
  const create = page.getByRole("dialog");
  await create.getByRole("button", { name: /Use a template/ }).click();
  await create.getByLabel("Template", { exact: true }).selectOption("ctx_wfa");
  await create
    .getByRole("button", { name: "Create draft", exact: true })
    .click();
  await expect(page).toHaveURL(/\/contexts\/ctx_[^/]+\/assemble/);
  const id = page.url().split("/contexts/")[1].split("/")[0];
  await page
    .getByLabel("Assembly agent", { exact: true })
    .selectOption("intent");
  const pending = page.waitForResponse(
    (response) =>
      response.url().includes("/agents/intent:run") &&
      response.request().method() === "POST",
  );
  await page.getByRole("button", { name: "Run agent", exact: true }).click();
  const response = await pending;
  expect(response.ok()).toBe(true);
  const job = (await response.json()) as AgentRun;
  await expect
    .poll(async () => {
      const detail = (await (
        await page.request.get(`/api/contexts/${id}`)
      ).json()) as ContextDetail;
      return detail.assembly.proposals.some(
        (proposal) =>
          proposal.agent === "intent" && proposal.outcome === "open",
      );
    })
    .toBe(true);
  const before = (await (
    await page.request.get(`/api/contexts/${id}`)
  ).json()) as ContextDetail;
  const original = before.assembly.proposals.find(
    (proposal) => proposal.agent === "intent" && proposal.outcome === "open",
  )!;
  const row = page.locator(`[data-proposal-id="${original.id}"]`);
  await row.getByRole("button", { name: "Change", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Change intent proposal" });
  const name = `Human adapted Context ${Date.now()}`;
  await dialog.getByLabel("Changed Context name", { exact: true }).fill(name);
  const changed = page.waitForResponse((response) =>
    response.url().endsWith(`/proposals/${original.id}:change`),
  );
  await dialog
    .getByRole("button", { name: "Save changed intent", exact: true })
    .click();
  expect((await changed).ok()).toBe(true);
  await expect(dialog).toHaveCount(0);
  await expect(row).toContainText("Human edits saved");
  await page.reload();
  const after = (await (
    await page.request.get(`/api/contexts/${id}`)
  ).json()) as ContextDetail;
  const recorded = after.assembly.proposals.find(
    (proposal) => proposal.id === original.id,
  )!;
  expect(recorded.outcome).toBe("changed");
  expect(recorded.payload).toEqual(original.payload);
  expect(recorded.amendment?.patch.name).toBe(name);
  expect(after.name).toBe(name);
  expect(after.assembly.tests).toBeNull();
  expect(after.assembly.approvals).toEqual([]);
  expect(job.id.length).toBeGreaterThan(0);
});
