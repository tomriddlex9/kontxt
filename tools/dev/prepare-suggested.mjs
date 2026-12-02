/** Prepare a real, repeatable signed synthetic handoff for browser acceptance. */
import { sign, createPrivateKey, randomUUID } from "node:crypto";
import {
  readFileSync,
  writeFileSync,
  mkdirSync,
  appendFileSync,
  existsSync,
} from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { setTimeout } from "node:timers/promises";

const root = fileURLToPath(new URL("../../", import.meta.url));
if (existsSync(resolve(root, ".env")))
  process.loadEnvFile(resolve(root, ".env"));
if (
  !["development", "test"].includes(process.env.APP_ENV ?? "development") ||
  process.env.LOCAL_FIXTURES !== "true"
)
  throw Error(
    "This acceptance helper requires explicitly enabled local fixtures.",
  );
const base = process.env.STUDIO_API_URL ?? "http://localhost:18000";
const seed = JSON.parse(
  readFileSync(resolve(root, "db/seed/demo.json"), "utf8"),
);
const name = "Signed Suggested acceptance " + randomUUID().slice(0, 8);
const event = {
  specversion: "1.0",
  id: "evt_" + randomUUID(),
  type: "handoff.created",
  source: "helio-kp",
  time: new Date().toISOString(),
  data: {
    name,
    domain: "HR",
    pins: seed.contexts.find((context) => context.id === "ctx_wfa").pins,
  },
};
const encode = (value) =>
  Buffer.from(JSON.stringify(value)).toString("base64url");
const unsigned =
  encode({ alg: "EdDSA", typ: "JWT", kid: "local-egress" }) +
  "." +
  encode(event);
const signature =
  unsigned +
  "." +
  sign(
    null,
    Buffer.from(unsigned),
    createPrivateKey(
      readFileSync(resolve(root, ".local/keys/egress-private.pem")),
    ),
  ).toString("base64url");
let token;
async function request(path, method = "GET", body, extraHeaders = {}) {
  const response = await fetch(base + path, {
    method,
    headers: {
      "content-type": "application/json",
      ...(token ? { authorization: "Bearer " + token } : {}),
      ...extraHeaders,
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    signal: AbortSignal.timeout(15000),
  });
  if (!response.ok)
    throw Error(
      "Local Suggested acceptance setup was rejected; check correlated service logs.",
    );
  return response.json();
}
let previous;
try {
  token = (
    await request("/v1/auth/login", "POST", {
      email: "admin@context.local",
      password: process.env.SEED_ADMIN_PASSWORD,
    })
  ).session_token;
  const settings = await request("/v1/settings");
  previous = {
    agentsEnabled: settings.agentsEnabled,
    egressEnabled: settings.egressEnabled,
  };
  await request("/v1/settings", "PATCH", {
    agentsEnabled: true,
    egressEnabled: true,
  });
  const accepted = await request("/v1/egress/events", "POST", event, {
    "x-signature": signature,
  });
  if (accepted.status !== "applied")
    throw Error("The signed acceptance handoff did not apply.");
  let detail;
  for (let attempt = 0; attempt < 300; attempt++) {
    const context = (await request("/v1/contexts")).find(
      (entry) => entry.name === name,
    );
    if (context) {
      detail = await request("/v1/contexts/" + context.id);
      if (
        new Set(detail.assembly.proposals.map((proposal) => proposal.agent))
          .size === 9
      )
        break;
    }
    await setTimeout(200);
  }
  if (
    !detail ||
    detail.state !== "suggested" ||
    detail.suggestedFrom !== "handoff" ||
    detail.assembly.steps.describe.templateId !== "ctx_wfa" ||
    detail.assembly.examples.length !== 11 ||
    detail.assembly.describeAccepted ||
    detail.assembly.confirmedRules.length ||
    detail.assembly.tests ||
    detail.assembly.approvals.length ||
    new Set(detail.assembly.proposals.map((proposal) => proposal.agent))
      .size !== 9
  )
    throw Error(
      "Signed Suggested draft did not preserve its unreviewed authoring baseline.",
    );
  const result = {
    contextId: detail.id,
    eventId: event.id,
    agents: 9,
    authoredExamples: 11,
  };
  mkdirSync(resolve(root, ".local"), { recursive: true });
  writeFileSync(
    resolve(root, ".local/suggested-context.json"),
    JSON.stringify(result) + "\n",
  );
  if (process.env.GITHUB_ENV)
    appendFileSync(
      process.env.GITHUB_ENV,
      `E2E_SUGGESTED_CONTEXT_ID=${detail.id}\n`,
    );
  console.log(JSON.stringify(result));
} finally {
  try {
    if (token && previous) await request("/v1/settings", "PATCH", previous);
  } finally {
    if (token) await request("/v1/auth/logout", "POST");
  }
}
