import { createHash, sign, createPrivateKey } from "node:crypto";
import { readFileSync, readdirSync, mkdirSync, writeFileSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
const root = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const key = createPrivateKey(
  readFileSync(
    process.env.MANIFEST_PRIVATE_KEY_PATH ||
      resolve(root, ".local/keys/manifest-private.pem"),
  ),
);
const sourceDir = resolve(root, "services/orchestrator/manifests");
const outputDir = resolve(root, ".local/manifests");
mkdirSync(outputDir, { recursive: true });
const canonical = (value) => JSON.stringify(sort(value));
function sort(value) {
  return Array.isArray(value)
    ? value.map(sort)
    : value && typeof value === "object"
      ? Object.fromEntries(
          Object.keys(value)
            .sort()
            .map((k) => [k, sort(value[k])]),
        )
      : value;
}
const b64 = (value) => Buffer.from(value).toString("base64url");
let count = 0;
for (const name of readdirSync(sourceDir).filter((n) =>
  n.endsWith(".source.json"),
)) {
  const manifest = JSON.parse(readFileSync(resolve(sourceDir, name), "utf8"));
  delete manifest.manifest_hash;
  delete manifest.signature;
  manifest.manifest_hash =
    "sha256:" + createHash("sha256").update(canonical(manifest)).digest("hex");
  const header = b64(
    canonical({ alg: "EdDSA", kid: "local-manifest", typ: "JWT" }),
  );
  const payload = b64(
    canonical({
      context_id: manifest.context_id,
      version: manifest.version,
      manifest_hash: manifest.manifest_hash,
    }),
  );
  const input = header + "." + payload;
  manifest.signature =
    input + "." + sign(null, Buffer.from(input), key).toString("base64url");
  writeFileSync(
    resolve(outputDir, name.replace(".source.json", ".json")),
    JSON.stringify(manifest, null, 2) + "\n",
  );
  count++;
}
if (!count) throw Error("No Manifest sources were found.");
console.log(`Signed ${count} local Manifest(s).`);
