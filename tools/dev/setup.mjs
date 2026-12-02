import { generateKeyPairSync, randomBytes } from "node:crypto";
import {
  existsSync,
  mkdirSync,
  writeFileSync,
  readFileSync,
  chmodSync,
} from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
const root = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const dir = resolve(root, ".local/keys");
mkdirSync(dir, { recursive: true, mode: 0o700 });
for (const purpose of ["access", "manifest", "egress"]) {
  const privatePath = resolve(dir, `${purpose}-private.pem`);
  const publicPath = resolve(dir, `${purpose}-public.pem`);
  if (existsSync(privatePath) !== existsSync(publicPath))
    throw Error(
      `Incomplete ${purpose} key pair; restore its missing counterpart.`,
    );
  if (!existsSync(privatePath)) {
    const pair = generateKeyPairSync("ed25519");
    writeFileSync(
      privatePath,
      pair.privateKey.export({ format: "pem", type: "pkcs8" }),
      { mode: 0o600 },
    );
    writeFileSync(
      publicPath,
      pair.publicKey.export({ format: "pem", type: "spki" }),
      { mode: 0o644 },
    );
  }
}
const envPath = resolve(root, ".env");
if (!existsSync(envPath)) {
  let env = readFileSync(resolve(root, ".env.example"), "utf8");
  env = env
    .replace(
      /^SEED_ADMIN_PASSWORD=$/m,
      `SEED_ADMIN_PASSWORD=${randomBytes(20).toString("base64url")}`,
    )
    .replace(
      /^INTERNAL_SERVICE_TOKEN=$/m,
      `INTERNAL_SERVICE_TOKEN=${randomBytes(32).toString("base64url")}`,
    );
  for (const name of [
    "ACCESS_PRIVATE_KEY_PATH",
    "ACCESS_PUBLIC_KEY_FILE",
    "MANIFEST_PRIVATE_KEY_PATH",
    "MANIFEST_PUBLIC_KEY_FILE",
  ]) {
    env = env.replace(
      new RegExp(`^${name}=(.*)$`, "m"),
      (_, value) => `${name}=${resolve(root, value)}`,
    );
  }
  writeFileSync(envPath, env, { mode: 0o600 });
  console.log(
    "Created .env and local signing keys. The local account password is SEED_ADMIN_PASSWORD in .env.",
  );
} else {
  chmodSync(envPath, 0o600);
  console.log("Preserved existing .env and signing keys.");
}
let config = readFileSync(envPath, "utf8");
if (!/^RUN_SPOOL_KEY=.+$/m.test(config))
  config += "\nRUN_SPOOL_KEY=" + randomBytes(32).toString("base64") + "\n";
if (!/^RUN_SPOOL_DIR=/m.test(config))
  config += "RUN_SPOOL_DIR=" + resolve(root, ".local/run-spool") + "\n";
if (!/^TEST_DATA_DIR=/m.test(config))
  config += "TEST_DATA_DIR=" + resolve(root, ".local/test-data") + "\n";
if (!/^WORKFLOWS_ENABLED=/m.test(config)) config += "WORKFLOWS_ENABLED=true\n";
writeFileSync(envPath, config, { mode: 0o600 });
