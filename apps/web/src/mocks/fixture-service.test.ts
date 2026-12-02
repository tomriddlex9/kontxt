// @vitest-environment node
import { BootstrapSchema } from "@/lib/contracts/schemas";
import { beforeAll, afterAll, describe, it, expect } from "vitest";
import { setupServer } from "msw/node";
import { fixtureServiceHandlers } from "./fixture-service";
const server = setupServer(...fixtureServiceHandlers);
beforeAll(() => server.listen({ onUnhandledRequest: "error" }));
afterAll(() => server.close());
async function login(email: string) {
  const response = await fetch("http://fixture.internal/v1/auth/login", {
    method: "POST",
    body: JSON.stringify({ email, password: "fixture-password" }),
  });
  expect(response.ok).toBe(true);
  const result = await response.json();
  return {
    authorization: `Bearer ${result.session_token}`,
    "content-type": "application/json",
  };
}
describe("explicit fixture service", () => {
  it("requires the advertised fixture credential", async () => {
    const response = await fetch("http://fixture.internal/v1/auth/login", {
      method: "POST",
      body: JSON.stringify({
        email: "owner@context.local",
        password: "incorrect",
      }),
    });
    expect(response.status).toBe(401);
  });
  it("shares mutation state between bootstrap and detail requests", async () => {
    const headers = await login("owner@context.local");
    const response = await fetch("http://fixture.internal/v1/contexts", {
      method: "POST",
      headers,
      body: JSON.stringify({
        source: "template",
        templateId: "ctx_wfa",
        name: "Fixture mutation test",
        question: "Can this request proceed?",
      }),
    });
    const context = await response.json();
    await fetch(
      `http://fixture.internal/v1/contexts/${context.id}/versions/0.1.0/describe`,
      {
        method: "PATCH",
        headers,
        body: JSON.stringify({
          patch: { describeAccepted: true, name: "Updated fixture question" },
          revision: 1,
        }),
      },
    );
    const detail = await (
      await fetch(`http://fixture.internal/v1/contexts/${context.id}`, {
        headers,
      })
    ).json();
    expect(detail.assembly.describeAccepted).toBe(true);
    const bootstrap = await (
      await fetch("http://fixture.internal/v1/bootstrap", { headers })
    ).json();
    expect(
      bootstrap.contexts.find((c: { id: string }) => c.id === context.id).name,
    ).toBe("Updated fixture question");
  });
  it("keeps fixture asker access isolated", async () => {
    const headers = await login("priya@context.local");
    const result = await fetch("http://fixture.internal/v1/ask", {
      method: "POST",
      headers,
      body: JSON.stringify({ question: "Can Meera work from London?" }),
    });
    expect(result.status).toBe(403);
  });
});

it("keeps bootstrap fixtures within the strict response contract", async () => {
  const headers = await login("owner@context.local");
  const value = await (
    await fetch("http://fixture.internal/v1/bootstrap", { headers })
  ).json();
  expect(BootstrapSchema.safeParse(value).success).toBe(true);
});

it("advertises only the explicit published fixture runtime catalog", async () => {
  const headers = await login("owner@context.local");
  const value = await (
    await fetch(
      `${process.env.ORCHESTRATOR_URL ?? "http://localhost:18080"}/v1/contexts`,
      { headers },
    )
  ).json();
  expect(value.map((item: { id: string }) => item.id).sort()).toEqual([
    "ctx_pl_elig",
    "ctx_wfa",
  ]);
});

it("records human proposal changes while preserving original payloads and review gates", async () => {
  const headers = await login("owner@context.local");
  const created = await (
    await fetch("http://fixture.internal/v1/contexts", {
      method: "POST",
      headers,
      body: JSON.stringify({
        source: "template",
        templateId: "ctx_wfa",
        name: "Proposal amendment fixture",
        question: "Can this request proceed?",
      }),
    })
  ).json();
  const job = await (
    await fetch(
      `http://fixture.internal/v1/contexts/${created.id}/versions/${created.version}/agents/intent:run`,
      { method: "POST", headers, body: "{}" },
    )
  ).json();
  const proposal = job.proposals[0];
  const original = structuredClone(proposal.payload);
  const forged = await fetch(
    `http://fixture.internal/v1/proposals/${proposal.id}:change`,
    {
      method: "POST",
      headers,
      body: JSON.stringify({
        revision: created.assembly.revision,
        step: "describe",
        patch: { tests: { pass: 99 } },
      }),
    },
  );
  expect(forged.status).toBe(422);
  const changed = await (
    await fetch(`http://fixture.internal/v1/proposals/${proposal.id}:change`, {
      method: "POST",
      headers,
      body: JSON.stringify({
        revision: created.assembly.revision,
        step: "describe",
        patch: { name: "Human adapted fixture" },
      }),
    })
  ).json();
  expect(changed.outcome).toBe("changed");
  expect(changed.payload).toEqual(original);
  expect(changed.amendment.patch.name).toBe("Human adapted fixture");
  const detail = await (
    await fetch(`http://fixture.internal/v1/contexts/${created.id}`, {
      headers,
    })
  ).json();
  expect(detail.name).toBe("Human adapted fixture");
  expect(detail.assembly.tests).toBeNull();
  expect(detail.assembly.approvals).toEqual([]);
});
it("acknowledging review metadata cannot confirm Describe", async () => {
  const headers = await login("owner@context.local");
  const created = await (
    await fetch("http://fixture.internal/v1/contexts", {
      method: "POST",
      headers,
      body: JSON.stringify({
        source: "template",
        templateId: "ctx_wfa",
        name: "Review metadata fixture",
        question: "Can this request proceed?",
      }),
    })
  ).json();
  const job = await (
    await fetch(
      `http://fixture.internal/v1/contexts/${created.id}/versions/${created.version}/agents/review:run`,
      { method: "POST", headers, body: "{}" },
    )
  ).json();
  await fetch(
    `http://fixture.internal/v1/proposals/${job.proposals[0].id}:accept`,
    { method: "POST", headers, body: "{}" },
  );
  const detail = await (
    await fetch(`http://fixture.internal/v1/contexts/${created.id}`, {
      headers,
    })
  ).json();
  expect(detail.assembly.describeAccepted).toBe(false);
});

it("returns typed bindings and field lists, and sample reads do not mutate the artifact", async () => {
  const headers = await login("owner@context.local");
  const created = await (
    await fetch("http://fixture.internal/v1/contexts", {
      method: "POST",
      headers,
      body: JSON.stringify({
        source: "template",
        templateId: "ctx_wfa",
        name: "Mapping sample fixture",
        question: "Can this request proceed?",
      }),
    })
  ).json();
  const bindings = await (
    await fetch(
      `http://fixture.internal/v1/contexts/${created.id}/versions/${created.version}/bindings`,
      { headers },
    )
  ).json();
  expect(Array.isArray(bindings)).toBe(true);
  expect(bindings[0]).toHaveProperty("termId");
  const fields = await (
    await fetch("http://fixture.internal/v1/data-products/dp_hris/fields", {
      headers,
    })
  ).json();
  expect(Array.isArray(fields)).toBe(true);
  expect(fields[0]).toHaveProperty("type");
  const result = await (
    await fetch(
      `http://fixture.internal/v1/contexts/${created.id}/versions/${created.version}/bindings/g_tenure:sample`,
      {
        method: "POST",
        headers,
        body: JSON.stringify({
          employeeId: "E1042",
          target: { kind: "question" },
          input: 0,
        }),
      },
    )
  ).json();
  expect(result.available).toBe(true);
  expect(result.value).toBe(0);
  const detail = await (
    await fetch(`http://fixture.internal/v1/contexts/${created.id}`, {
      headers,
    })
  ).json();
  expect(detail.assembly.revision).toBe(created.assembly.revision);
  expect(detail.assembly.tests).toBeNull();
});

it("does not turn changed expectations into passing recorded fixture evidence", async () => {
  const headers = await login("owner@context.local");
  const created = await (
    await fetch("http://fixture.internal/v1/contexts", {
      method: "POST",
      headers,
      body: JSON.stringify({
        source: "template",
        templateId: "ctx_wfa",
        name: "Recorded evidence audit",
        question: "Can this proceed?",
      }),
    })
  ).json();
  const examples = structuredClone(created.assembly.examples);
  examples[0].expected = "no";
  const patched = await fetch(
    `http://fixture.internal/v1/contexts/${created.id}/versions/${created.version}/test`,
    {
      method: "PATCH",
      headers,
      body: JSON.stringify({
        revision: created.assembly.revision,
        patch: { examples },
      }),
    },
  );
  expect(patched.ok).toBe(true);
  const result = await (
    await fetch(
      `http://fixture.internal/v1/contexts/${created.id}/versions/${created.version}/tests:run`,
      { method: "POST", headers, body: "{}" },
    )
  ).json();
  expect(result.results[0].actual).toBe("yes_with_conditions");
  expect(result.results[0].pass).toBe(false);
  expect(result.pass).toBeLessThan(result.total);
  expect(result.coverage.complete).toBe(false);
  const readiness = await (
    await fetch(
      `http://fixture.internal/v1/contexts/${created.id}/versions/${created.version}/readiness`,
      { headers },
    )
  ).json();
  expect(
    readiness.blockers.some(
      (blocker: { id: string }) => blocker.id === "tests",
    ),
  ).toBe(true);
});
