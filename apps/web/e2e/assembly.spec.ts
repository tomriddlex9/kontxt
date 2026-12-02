import { test, expect, type Page, type Browser } from "@playwright/test";
test.use({ trace: "off", video: "off", screenshot: "off" });

import type {
  ClientSecretGrant,
  Approval,
  AccessRequest,
} from "../src/lib/contracts/models";
const password = process.env.E2E_PASSWORD;
const suggestedId = process.env.E2E_SUGGESTED_CONTEXT_ID;
const machineFlow = process.env.E2E_MACHINE === "on";
async function privateJson(
  response: Response,
): Promise<Record<string, unknown>> {
  try {
    return await response.json();
  } catch {
    throw new Error("The private service response was not valid JSON.");
  }
}
async function machineRequest(
  url: string,
  credential: string,
  body: unknown,
  form = false,
) {
  try {
    return await fetch(url, {
      method: "POST",
      headers: {
        authorization: credential,
        "content-type": form
          ? "application/x-www-form-urlencoded"
          : "application/json",
      },
      body: form ? String(body) : JSON.stringify(body),
      signal: AbortSignal.timeout(30000),
    });
  } catch {
    throw new Error("The local machine-caller endpoint was unavailable.");
  }
}
async function provision(page: Page, contextId: string) {
  await page.goto("/admin?tab=api");
  await page.getByRole("button", { name: "Register API client" }).click();
  const name = `Assembly scoped caller ${Date.now()}`;
  await page.getByLabel("Client name", { exact: true }).fill(name);
  await page.locator(`input[type="checkbox"][value="${contextId}"]`).check();
  await page.locator('input[type="checkbox"][value="E1042"]').check();
  const pending = page.waitForResponse(
    (response) =>
      response.url().endsWith("/api/admin/api-clients") &&
      response.request().method() === "POST",
  );
  await page
    .getByRole("button", { name: "Create client", exact: true })
    .click();
  const response = await pending;
  expect(response.status()).toBe(201);
  const grant = (await response.json()) as ClientSecretGrant;
  await page
    .getByRole("dialog", { name: "Save this client secret" })
    .getByRole("button", { name: "I've saved it" })
    .click();
  await expect(page.getByRole("row").filter({ hasText: name })).toContainText(
    "Runtime synced",
  );
  return { name, grant };
}

async function inbox(page: Page) {
  await page.goto("/inbox");
  const [approvals, access] = await Promise.all([
    page.request.get("/api/approvals"),
    page.request.get("/api/access-requests"),
  ]);
  expect(approvals.ok()).toBeTruthy();
  expect(access.ok()).toBeTruthy();
  return {
    approvals: (await approvals.json()) as Approval[],
    access: (await access.json()) as AccessRequest[],
  };
}
async function login(browser: Browser, email: string) {
  const context = await browser.newContext();
  const page = await context.newPage();
  await page.goto("/login");
  await page.getByLabel("Email", { exact: true }).fill(email);
  await page.getByLabel("Password", { exact: true }).fill(password!);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page).toHaveURL(/\/(contexts|ask)$/);
  return { page, context };
}
async function save(page: Page, action: () => Promise<unknown>) {
  const response = page.waitForResponse(
    (response) =>
      response.url().includes("/api/") &&
      ["POST", "PATCH", "PUT"].includes(response.request().method()),
  );
  await action();
  const result = await response;
  expect(result.ok(), await result.text()).toBeTruthy();
  await expect(
    page.getByText("Saved to Studio", { exact: true }),
  ).toBeVisible();
}
test.describe("governed Assembly", () => {
  test.skip(
    !password,
    "Set E2E_PASSWORD to the local seeded account password.",
  );
  test(`${suggestedId ? "signed Suggested" : "template"} draft passes all six steps, scoped approvals and publication`, async ({
    browser,
  }) => {
    test.setTimeout(180000);
    const owner = await login(browser, "owner@context.local");
    const reviewer = await login(browser, "reviewer@context.local");
    const data = await login(browser, "data@context.local");
    const administrator = machineFlow
      ? await login(browser, "admin@context.local")
      : undefined;
    const page = owner.page;
    let id: string;
    if (suggestedId) {
      await page.goto("/contexts");
      const response = await page.request.get(`/api/contexts/${suggestedId}`);
      expect(response.ok()).toBeTruthy();
      const detail = await response.json();
      expect(detail.state).toBe("suggested");
      expect(detail.suggestedFrom).toBe("handoff");
      expect(detail.assembly.describeAccepted).toBe(false);
      expect(detail.assembly.confirmedRules).toEqual([]);
      expect(detail.assembly.tests).toBeNull();
      expect(detail.assembly.approvals).toEqual([]);
      expect(
        detail.assembly.proposals.every(
          (proposal: { outcome?: string }) => proposal.outcome === "open",
        ),
      ).toBe(true);
      await page
        .locator(`a[href="/contexts/${suggestedId}/assemble"]`)
        .filter({ hasText: "Review draft" })
        .click();
      id = suggestedId;
    } else {
      await page
        .getByRole("button", { name: "Create Context", exact: true })
        .click();
      const dialog = page.getByRole("dialog");
      await dialog.getByRole("button", { name: /Use a template/ }).click();
      await dialog
        .getByLabel("Template", { exact: true })
        .selectOption("ctx_wfa");
      await dialog.getByRole("button", { name: "Create draft" }).click();
      await expect(page).toHaveURL(/\/contexts\/ctx_[^/]+\/assemble/);
      id = page.url().split("/contexts/")[1].split("/")[0];
    }
    const machine = administrator
      ? await provision(administrator.page, id)
      : undefined;
    await expect(
      page.getByRole("heading", { name: "Assembly", exact: true }),
    ).toBeVisible();
    await page
      .getByLabel("Sample questions (one per line)")
      .fill(
        "Can Priya take leave and work from Dubai?\nWhat conditions apply to this trip?\nWhat missing facts prevent an answer?",
      );
    await save(page, () =>
      page.getByRole("button", { name: "Accept", exact: true }).first().click(),
    );
    await page.getByRole("button", { name: /^2 Knowledge/ }).click();
    await page
      .getByText("Choose rules and policy version", { exact: true })
      .first()
      .click();
    const balance = page.getByRole("checkbox", { name: /rule R6$/ }).first();
    if ((await balance.count()) && !(await balance.isChecked()))
      await save(page, () => balance.check());
    for (let i = 0; i < 20; i++) {
      const confirm = page.getByRole("button", {
        name: "Confirm rule",
        exact: true,
      });
      if ((await confirm.count()) === 0) break;
      await save(page, () => confirm.first().click());
    }
    await page.getByRole("button", { name: /^3 Data/ }).click();
    await page.getByText("Edit mappings as a table", { exact: true }).click();
    const table = page.getByRole("table");
    for (let i = 0; i < 20; i++) {
      const accept = table.getByRole("button", { name: "Accept", exact: true });
      if ((await accept.count()) === 0) break;
      await save(page, () => accept.first().click());
    }
    const isg = page.getByLabel("Mapping for ISG manager notified", {
      exact: true,
    });
    if (await isg.count()) await save(page, () => isg.selectOption("question"));
    const request = page
      .getByRole("region", { name: "Context data" })
      .getByRole("button", {
        name: "Request access",
        exact: true,
      });
    if (await request.count()) await save(page, () => request.first().click());
    let pendingAccess = (await inbox(data.page)).access.filter(
      (request) => request.contextId === id,
    );
    expect(pendingAccess.length).toBeGreaterThan(0);
    for (let i = 0; i < 10; i++) {
      const rows = data.page
        .getByRole("listitem")
        .filter({ hasText: id })
        .filter({
          has: data.page.getByRole("button", { name: "Save access decision" }),
        });
      if (pendingAccess.length === 0) break;
      await expect(rows).toHaveCount(pendingAccess.length);
      const row = rows.first();
      await row
        .getByRole("textbox")
        .fill(
          "Approve this exact fixture Context's scoped test or live data access.",
        );
      const response = data.page.waitForResponse(
        (r) => r.url().includes(":decide") && r.request().method() === "POST",
      );
      await row.getByRole("button", { name: "Save access decision" }).click();
      expect((await response).ok()).toBeTruthy();
      pendingAccess = (await inbox(data.page)).access.filter(
        (request) => request.contextId === id,
      );
    }
    await page.reload();
    await page.getByText("Edit mappings as a table", { exact: true }).click();
    const sampleBefore = await (
      await page.request.get(`/api/contexts/${id}`)
    ).json();
    for (const sampleCase of [
      {
        term: "g_balance",
        candidate: "leave.leave_balance.pl_balance",
        employee: "E1042",
        result: "Resolved sample",
        value: "Value: 18",
      },
      {
        term: "g_balance",
        candidate: "question",
        employee: "E1042",
        result: "Resolved sample",
        value: "Value: 0",
      },
      {
        term: "g_cert",
        candidate: "hris.employee.full_name",
        employee: "E1042",
        result: "Resolved sample · personal data masked",
        value: "[Masked personal data]",
      },
      {
        term: "g_vpn",
        candidate: "device.device.vpn_enrolled",
        employee: "E1301",
        result: "Sample fact missing",
      },
    ]) {
      await page
        .locator(`[data-readiness-target="mapping:${sampleCase.term}"]`)
        .click();
      const sampleRegion = page.getByRole("region", {
        name: /^Sample test for/,
      });
      await sampleRegion
        .getByLabel("Candidate mapping to test", { exact: true })
        .selectOption(sampleCase.candidate);
      await sampleRegion
        .getByLabel("Synthetic employee", { exact: true })
        .selectOption(sampleCase.employee);
      if (sampleCase.candidate === "question")
        await sampleRegion
          .getByLabel("Provided test value", { exact: true })
          .fill("0");
      const sampled = page.waitForResponse((response) =>
        response.url().includes(`/bindings/${sampleCase.term}:sample`),
      );
      await sampleRegion
        .getByRole("button", { name: "Test on a sample", exact: true })
        .click();
      const sampleResponse = await sampled;
      expect(sampleResponse.ok()).toBe(true);
      const sampleMetadata = await sampleResponse.json();
      expect({
        available: sampleMetadata.available,
        masked: sampleMetadata.masked,
        reason: sampleMetadata.reason ?? null,
      }).toEqual({
        available: sampleCase.result !== "Sample fact missing",
        masked: sampleCase.term === "g_cert",
        reason: sampleCase.result === "Sample fact missing" ? "missing" : null,
      });
      await expect(
        sampleRegion.getByText(sampleCase.result, { exact: true }),
      ).toBeVisible();
      if (sampleCase.value)
        await expect(sampleRegion).toContainText(sampleCase.value);
    }
    const sampleAfter = await (
      await page.request.get(`/api/contexts/${id}`)
    ).json();
    expect(sampleAfter.assembly.revision).toBe(sampleBefore.assembly.revision);
    expect(sampleAfter.assembly.mappings).toEqual(
      sampleBefore.assembly.mappings,
    );
    expect(sampleAfter.assembly.tests).toEqual(sampleBefore.assembly.tests);
    await page.getByRole("button", { name: /^4 Logic/ }).click();
    await page
      .getByLabel("Reason for policy precedence")
      .fill(
        "Keep approved Remote Work Policy v1.3 cap of 30 days; assignments are outside this Context.",
      );
    await save(page, () =>
      page.getByRole("button", { name: "Keep pinned policy" }).click(),
    );
    const chain = page.getByRole("button", { name: "Accept authored chain" });
    if (await chain.count()) await save(page, () => chain.click());
    await page.getByRole("button", { name: /^6 Publish/ }).click();
    for (const role of [
      "asker",
      "context owner",
      "reviewer",
      "data owner",
      "admin",
    ])
      await page.getByRole("checkbox", { name: role, exact: true }).check();
    await page
      .getByLabel("Registered app and agent client IDs")
      .fill(machine?.grant.client.id ?? "");
    await save(page, () =>
      page.getByRole("button", { name: "Save lifecycle settings" }).click(),
    );
    await page.getByRole("button", { name: /^5 Test/ }).click();
    const tests = page.waitForResponse((r) => r.url().includes("/tests:run"));
    await page
      .getByRole("region", { name: "Test examples" })
      .getByRole("button", { name: "Run examples", exact: true })
      .click();
    const evidence = await tests;
    expect(evidence.ok(), await evidence.text()).toBeTruthy();
    await expect(
      page.getByText("Coverage: Complete", { exact: true }),
    ).toBeVisible();
    await page.getByRole("button", { name: /^6 Publish/ }).click();
    await save(page, () =>
      page
        .getByRole("button", { name: "Send for approval", exact: true })
        .click(),
    );
    const beforeWithdraw = await (
      await page.request.get(`/api/contexts/${id}`)
    ).json();
    await page
      .getByLabel("Reason for returning to draft")
      .fill("Review the exact version again before publication.");
    const withdrawn = page.waitForResponse((response) =>
      response.url().includes(":withdraw"),
    );
    await page
      .getByRole("button", { name: "Return to draft", exact: true })
      .click();
    expect((await withdrawn).ok()).toBe(true);
    const afterWithdraw = await (
      await page.request.get(`/api/contexts/${id}`)
    ).json();
    expect(afterWithdraw.state).toBe("draft");
    expect(afterWithdraw.assembly.approvals).toEqual([]);
    expect(afterWithdraw.assembly.tests).toEqual(beforeWithdraw.assembly.tests);
    await save(page, () =>
      page
        .getByRole("button", { name: "Send for approval", exact: true })
        .click(),
    );
    for (const persona of [owner, reviewer, data]) {
      let pendingApprovals = (await inbox(persona.page)).approvals.filter(
        (approval) =>
          approval.contextId === id && approval.result === "pending",
      );
      if (pendingApprovals.length === 0) {
        await expect(
          persona.page
            .getByRole("listitem")
            .filter({ hasText: id })
            .filter({
              has: persona.page.getByRole("button", {
                name: "Approve",
                exact: true,
              }),
            })
            .first(),
        ).toBeVisible();
        pendingApprovals = (
          (await (
            await persona.page.request.get("/api/approvals")
          ).json()) as Approval[]
        ).filter(
          (approval) =>
            approval.contextId === id && approval.result === "pending",
        );
      }
      for (let i = 0; i < 10; i++) {
        const rows = persona.page
          .getByRole("listitem")
          .filter({ hasText: id })
          .filter({
            has: persona.page.getByRole("button", {
              name: "Approve",
              exact: true,
            }),
          });
        if (pendingApprovals.length === 0) break;
        await expect(rows).toHaveCount(pendingApprovals.length);
        const response = persona.page.waitForResponse(
          (r) => r.url().includes(":decide") && r.request().method() === "POST",
        );
        await rows
          .first()
          .getByRole("button", { name: "Approve", exact: true })
          .click();
        expect((await response).ok()).toBeTruthy();
        pendingApprovals = (await inbox(persona.page)).approvals.filter(
          (approval) =>
            approval.contextId === id && approval.result === "pending",
        );
      }
    }
    await page.goto(`/contexts/${id}/assemble?step=publish`);
    const published = page.waitForResponse((r) => r.url().includes(":publish"));
    await page
      .getByRole("button", { name: "Publish Context", exact: true })
      .click();
    const publication = await published;
    expect(publication.ok(), await publication.text()).toBeTruthy();
    await page.goto(`/contexts/${id}`);
    await page.getByRole("link", { name: "Try it", exact: true }).click();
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
      await page.getByLabel("Your question").fill(question);
      const answer = page.waitForResponse(
        (response) =>
          response.url().endsWith("/api/ask") &&
          response.request().method() === "POST",
      );
      await page.getByRole("button", { name: "Ask", exact: true }).click();
      const answerResponse = await answer;
      expect(answerResponse.ok()).toBeTruthy();
      const packageData = await answerResponse.json();
      expect(packageData.context.id).toBe(id);
      await expect(page.locator("article h2")).toContainText(expected);
    }
    if (machine && administrator) {
      const studio = process.env.E2E_STUDIO_URL ?? "http://localhost:18000";
      const runtime = process.env.E2E_RUNTIME_URL ?? "http://localhost:18080";
      const tokenFor = async (secret: string) =>
        machineRequest(
          `${studio}/v1/oauth/token`,
          `Basic ${Buffer.from(`${machine.grant.client.id}:${secret}`).toString("base64")}`,
          new URLSearchParams({ grant_type: "client_credentials" }),
          true,
        );
      const access = await tokenFor(machine.grant.clientSecret);
      expect(access.status).toBe(200);
      const token = String((await privateJson(access)).access_token);
      const request = {
        employee_id: "E1042",
        inputs: {
          days: 5,
          start_date: "2026-12-14",
          abroad_days: 10,
          destination: "Dubai",
        },
      };
      const result = await machineRequest(
        `${runtime}/v1/contexts/${id}:run`,
        `Bearer ${token}`,
        request,
      );
      expect(result.status).toBe(200);
      const packageValue = await privateJson(result);
      expect((packageValue.outcome as { value: string }).value).toBe(
        "yes_with_conditions",
      );
      expect(
        (
          await machineRequest(
            `${runtime}/v1/contexts/${id}:run`,
            `Bearer ${token}`,
            { ...request, employee_id: "E1107" },
          )
        ).status,
      ).toBe(403);
      expect([403, 404]).toContain(
        (
          await machineRequest(
            `${runtime}/v1/contexts/ctx_wfa:run`,
            `Bearer ${token}`,
            request,
          )
        ).status,
      );
      const tools = await machineRequest(`${runtime}/mcp`, `Bearer ${token}`, {
        jsonrpc: "2.0",
        id: 1,
        method: "tools/list",
      });
      expect(tools.status).toBe(200);
      const toolList = (
        (await privateJson(tools)).result as {
          tools: {
            name: string;
            _meta?: { context_id: string; version: string };
          }[];
        }
      ).tools;
      const tool =
        toolList.find((value) => value._meta?.context_id === id) ??
        toolList.find(
          (value) => !["find_context", "resolve_context"].includes(value.name),
        );
      expect(Boolean(tool)).toBe(true);
      const mcp = await machineRequest(`${runtime}/mcp`, `Bearer ${token}`, {
        jsonrpc: "2.0",
        id: 2,
        method: "tools/call",
        params: {
          name: tool!.name,
          arguments: { ...request.inputs, employee_id: "E1042" },
        },
      });
      expect(mcp.status).toBe(200);
      const mcpResult = (await privateJson(mcp)).result as {
        isError: boolean;
        content: { text: string }[];
      };
      expect(mcpResult.isError).toBe(false);
      const mcpPackage = JSON.parse(mcpResult.content[0].text);
      expect((mcpPackage.outcome as { value: string }).value).toBe(
        "yes_with_conditions",
      );
      expect((mcpPackage.context as { id: string }).id).toBe(id);
      const admin = administrator.page;
      const row = admin.getByRole("row").filter({ hasText: machine.name });
      await row.getByRole("button", { name: "Rotate secret" }).click();
      const rotation = admin.waitForResponse(
        (response) =>
          response.url().endsWith(":rotate") &&
          response.request().method() === "POST",
      );
      await admin.getByRole("button", { name: "Generate replacement" }).click();
      const rotated = await rotation;
      expect(rotated.status()).toBe(200);
      const replacement = (await rotated.json()) as ClientSecretGrant;
      await admin
        .getByRole("dialog", { name: "Save this client secret" })
        .getByRole("button", { name: "I've saved it" })
        .click();
      await expect(row).toContainText("Runtime synced");
      expect((await tokenFor(machine.grant.clientSecret)).status).toBe(401);
      expect(
        (
          await machineRequest(
            `${runtime}/v1/contexts/${id}:run`,
            `Bearer ${token}`,
            request,
          )
        ).status,
      ).toBe(403);
      const renewed = await tokenFor(replacement.clientSecret);
      expect(renewed.status).toBe(200);
      const renewedToken = String((await privateJson(renewed)).access_token);
      await row.getByRole("button", { name: "Disable", exact: true }).click();
      await expect(row).toContainText("Disabled");
      await expect(row).toContainText("Runtime synced");
      expect((await tokenFor(replacement.clientSecret)).status).toBe(401);
      expect(
        (
          await machineRequest(
            `${runtime}/v1/contexts/${id}:run`,
            `Bearer ${renewedToken}`,
            request,
          )
        ).status,
      ).toBe(403);
      await administrator.context.close();
    }
    await owner.context.close();
    await reviewer.context.close();
    await data.context.close();
  });
});
