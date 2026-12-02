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
