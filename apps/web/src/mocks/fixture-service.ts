import { readFileSync, writeFileSync, renameSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
/** Explicit development fixtures. This adapter never runs in production and never evaluates policy rules. */
import { http, HttpResponse } from "msw";
import { projectAssemblyPatch } from "@/lib/api/assembly-patch";
import { z } from "zod";
import seed from "./fixtures/demo.json";
import { recordedManifest } from "./recorded-manifests";
import {
  ContextSchema,
  KpSchema,
  DataProductSchema,
  GlossaryTermSchema,
  EmployeeSchema,
  InboxItemSchema,
  ExampleSchema,
  PreviewRequestSchema,
  DataProductWriteSchema,
  GlossaryWriteSchema,
  CreateApiClientSchema,
  UpdateApiClientSchema,
  ProposalChangeSchema,
  MappingSchema,
  ManifestRuleSchema,
  MappingSampleRequestSchema,
} from "@/lib/contracts/schemas";
import type {
  AppUser,
  ContextDetail,
  AssemblyState,
  ContextPackage,
  Readiness,
  Settings,
  Approval,
  AdminUser,
  AgentRunSummary,
  Proposal,
  Context,
  DataProduct,
  GlossaryTerm,
  ExceptionCase,
  ApiClient,
  RuntimeContext,
} from "@/lib/contracts/models";
const kps = seed.kps.map((x) => KpSchema.parse(x));
const initialProducts = seed.dataProducts.map((x) =>
  DataProductSchema.parse(x),
);
const initialGlossary = seed.glossary.map((x) => GlossaryTermSchema.parse(x));
const employees = seed.employees.map((x) => EmployeeSchema.parse(x));
const data = seed as unknown as Record<string, unknown>;
const examples = z
  .record(z.string(), ExampleSchema.array())
  .safeParse(data.examples);
const authored = examples.success ? examples.data : {};
const initialUsers: AdminUser[] = [
  {
    id: "usr_admin",
    email: "admin@context.local",
    name: "Fixture administrator",
    employeeId: null,
    roles: ["admin"],
    domains: ["HR", "IT", "Finance"],
    mustChangePassword: false,
    active: true,
  },
  {
    id: "usr_owner",
    email: "owner@context.local",
    name: "Fixture owner",
    employeeId: null,
    roles: ["context_owner", "policy_owner"],
    domains: ["HR", "IT"],
    mustChangePassword: false,
    active: true,
  },
  {
    id: "usr_reviewer",
    email: "reviewer@context.local",
    name: "Fixture reviewer",
    employeeId: null,
    roles: ["reviewer", "policy_owner"],
    domains: ["HR", "IT"],
    mustChangePassword: false,
    active: true,
  },
  {
    id: "usr_data",
    email: "data@context.local",
    name: "Fixture data owner",
    employeeId: null,
    roles: ["data_owner"],
    domains: ["HR", "IT"],
    mustChangePassword: false,
    active: true,
  },
  ...employees.map((employee) => ({
    id: `usr_${employee.id}`,
    email: `${employee.name.split(" ")[0].toLowerCase()}@context.local`,
    name: employee.name,
    employeeId: employee.id,
    roles: ["asker"],
    domains: ["HR"],
    mustChangePassword: false,
    active: true,
  })),
];
const initialRuntime: RuntimeContext[] = seed.contexts
  .filter((context) => ["ctx_wfa", "ctx_pl_elig"].includes(context.id))
  .map((context) => ({
    id: context.id,
    name: context.name,
    version: context.version,
  }));
interface FixtureState {
  users: AdminUser[];
  sessions: Map<string, AppUser>;
  contexts: Map<string, ContextDetail>;
  packages: Map<string, ContextPackage>;
  approvals: Approval[];
  inbox: ReturnType<typeof InboxItemSchema.parse>[];
  agentRuns: AgentRunSummary[];
  agentProposals: Map<string, Proposal[]>;
  settings: Settings;
  products: DataProduct[];
  glossary: GlossaryTerm[];
  exceptions: ExceptionCase[];
  apiClients: ApiClient[];
  runtime: RuntimeContext[];
  capabilities: string[];
}
const registry = globalThis as typeof globalThis & {
  __contextStudioFixtures?: FixtureState;
};
const state: FixtureState = (registry.__contextStudioFixtures ??= {
  users: initialUsers,
  products: initialProducts,
  glossary: initialGlossary,
  exceptions: [],
  apiClients: [],
  runtime: structuredClone(initialRuntime),
  capabilities: ["ctx_wfa", "ctx_pl_elig"],
  sessions: new Map(),
  contexts: new Map(),
  packages: new Map(),
  approvals: [],
  inbox: seed.inbox.map((x) => InboxItemSchema.parse(x)),
  agentRuns: [],
  agentProposals: new Map(),
  settings: {
    reviewDays: 90,
    maxChainDepth: 2,
    autoAcceptRegistryMappings: false,
    agentsEnabled: true,
    egressEnabled: false,
    agentAdapter: "deterministic-development",
  },
});
state.apiClients ??= [];
state.runtime ??= structuredClone(initialRuntime);
state.capabilities ??= ["ctx_wfa", "ctx_pl_elig"];
const {
  users,
  sessions,
  contexts,
  packages,
  approvals,
  inbox,
  agentRuns,
  agentProposals,
  settings,
  products,
  glossary,
  exceptions,
  apiClients,
  runtime: runtimeCatalog,
  capabilities,
} = state;
const uid = (prefix: string) => `${prefix}_${crypto.randomUUID()}`;
const publicUser = (user: AppUser): AppUser => ({
  id: user.id,
  email: user.email,
  name: user.name,
  employeeId: user.employeeId,
  roles: user.roles,
  domains: user.domains,
  mustChangePassword: user.mustChangePassword,
});
const contextSummary = (value: ContextDetail): Context => {
  const { assembly: _assembly, versions: _versions, ...summary } = value;
  return summary;
};
const manager = (user: AppUser) => user.roles.some((role) => role !== "asker");
function assembly(id: string, pins: ContextDetail["pins"]): AssemblyState {
  const terms = glossary.filter((term) =>
    term.sourceKps.some((kp) => pins.some((pin) => pin.kpId === kp)),
  );
  return {
    revision: 1,
    describeAccepted: false,
    confirmedRules: [],
    mappings: Object.fromEntries(
      terms.map((term) => [
        term.id,
        { termId: term.id, target: term.target, status: term.status },
      ]),
    ),
    accessRequested: [],
    accessGrants: {},
    conflict: pins.length > 1 ? null : "keep_pinned",
    chainAccepted: false,
    tests: null,
    submitted: false,
    steps: {
      describe: {
        sampleQuestions: [
          "Can this employee request leave?",
          "Which conditions apply?",
          "What facts are needed?",
        ],
      },
    },
    examples: structuredClone(
      authored[id] ?? [
        {
          id: "fixture_yes",
          label: "Approved fixture",
          input: { employee_id: "E1042", days: 5, start_date: "2026-12-14" },
          expected: "yes_with_conditions",
        },
      ],
    ),
    approvals: [],
    proposals: [],
  };
}
for (const input of contexts.size === 0 ? seed.contexts : []) {
  const context = ContextSchema.parse(input);
  contexts.set(context.id, {
    ...context,
    assembly: assembly(context.id, context.pins),
    versions: [{ version: context.version, state: context.state }],
  });
}
function readiness(context: ContextDetail): Readiness {
  const blockers: Readiness["blockers"] = [];
  const add = (
    id: string,
    step: Readiness["blockers"][number]["step"],
    text: string,
    fix = "Review",
  ) => blockers.push({ id, step, text, fix, action: step });
  const a = context.assembly;
  if (!a.describeAccepted)
    add("describe", "describe", "Review the proposed question", "Review draft");
  for (const pin of context.pins) {
    const kp = kps.find((k) => k.id === pin.kpId);
    for (const rule of kp?.rules ?? [])
      if (
        pin.ruleIds.includes(rule.id) &&
        !a.confirmedRules.includes(`${pin.kpId}:${rule.id}`)
      )
        add(
          `rule:${rule.id}`,
          "knowledge",
          `Confirm Rule ${rule.n}`,
          "Check rule",
        );
  }
  for (const mapping of Object.values(a.mappings))
    if (mapping.status !== "confirmed")
      add(
        `mapping:${mapping.termId}`,
        "data",
        "Confirm every required mapping",
        "Map it",
      );
  for (const id of context.dataProducts) {
    const product = products.find((p) => p.id === id);
    if (product?.access !== "granted" && a.accessGrants[id]?.live !== "granted")
      add(
        `access:${id}`,
        "data",
        `Live access to ${product?.name ?? id} is required`,
        "Request access",
      );
  }
  if (a.conflict === null) add("conflict", "logic", "Record policy precedence");
  if (!a.tests || a.tests.pass !== a.tests.total || !a.tests.coverage.complete)
    add(
      "tests",
      "test",
      "Run and pass the complete recorded fixture cases",
      "Run examples",
    );
  return { ready: blockers.length === 0, blockers };
}
// Next development can load route and RSC modules in separate realms. A local,
// process-scoped synthetic snapshot keeps SSR, refreshes and mutations coherent.
const snapshot = join(tmpdir(), `context-studio-fixtures-${process.pid}.json`);
function persist() {
  const target = `${snapshot}.tmp`;
  writeFileSync(
    target,
    JSON.stringify({
      ...state,
      sessions: [...sessions],
      contexts: [...contexts],
      packages: [...packages],
      agentProposals: [...agentProposals],
    }),
    { mode: 0o600 },
  );
  renameSync(target, snapshot);
}
function hydrate() {
  if (!existsSync(snapshot)) return;
  const saved = JSON.parse(readFileSync(snapshot, "utf8")) as {
    users: AdminUser[];
    sessions: [string, AppUser][];
    contexts: [string, ContextDetail][];
    packages: [string, ContextPackage][];
    approvals: Approval[];
    inbox: typeof inbox;
    agentRuns: AgentRunSummary[];
    agentProposals: [string, Proposal[]][];
    settings: Settings;
    products?: DataProduct[];
    glossary?: GlossaryTerm[];
    exceptions?: ExceptionCase[];
    apiClients?: ApiClient[];
    runtime?: RuntimeContext[];
    capabilities?: string[];
  };
  users.splice(0, users.length, ...saved.users);
  sessions.clear();
  for (const [key, user] of saved.sessions)
    sessions.set(
      key,
      key.startsWith("fixture_preview")
        ? user
        : publicUser(users.find((u) => u.id === user.id) ?? user),
    );
  contexts.clear();
  for (const [key, value] of saved.contexts) contexts.set(key, value);
  packages.clear();
  for (const [key, value] of saved.packages) packages.set(key, value);
  approvals.splice(0, approvals.length, ...saved.approvals);
  for (const context of contexts.values())
    if (context.assembly.submitted)
      context.assembly.approvals = approvals.filter(
        (a) => a.contextId === context.id && a.version === context.version,
      );
  inbox.splice(0, inbox.length, ...saved.inbox);
  agentRuns.splice(0, agentRuns.length, ...saved.agentRuns);
  agentProposals.clear();
  for (const [key, value] of saved.agentProposals)
    agentProposals.set(key, value);
  Object.assign(settings, saved.settings);
  products.splice(0, products.length, ...(saved.products ?? initialProducts));
  glossary.splice(0, glossary.length, ...(saved.glossary ?? initialGlossary));
  exceptions.splice(0, exceptions.length, ...(saved.exceptions ?? []));
  apiClients.splice(0, apiClients.length, ...(saved.apiClients ?? []));
  runtimeCatalog.splice(
    0,
    runtimeCatalog.length,
    ...(saved.runtime ?? initialRuntime),
  );
  capabilities.splice(
    0,
    capabilities.length,
    ...(saved.capabilities ?? ["ctx_wfa", "ctx_pl_elig"]),
  );
}
const response = (value: unknown, status = 200) => {
  persist();
  return HttpResponse.json(value as Record<string, unknown>, { status });
};
const fail = (message: string, status = 403) =>
  response(
    { code: status === 404 ? "not_found" : "forbidden", message },
    status,
  );
function subject(request: Request) {
  return sessions.get(
    request.headers.get("authorization")?.replace("Bearer ", "") ?? "",
  );
}
export const fixtureServiceHandlers = [
  http.all("*/v1/*", async ({ request }) => {
    const url = new URL(request.url);
    const path = url.pathname.replace(/^\/v1\//, "");
    const method = request.method;
    const body: Record<string, unknown> =
      method === "GET"
        ? {}
        : ((await request.json().catch(() => ({}))) as Record<string, unknown>);
    hydrate();
    if (path === "auth/login") {
      const user = users.find((u) => u.email === body.email && u.active);
      if (!user || body.password !== "fixture-password")
        return fail(
          "Fixture mode uses a seeded email and fixture-password.",
          401,
        );
      const token = uid("fixture_session");
      sessions.set(token, publicUser(user));
      return response({ session_token: token, user: publicUser(user) });
    }
    const user = subject(request);
    if (!user) return fail("Sign in using a fixture account.", 401);
    if (path === "auth/preview") {
      if (
        !user.roles.some((role) =>
          ["admin", "domain_admin", "context_owner", "reviewer"].includes(role),
        )
      )
        return fail("A design role is required to preview.");
      const parsed = PreviewRequestSchema.safeParse(body);
      if (!parsed.success)
        return fail("Choose a person using the preview contract.", 422);
      const target = users.find(
        (u) => u.active && u.employeeId === body.employeeId,
      );
      if (
        !target ||
        !target.domains.some((domain) => user.domains.includes(domain))
      )
        return fail("The selected person is outside your scope.");
      const token = uid("fixture_preview");
      sessions.set(token, {
        ...publicUser(user),
        employeeId: target.employeeId,
        roles: ["asker"],
        domains: target.domains.filter((domain) =>
          user.domains.includes(domain),
        ),
      });
      return response({ access_token: token });
    }
    if (path === "data-owners")
      return response(
        users
          .filter(
            (u) =>
              u.active &&
              u.roles.includes("data_owner") &&
              u.domains.some((domain) => user.domains.includes(domain)),
          )
          .map(publicUser),
      );
    if (path === "data-products" && method === "GET") return response(products);
    if (
      (path === "data-products" && method === "POST") ||
      (path.startsWith("data-products/") && method === "PUT")
    ) {
      if (
        !user.roles.some((role) =>
          ["admin", "domain_admin", "data_owner"].includes(role),
        )
      )
        return fail("A data owner is required.");
      const parsed = DataProductWriteSchema.safeParse(body);
      if (!parsed.success) return fail("Provide valid product metadata.", 422);
      const index = products.findIndex((p) => p.id === parsed.data.product.id);
      if (
        parsed.data.product.access !==
        (index >= 0 ? products[index].access : "none")
      )
        return fail("Catalog edits cannot grant access.", 422);
      if (index >= 0) products[index] = parsed.data.product;
      else products.push(parsed.data.product);
      return response(parsed.data.product);
    }
    if (path.startsWith("data-products/") && method === "GET") {
      const product = products.find((p) => p.id === path.split("/")[1]);
      return product
        ? response(
            path.endsWith("/fields")
              ? product.tables.flatMap((table) => table.fields)
              : product,
          )
        : fail("Data product not found.", 404);
    }
    if (path === "glossary" && method === "GET") return response(glossary);
    if (
      (path === "glossary" && method === "POST") ||
      (path.startsWith("glossary/") && method === "PUT")
    ) {
      if (
        !user.roles.some((role) =>
          ["admin", "domain_admin", "data_owner"].includes(role),
        )
      )
        return fail("A data owner is required.");
      const parsed = GlossaryWriteSchema.safeParse(body);
      if (!parsed.success)
        return fail("Provide valid business term metadata.", 422);
      const index = glossary.findIndex((t) => t.id === parsed.data.term.id);
      if (index >= 0) glossary[index] = parsed.data.term;
      else glossary.push(parsed.data.term);
      return response(parsed.data.term);
    }
    if (path === "exceptions") return response(manager(user) ? exceptions : []);
    if (path.startsWith("exceptions/") && path.endsWith(":assign")) {
      const item = exceptions.find(
        (item) => item.id === path.split("/")[1].split(":")[0],
      );
      const owner = users.find(
        (u) => u.id === body.ownerId && u.roles.includes("data_owner"),
      );
      if (!item || !owner || !manager(user))
        return fail("Choose an available data owner.");
      item.ownerId = owner.id;
      item.owner = owner.name;
      item.status = "assigned";
      return response(item);
    }
    if (path.startsWith("exceptions/") && path.endsWith(":resolve")) {
      const item = exceptions.find(
        (item) => item.id === path.split("/")[1].split(":")[0],
      );
      const evidence = packages.get(String(body.runId));
      if (
        !item ||
        !evidence ||
        !manager(user) ||
        evidence.missing.some((m) => m.fact === item.fact) ||
        !evidence.facts.some((f) => f.term === item.fact && f.value !== null)
      )
        return fail("A new run with this resolved fact is required.", 409);
      item.status = "fixed";
      item.resolvedRunId = evidence.run_id;
      item.resolution = String(body.reason);
      return response(item);
    }
    if (path.startsWith("feedback/") && path.endsWith(":resolve")) {
      const item = inbox.find((i) => i.id === path.split("/")[1].split(":")[0]);
      if (!item || !manager(user))
        return fail("The Context owner must resolve feedback.");
      item.group = "done";
      return response({ resolved: true, inboxId: item.id });
    }
    if (path === "settings/egress")
      return response({ configured: false, transport: "signed-http-snapshot" });
    if (path === "auth/me")
      return response({
        user: publicUser(user),
        access_token: request.headers
          .get("authorization")
          ?.replace("Bearer ", ""),
      });
    if (path === "auth/logout") {
      sessions.delete(
        request.headers.get("authorization")!.replace("Bearer ", ""),
      );
      return response({ ok: true });
    }
    if (path === "auth/change-password") {
      user.mustChangePassword = false;
      return response({ user });
    }
    if (path === "bootstrap") {
      const visibleEmployees = manager(user)
        ? employees
        : employees.filter((e) => e.id === user.employeeId);
      return response({
        contexts: [...contexts.values()]
          .filter(
            (c) =>
              user.domains.includes(c.domain) &&
              (manager(user) || c.state === "live"),
          )
          .map(contextSummary),
        kps,
        dataProducts: products,
        glossary,
        employees: visibleEmployees,
        inbox,
        runs: [...packages.values()]
          .filter((p) => manager(user) || p.caller_id === user.id)
          .map((p) => ({
            id: p.run_id,
            contextId: p.context.id,
            version: p.context.version,
            at: p.created_at,
            caller: user.name,
            mode: p.mode,
            question: p.wording ?? "Fixture run",
            outcome: p.outcome.value,
            outcomeType: p.outcome.type,
            outcomeStatus: p.outcome.status,
            latencyMs: 0,
          })),
        user: publicUser(user),
      });
    }
    if (path === "knowledge") return response(kps);
    if (path.startsWith("knowledge/")) {
      const id = path.split("/")[1];
      const v = url.searchParams.get("v");
      return response(
        seed.kpVersions.find((k) => k.id === id && k.version === v) ??
          kps.find((k) => k.id === id) ??
          {},
        200,
      );
    }
    if (path === "contexts" && method === "GET") {
      const runtimeOrigin = new URL(
        process.env.ORCHESTRATOR_URL ?? "http://localhost:18080",
      ).origin;
      if (url.origin === runtimeOrigin)
        return response(
          runtimeCatalog.filter((item) =>
            user.domains.includes(contexts.get(item.id)?.domain ?? ""),
          ),
        );
      return response([...contexts.values()].map(contextSummary));
    }
    if (path === "contexts" && method === "POST") {
      if (!manager(user)) return fail("A Context owner is required.");
      const template = contexts.get(String(body.templateId));
      const original = template ?? [...contexts.values()][0];
      const id = uid("ctx");
      const value: ContextDetail = {
        ...structuredClone(original),
        id,
        name: String(body.name),
        question: String(body.question),
        owner: user.name,
        state: "draft",
        version: "0.1.0",
        liveVersion: undefined,
        assembly: assembly(original.id, original.pins),
        versions: [{ version: "0.1.0", state: "draft" }],
      };
      contexts.set(id, value);
      if (capabilities.includes(original.id)) capabilities.push(id);
      return response(value, 201);
    }
    if (path === "approvals")
      return response(
        approvals.filter(
          (a) => a.approverId === user.id || user.roles.includes("admin"),
        ),
      );
    if (path === "access-requests")
      return response(
        user.roles.includes("data_owner")
          ? [...contexts.values()].flatMap((c) =>
              c.assembly.accessRequested.flatMap((id) =>
                (["test", "live"] as const)
                  .filter(
                    (env) => c.assembly.accessGrants[id]?.[env] !== "granted",
                  )
                  .map((env) => ({
                    contextId: c.id,
                    version: c.version,
                    productId: id,
                    productName: products.find((p) => p.id === id)?.name ?? id,
                    env,
                    requestedBy: "usr_owner",
                    approverId: user.id,
                  })),
              ),
            )
          : [],
      );
    if (path.startsWith("approvals/") && path.endsWith(":decide")) {
      const approval = approvals.find(
        (a) => a.id === path.split("/")[1].split(":")[0],
      );
      if (!approval) return fail("Approval not found.", 404);
      if (approval.approverId !== user.id)
        return fail("Only the scoped approver can act.");
      approval.result = body.result as Approval["result"];
      const local = contexts
        .get(approval.contextId)
        ?.assembly.approvals.find((row) => row.id === approval.id);
      if (local) local.result = approval.result;
      return response(approval);
    }
    if (path === "agent-runs") return response(agentRuns);
    if (/^agent-runs\/[^/]+$/.test(path)) {
      const job = agentRuns.find((job) => job.id === path.split("/")[1]);
      return job
        ? response({
            id: job.id,
            agent: job.agent,
            status: job.status,
            adapter: "deterministic-development",
            proposals: agentProposals.get(job.id) ?? [],
          })
        : fail("Agent job not found.", 404);
    }
    if (path.startsWith("agent-runs/") && path.endsWith("/events")) {
      const id = path.split("/")[1];
      const items = agentProposals.get(id) ?? [];
      const events =
        items
          .map(
            (proposal, index) =>
              `id: ${index + 1}\nevent: proposal\ndata: ${JSON.stringify(proposal)}\n\n`,
          )
          .join("") + `event: done\ndata: {"status":"done"}\n\n`;
      return new HttpResponse(events, {
        headers: { "content-type": "text/event-stream" },
      });
    }
    if (path === "egress/events") return response([]);
    if (path === "settings") {
      if (!user.roles.includes("admin"))
        return fail("An administrator is required.");
      if (method === "PATCH") Object.assign(settings, body);
      return response(settings);
    }
    if (path === "health")
      return response({
        status: "ok",
        storage: "connected",
        agentAdapter: "deterministic-development",
        productionIntegrations: false,
        runsStored: packages.size,
      });
    if (path === "audit") return response([]);
    if (path === "admin/api-clients" || path.startsWith("admin/api-clients/")) {
      if (!user.roles.includes("admin"))
        return fail("An administrator is required.");
      if (path === "admin/api-clients" && method === "GET")
        return response(apiClients);
      if (path === "admin/api-clients" && method === "POST") {
        const parsed = CreateApiClientSchema.safeParse(body);
        if (!parsed.success) return fail("Provide valid client scopes.", 422);
        const value = parsed.data;
        if (
          !value.domains.length ||
          !value.contextIds.length ||
          !value.employeeIds.length ||
          value.contextIds.some(
            (id) =>
              !contexts.has(id) ||
              !value.domains.includes(contexts.get(id)!.domain),
          ) ||
          value.employeeIds.some(
            (id) => !employees.some((person) => person.id === id),
          ) ||
          (value.rateLimitPerSecond ?? 20) < 1 ||
          (value.rateLimitPerSecond ?? 20) > 100
        )
          return fail(
            "Select explicit available Contexts, people, domains and rate 1 to 100.",
            422,
          );
        const client: ApiClient = {
          ...value,
          id: uid("client"),
          active: true,
          rateLimitPerSecond: value.rateLimitPerSecond ?? 20,
          grantVersion: 1,
          createdAt: new Date().toISOString(),
          syncStatus: "synced",
        };
        apiClients.push(client);
        return response(
          {
            client,
            clientSecret: `fixture-secret-not-for-production-${crypto.randomUUID()}`,
          },
          201,
        );
      }
      const client = apiClients.find(
        (value) => value.id === path.split("/")[2].split(":")[0],
      );
      if (!client) return fail("API client not found.", 404);
      if (path.endsWith(":rotate")) {
        client.grantVersion++;
        return response({
          client,
          clientSecret: `fixture-secret-not-for-production-${crypto.randomUUID()}`,
        });
      }
      if (method === "PATCH") {
        const parsed = UpdateApiClientSchema.safeParse(body);
        if (!parsed.success) return fail("Provide valid client changes.", 422);
        Object.assign(client, parsed.data);
        if (Object.keys(parsed.data).some((key) => key !== "name"))
          client.grantVersion++;
        return response(client);
      }
    }
    if (path === "admin/users") {
      if (!user.roles.includes("admin"))
        return fail("An administrator is required.");
      if (method === "POST") {
        const created: AdminUser = {
          id: uid("usr"),
          email: String(body.email),
          name: String(body.name),
          employeeId:
            typeof body.employeeId === "string" ? body.employeeId : null,
          roles: Array.isArray(body.roles) ? body.roles.map(String) : ["asker"],
          domains: Array.isArray(body.domains) ? body.domains.map(String) : [],
          mustChangePassword: true,
          active: true,
        };
        users.push(created);
        return response(created, 201);
      }
      return response(users);
    }
    if (path.startsWith("admin/users/")) {
      if (!user.roles.includes("admin"))
        return fail("An administrator is required.");
      const target = users.find((u) => u.id === path.split("/")[2]);
      if (!target) return fail("User unavailable.", 404);
      if (path.endsWith("/reset-password")) {
        target.mustChangePassword = true;
        return response({ ok: true });
      }
      for (const field of ["name", "roles", "domains", "active"])
        if (field in body) Object.assign(target, { [field]: body[field] });
      return response(target);
    }
    if (path.startsWith("runs/")) {
      const id = path.split("/")[1];
      const pkg = packages.get(id);
      if (!pkg || (!manager(user) && pkg.caller_id !== user.id))
        return fail("This run does not exist.", 404);
      if (path.endsWith("/feedback") || path.endsWith("/subscribe")) {
        inbox.push({
          id: uid("inbox"),
          group: "needs",
          kind: path.endsWith("/feedback") ? "feedback" : "cant_decide",
          title: path.endsWith("/feedback")
            ? "Review fixture feedback"
            : "Fixture notification subscription",
          reason: String(
            body.reason ?? "Notify when the missing fact is available",
          ),
          action: "Open run",
          href: `/contexts/${pkg.context.id}/runs/${id}`,
          at: new Date().toISOString(),
        });
        return response({ ok: true });
      }
      return response(pkg);
    }
    if (path.startsWith("inbox/") && path.endsWith(":done")) {
      const item = inbox.find((i) => i.id === path.split("/")[1].split(":")[0]);
      if (item) item.group = "done";
      return response({ ok: true });
    }
    const runtime =
      path === "ask" || /^contexts\/[^/]+:(run|resolve)$/.test(path);
    if (runtime) {
      const question = String(body.question ?? "");
      const inputs = {
        employee_id: user.employeeId ?? "E1042",
        days: 5,
        start_date: "2026-12-14",
        destination: "Dubai",
        abroad_days: 10,
        ...((body.inputs as Record<string, unknown>) ?? {}),
      };
      const named = employees.find((e) =>
        question.toLowerCase().includes(e.name.split(" ")[0].toLowerCase()),
      );
      if (named) inputs.employee_id = named.id;
      const employee = String(body.employee_id ?? inputs.employee_id);
      if (!manager(user) && employee !== user.employeeId)
        return fail("You may ask about yourself only.");
      const context =
        path === "ask"
          ? contexts.get(String(body.context_id ?? "ctx_wfa"))!
          : contexts.get(path.split("/")[1].split(":")[0]);
      if (!context) return fail("Context not found.", 404);
      if (!capabilities.includes(context.id))
        return fail("This scenario has no recorded runtime fixture.", 501);
      const recorded: Record<
        string,
        "yes_with_conditions" | "no" | "cant_decide"
      > = {
        E1042: "yes_with_conditions",
        E1107: "no",
        E1219: "no",
        E1301: "cant_decide",
      };
      const value = recorded[employee] ?? "cant_decide";
      const pkg: ContextPackage = {
        run_id: uid("run"),
        context: {
          id: context.id,
          name: context.name,
          version: context.version,
        },
        outcome: {
          type: "eligibility",
          value,
          status: value === "cant_decide" ? "cant_decide" : "answered",
        },
        conditions:
          value === "yes_with_conditions"
            ? [
                {
                  text: "Manager approval is required",
                  source: "Remote Work Policy · Rule 4",
                },
              ]
            : [],
        rules: [
          {
            id: "fixture_rule",
            kp: "Recorded fixture policy",
            text: "Synthetic recorded example",
            status:
              value === "cant_decide"
                ? "missing"
                : value === "no"
                  ? "not_met"
                  : "met",
            page: 1,
          },
        ],
        facts: [],
        missing:
          value === "cant_decide"
            ? [{ fact: "Laptop record", owner: "ISG" }]
            : [],
        citations: [{ kp: "Recorded fixture policy", version: "1.0", page: 1 }],
        trace_id: uid("trace"),
        wording:
          value === "cant_decide"
            ? "Can't decide: the laptop record is missing."
            : value === "no"
              ? "No. This is the recorded negative fixture."
              : "Yes, with conditions. This is the recorded positive fixture.",
        steps: [],
        inputs,
        created_at: new Date().toISOString(),
        caller_id: user.id,
        mode: "test",
      };
      packages.set(pkg.run_id, pkg);
      for (const missing of pkg.missing) {
        const id = `exc_${context.id}_${employee}`;
        const previous = exceptions.find((e) => e.id === id);
        if (previous) {
          previous.count++;
          previous.lastRunId = pkg.run_id;
          previous.lastSeen = new Date().toISOString();
        } else
          exceptions.push({
            id,
            contextId: context.id,
            fact: missing.fact,
            owner: missing.owner,
            ownerId: "usr_data",
            status: "assigned",
            count: 1,
            firstSeen: new Date().toISOString(),
            lastSeen: new Date().toISOString(),
            lastRunId: pkg.run_id,
            employeeId: employee,
          });
      }

      return response(pkg);
    }
    if (path.startsWith("contexts/")) {
      const id = path.split("/")[1].split(":")[0];
      const context = contexts.get(id);
      if (!context) return fail("Context not found.", 404);
      if (method !== "GET" && !manager(user))
        return fail("A Context owner is required.");
      if (path.endsWith("/readiness")) return response(readiness(context));
      if (path.includes("/bindings/") && path.endsWith(":sample")) {
        const parsed = MappingSampleRequestSchema.safeParse(body);
        if (!parsed.success)
          return fail("Provide a typed mapping sample request.", 422);
        const termId = path.split("/bindings/")[1].split(":")[0];
        const term = glossary.find((term) => term.id === termId);
        const person = employees.find(
          (person) => person.id === parsed.data.employeeId,
        );
        if (
          !manager(user) ||
          !term ||
          !Object.hasOwn(context.assembly.mappings, termId) ||
          !person
        )
          return fail("Use a scoped Context term and synthetic employee.", 403);
        const target = parsed.data.target;
        let value: unknown = null;
        let source = "Provided test input";
        let masked = false;
        if (target.kind === "none")
          return fail("Choose a candidate mapping before testing.", 422);
        if (target.kind === "question") {
          value = parsed.data.input;
          const valid =
            term.type === "number"
              ? typeof value === "number" && Number.isFinite(value)
              : term.type === "bool"
                ? typeof value === "boolean"
                : typeof value === "string" && value.length > 0;
          if (!valid)
            return response({
              termId,
              employeeId: person.id,
              source,
              available: false,
              value: null,
              masked: false,
              cached: false,
              reason: "invalid_input",
            });
        } else {
          const fieldId =
            target.kind === "field" ? target.fieldId : target.from;
          const product = products.find((product) =>
            product.tables.some((table) =>
              table.fields.some((field) => field.id === fieldId),
            ),
          );
          const field = product?.tables
            .flatMap((table) => table.fields)
            .find((field) => field.id === fieldId);
          if (!product || !field || !context.dataProducts.includes(product.id))
            return fail(
              "Select a field from this Context's declared data products.",
              422,
            );
          if (
            !["granted", "test"].includes(product.access) &&
            context.assembly.accessGrants[product.id]?.test !== "granted"
          )
            return fail(
              "Request scoped test access from the data owner before testing this source.",
              403,
            );
          if (target.kind === "field" && field.type !== term.type)
            return fail(
              "The selected field type does not match this business term.",
              422,
            );
          source = `Recorded MSW test fixture · ${product.name}`;
          const recorded: Record<string, unknown> = {
            "hris.employee.employee_id": person.id,
            "hris.employee.full_name": person.name,
            "hris.employee.date_of_joining": person.dateOfJoining,
            "hris.employee.employment_type": person.employmentType,
            "leave.leave_balance.employee_id": person.id,
            "leave.leave_balance.pl_balance": person.plBalance,
            "remote.remote_days.days_used": person.remoteDaysUsed,
            "device.device.assigned_to": person.id,
            "device.device.vpn_enrolled": person.laptopVpn,
          };
          if (target.kind === "derived") {
            if (
              target.from !== "hris.employee.date_of_joining" ||
              ![
                "days_since(hris.employee.date_of_joining)",
                "today - date_of_joining",
              ].includes(target.expr)
            )
              return fail(
                "No recorded fixture supports this derived candidate. Use integrated services.",
                422,
              );
            value = person.serviceDays;
          } else value = recorded[fieldId] ?? null;
          masked = Boolean(field.pii && target.kind === "field");
        }
        const available = value !== null && value !== undefined;
        return response({
          termId,
          employeeId: person.id,
          source,
          available,
          value: available ? (masked ? "[Masked personal data]" : value) : null,
          masked: available && masked,
          asOf: new Date().toISOString(),
          cached: false,
          ...(!available ? { reason: "missing" } : {}),
        });
      }
      if (path.endsWith("/bindings")) {
        if (method === "GET")
          return response(Object.values(context.assembly.mappings));
        if (method === "PUT") {
          if (
            ["live", "expiring", "in_review", "retired"].includes(context.state)
          )
            return fail("Open an editable working copy.", 409);
          const parsed = MappingSchema.array().safeParse(body.bindings);
          if (!parsed.success) return fail("Provide valid mappings.", 422);
          if (body.revision && body.revision !== context.assembly.revision)
            return fail("Refresh this changed working copy.", 409);
          if (
            new Set(parsed.data.map((mapping) => mapping.termId)).size !==
            parsed.data.length
          )
            return fail("Provide one mapping per term.", 422);
          context.assembly.mappings = Object.fromEntries(
            parsed.data.map((mapping) => [mapping.termId, mapping]),
          );
          context.assembly.revision++;
          context.assembly.tests = null;
          context.assembly.approvals = [];
          return response(context);
        }
      }
      if (path.endsWith("/manifest")) {
        if (
          !manager(user) ||
          (!user.roles.includes("admin") &&
            !user.domains.includes(context.domain))
        )
          return fail(
            "A scoped design role is required to inspect a Manifest.",
            403,
          );
        const match = /^contexts\/[^/]+\/versions\/([^/]+)\/manifest$/.exec(
          path,
        );
        const manifest =
          method === "GET" && match
            ? recordedManifest(context, match[1])
            : null;
        return manifest
          ? response(manifest)
          : fail(
              "This version has no recorded signed fixture artifact. Use integrated services for new publications.",
              404,
            );
      }

      if (path.includes("/access/") && path.endsWith(":decide")) {
        if (!user.roles.includes("data_owner"))
          return fail("Only the data owner can grant access.");
        const product = path.split("/access/")[1].split(":")[0];
        context.assembly.accessGrants[product] = {
          ...context.assembly.accessGrants[product],
          [String(body.env)]: body.result,
        };
        return response(context);
      }
      if (path.endsWith("/tests:run")) {
        const cases = context.assembly.examples;
        const stable = (value: unknown): string => {
          if (Array.isArray(value)) return `[${value.map(stable).join(",")}]`;
          if (value && typeof value === "object")
            return `{${Object.entries(value)
              .sort(([left], [right]) => left.localeCompare(right))
              .map(([key, entry]) => `${JSON.stringify(key)}:${stable(entry)}`)
              .join(",")}}`;
          return JSON.stringify(value);
        };
        const baseline = seed.contexts.find(
          (candidate) => stable(candidate.pins) === stable(context.pins),
        );
        const recorded = baseline ? (authored[baseline.id] ?? []) : [];
        const results = cases.map((example) => {
          const golden = recorded.find(
            (entry) => stable(entry.input) === stable(example.input),
          );
          return {
            ...example,
            actual: golden?.expected ?? null,
            actualStatus: golden?.expectedStatus,
            actualUnit: golden?.expectedUnit,
            pass: Boolean(
              golden &&
              stable(golden.expected) === stable(example.expected) &&
              golden.expectedStatus === example.expectedStatus &&
              golden.expectedUnit === example.expectedUnit,
            ),
            ms: 0,
            headline: golden
              ? "Recorded synthetic fixture response; no policy execution"
              : "No recorded response for this input; use integrated services",
          };
        });
        const complete =
          recorded.length > 0 &&
          recorded.every((golden) =>
            cases.some(
              (example) => stable(example.input) === stable(golden.input),
            ),
          ) &&
          results.every((result) => result.pass);
        context.assembly.tests = {
          pass: results.filter((result) => result.pass).length,
          total: cases.length,
          results,
          coverage: {
            complete,
            rules: {},
            outcomes: Object.fromEntries(
              [...new Set(results.map((result) => String(result.actual)))].map(
                (value) => [
                  value,
                  results.filter((result) => String(result.actual) === value)
                    .length,
                ],
              ),
            ),
          },
          artifactHash: `fixture:${context.assembly.revision}`,
        };
        return response(context.assembly.tests);
      }
      if (path.endsWith(":submit")) {
        if (!readiness(context).ready)
          return fail("Resolve readiness blockers before submitting.", 409);
        context.state = "in_review";
        context.assembly.submitted = true;
        const requests = [
          { user: "usr_owner", role: "context_owner" },
          { user: "usr_reviewer", role: "policy_owner" },
          { user: "usr_data", role: "data_owner" },
        ] as const;
        context.assembly.approvals = requests.map((r) => ({
          id: uid("approval"),
          contextId: context.id,
          version: context.version,
          approverId: r.user,
          approverName: users.find((u) => u.id === r.user)!.name,
          role: r.role,
          scope: [context.id],
          result: "pending",
          artifactHash: `fixture:${context.assembly.revision}`,
        }));
        approvals.push(...context.assembly.approvals);
        return response(context);
      }
      if (path.endsWith(":publish")) {
        if (
          !context.assembly.approvals.length ||
          context.assembly.approvals.some((a) => a.result !== "approved")
        )
          return fail("Every scoped approver must approve.", 409);
        context.state = "live";
        context.liveVersion = context.version;
        if (capabilities.includes(context.id)) {
          const entry = {
            id: context.id,
            name: context.name,
            version: context.version,
          };
          const index = runtimeCatalog.findIndex(
            (item) => item.id === context.id,
          );
          if (index >= 0) runtimeCatalog[index] = entry;
          else runtimeCatalog.push(entry);
        }
        return response(context);
      }
      if (path.endsWith(":upgrade")) {
        context.pins = context.pins.map((pin) =>
          pin.kpId === body.kpId
            ? { ...pin, version: String(body.version) }
            : pin,
        );
        context.assembly.tests = null;
        context.assembly.approvals = [];
        return response(context);
      }
      if (path.endsWith(":clone")) {
        const id = uid("ctx");
        const value: ContextDetail = {
          ...structuredClone(context),
          id,
          name: String(body.name ?? `${context.name} copy`),
          state: "draft",
          version: "0.1.0",
          liveVersion: undefined,
          assembly: assembly(context.id, context.pins),
          versions: [{ version: "0.1.0", state: "draft" }],
        };
        contexts.set(id, value);
        if (capabilities.includes(context.id)) capabilities.push(id);
        return response(value, 201);
      }
      if (path.endsWith(":retire")) {
        context.state = "retired";
        const index = runtimeCatalog.findIndex(
          (item) => item.id === context.id,
        );
        if (index >= 0) runtimeCatalog.splice(index, 1);
        return response(context);
      }
      if (path.endsWith(":withdraw")) {
        if (context.state !== "in_review" || !String(body.reason ?? "").trim())
          return fail(
            "Provide a reason for returning an awaiting-review version to draft.",
            409,
          );
        context.state = "draft";
        context.assembly.submitted = false;
        context.assembly.approvals = [];
        for (let index = approvals.length - 1; index >= 0; index--)
          if (
            approvals[index].contextId === context.id &&
            approvals[index].version === context.version
          )
            approvals.splice(index, 1);
        return response(context);
      }
      if (path.endsWith(":working-copy")) {
        context.state = "draft";
        context.version = `${context.version.split(".")[0]}.${Number(context.version.split(".")[1]) + 1}.0`;
        context.assembly.tests = null;
        context.assembly.approvals = [];
        context.assembly.submitted = false;
        return response(context);
      }
      if (path.includes("/agents/") && path.endsWith(":run")) {
        const agent = path.split("/agents/")[1].split(":")[0];
        const proposal: Proposal = {
          id: uid("proposal"),
          agent,
          subject: context.id,
          payload:
            agent === "intent"
              ? {
                  step: "describe",
                  patch: {
                    name: context.name,
                    question: context.question,
                    sampleQuestions: [context.question],
                    describeAccepted: true,
                  },
                }
              : agent === "knowledge"
                ? {
                    step: "knowledge",
                    patch: { pins: structuredClone(context.pins) },
                  }
                : agent === "mapping"
                  ? {
                      kind: "mapping",
                      mapping: structuredClone(
                        Object.values(context.assembly.mappings)[0],
                      ),
                    }
                  : agent === "logic"
                    ? { step: "logic", patch: { chainAccepted: true } }
                    : agent === "test"
                      ? {
                          step: "test",
                          patch: {
                            examples: structuredClone(
                              context.assembly.examples,
                            ),
                          },
                        }
                      : {
                          kind: "review_summary",
                          summary: { context: context.name },
                        },
          reason: "Recorded development proposal fixture",
          confidence: "medium",
          outcome: "open",
        };
        if (agent === "mapping") {
          const mapping = MappingSchema.safeParse(proposal.payload.mapping);
          if (mapping.success) proposal.subject = mapping.data.termId;
          else
            proposal.payload = {
              kind: "review_summary",
              summary: "No mapping fixture is available.",
            };
        }
        if (agent === "rule_compiler") {
          const pin = context.pins.find((pin) => pin.ruleIds.length);
          const kp = pin
            ? seed.kpVersions.find(
                (kp) => kp.id === pin.kpId && kp.version === pin.version,
              )
            : undefined;
          const rule = kp?.rules.find((rule) => pin?.ruleIds.includes(rule.id));
          proposal.subject =
            pin && rule ? `${pin.kpId}:${rule.id}` : context.id;
          proposal.payload =
            pin && rule && rule.cel
              ? {
                  kind: "compiled_rule",
                  cel: rule.cel,
                  source: {
                    kpId: pin.kpId,
                    version: pin.version,
                    ruleId: rule.id,
                  },
                }
              : { kind: "compilation_required" };
        }
        context.assembly.proposals.push(proposal);
        const id = uid("agent");
        agentRuns.push({
          id,
          agent,
          contextId: context.id,
          version: context.version,
          status: "done",
          at: new Date().toISOString(),
        });
        agentProposals.set(id, [proposal]);
        return response({
          id,
          agent,
          status: "done",
          adapter: "deterministic-development",
          proposals: [proposal],
        });
      }
      if (method === "PATCH") {
        if (
          ["live", "expiring", "in_review", "retired"].includes(context.state)
        )
          return fail(
            "Open an editable working copy before changing this artifact.",
            409,
          );
        const patch = (body.patch as Record<string, unknown>) ?? {};
        if (body.revision && body.revision !== context.assembly.revision)
          return fail("Refresh this changed working copy.", 409);
        for (const key of [
          "name",
          "question",
          "outcomeType",
          "outcomes",
          "inputs",
          "askers",
          "reviewBy",
          "callers",
          "pins",
          "dataProducts",
        ])
          if (key in patch) Object.assign(context, { [key]: patch[key] });
        for (const key of [
          "describeAccepted",
          "confirmedRules",
          "mappings",
          "accessRequested",
          "conflict",
          "chainAccepted",
          "examples",
        ])
          if (key in patch)
            Object.assign(context.assembly, { [key]: patch[key] });
        const step = path.split("/").at(-1)!;
        context.assembly.steps[step] = {
          ...context.assembly.steps[step],
          ...patch,
        };
        context.assembly.revision++;
        context.assembly.tests = null;
        return response(context);
      }
      return response(context);
    }
    if (path.startsWith("proposals/")) {
      const id = path.split("/")[1].split(":")[0];
      const context = [...contexts.values()].find((c) =>
        c.assembly.proposals.some((p) => p.id === id),
      );
      const proposal = context?.assembly.proposals.find((p) => p.id === id);
      if (!proposal) return fail("Proposal not found.", 404);
      if (
        !manager(user) ||
        !context ||
        ["live", "expiring", "in_review", "retired"].includes(context.state)
      )
        return fail(
          "Open an editable working copy before reviewing proposals.",
          409,
        );
      if (proposal.outcome !== "open")
        return fail("This proposal was already reviewed.", 409);
      if (path.endsWith(":reject")) {
        proposal.outcome = "rejected";
        return response(proposal);
      }
      let step = proposal.payload.step as
        import("@/lib/contracts/models").Blocker["step"] | undefined;
      let patch = proposal.payload.patch as Record<string, unknown> | undefined;
      let amendment:
        import("@/lib/contracts/models").ProposalChange | undefined;
      if (path.endsWith(":change")) {
        const parsed = ProposalChangeSchema.safeParse(body);
        if (!parsed.success)
          return fail("Provide a validated proposal change.", 422);
        amendment = parsed.data;
        if (amendment.revision !== context.assembly.revision)
          return fail("Refresh the changed working copy.", 409);
        if (proposal.payload.kind === "mapping") {
          const mappings = amendment.patch.mappings as
            Record<string, unknown> | undefined;
          if (
            amendment.step !== "data" ||
            Object.keys(amendment.patch).some((key) => key !== "mappings") ||
            !mappings ||
            Object.keys(mappings).some((key) => key !== proposal.subject)
          )
            return fail("Change only this proposal's mapping.", 422);
          const mapping = MappingSchema.safeParse(mappings[proposal.subject]);
          if (!mapping.success || mapping.data.termId !== proposal.subject)
            return fail("Provide the proposed term's mapping.", 422);
          patch = {
            mappings: {
              ...context.assembly.mappings,
              [proposal.subject]: mapping.data,
            },
          };
        } else if (proposal.payload.kind === "compiled_rule") {
          const rules = ManifestRuleSchema.array().safeParse(
            amendment.patch.compiledRules,
          );
          const source = proposal.payload.source as {
            kpId: string;
            version: string;
            ruleId: string;
          };
          if (
            amendment.step !== "knowledge" ||
            Object.keys(amendment.patch).some(
              (key) => key !== "compiledRules",
            ) ||
            !rules.success ||
            rules.data.length !== 1 ||
            rules.data[0].kp !== source.kpId ||
            rules.data[0].kp_version !== source.version ||
            rules.data[0].source_rule_id !== source.ruleId
          )
            return fail("Change only the exact pinned source rule.", 422);
          const existing = ManifestRuleSchema.array().safeParse(
            context.assembly.steps.knowledge?.compiledRules,
          );
          patch = {
            compiledRules: [
              ...(existing.success
                ? existing.data.filter((rule) => rule.id !== rules.data[0].id)
                : []),
              rules.data[0],
            ],
          };
        } else {
          if (
            amendment.step !== step ||
            !patch ||
            Object.keys(amendment.patch).some((key) => !(key in patch!))
          )
            return fail("Change only fields offered by this proposal.", 422);
          patch = amendment.patch;
        }
        step = amendment.step;
      } else if (proposal.payload.kind === "mapping") {
        const mapping = MappingSchema.safeParse(proposal.payload.mapping);
        if (!mapping.success || mapping.data.target.kind === "none")
          return fail("Choose a source before accepting this mapping.", 422);
        step = "data";
        patch = {
          mappings: {
            ...context.assembly.mappings,
            [mapping.data.termId]: { ...mapping.data, status: "confirmed" },
          },
        };
      }
      if (!amendment && proposal.payload.kind === "compilation_required")
        return fail(
          "Supply and test the exact rule before confirming it.",
          422,
        );
      if (!amendment && proposal.payload.kind === "compiled_rule") {
        step = "knowledge";
        patch = {
          confirmedRules: [
            ...new Set([...context.assembly.confirmedRules, proposal.subject]),
          ],
        };
      }
      if (step && patch) {
        const updated = projectAssemblyPatch(context, step, patch);
        updated.assembly.revision++;
        updated.assembly.tests = null;
        updated.assembly.approvals = [];
        const changed = updated.assembly.proposals.find(
          (item) => item.id === id,
        )!;
        changed.outcome = amendment ? "changed" : "accepted";
        if (amendment) changed.amendment = amendment;
        contexts.set(context.id, updated);
        return response(changed);
      }
      proposal.outcome = "accepted";
      return response(proposal);
    }
    return fail(
      "This operation has no recorded fixture. Use integrated services for this scenario.",
      501,
    );
  }),
];
