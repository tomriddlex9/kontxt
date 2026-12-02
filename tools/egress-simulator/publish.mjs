/** Publish a signed synthetic CloudEvent; no Helio credentials or real data used. */
import { loadEnvFile } from "node:process";
import { readFileSync, existsSync } from "node:fs";
import { createPrivateKey, sign, randomUUID } from "node:crypto";
if (existsSync(".env")) loadEnvFile(".env");
const seed = JSON.parse(readFileSync("db/seed/demo.json", "utf8"));
const kind = process.argv[2] || "kp.version.published";
const kp = structuredClone(seed.kps[0]);
if (kind === "kp.version.published") {
  const parts = kp.version.split(".").map(Number);
  kp.version = process.argv[3] || `${parts[0]}.${(parts[1] || 0) + 1}`;
}
const variants = {
  "kp.version.published": { kp },
  "kp.version.retired": { kp_id: kp.id, version: kp.version },
  "kp.review_by.changed": {
    kp_id: kp.id,
    version: kp.version,
    review_by: "2027-06-01",
  },
  "handoff.created": {
    name: "Work from abroad after leave",
    domain: "HR",
    pins: seed.contexts.find((c) => c.id === "ctx_wfa").pins,
  },
};
if (!variants[kind])
  throw Error(
    "Choose a supported CloudEvent type: " + Object.keys(variants).join(", "),
  );
const event = {
  specversion: "1.0",
  id: "evt_" + randomUUID(),
  type: kind,
  source: "helio-kp",
  time: new Date().toISOString(),
  data: variants[kind],
};
const b64 = (x) => Buffer.from(JSON.stringify(x)).toString("base64url");
const unsigned =
  b64({ alg: "EdDSA", kid: "local-egress", typ: "JWT" }) + "." + b64(event);
const privateKey = createPrivateKey(
  readFileSync(".local/keys/egress-private.pem"),
);
const signature =
  unsigned +
  "." +
  sign(null, Buffer.from(unsigned), privateKey).toString("base64url");
const response = await fetch(
  (process.env.STUDIO_API_URL || "http://localhost:18000") +
    "/v1/egress/events",
  {
    method: "POST",
    headers: { "content-type": "application/json", "x-signature": signature },
    body: JSON.stringify(event),
  },
);
if (!response.ok)
  throw Error(`Egress rejected (${response.status}): ${await response.text()}`);
console.log(JSON.stringify(await response.json(), null, 2));
