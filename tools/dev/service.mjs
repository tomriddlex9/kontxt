import { spawn } from "node:child_process";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
process.loadEnvFile(resolve(root, ".env"));
for (const key of [
  "ACCESS_PRIVATE_KEY_PATH",
  "ACCESS_PUBLIC_KEY_FILE",
  "MANIFEST_PRIVATE_KEY_PATH",
  "MANIFEST_PUBLIC_KEY_FILE",
  "EGRESS_PUBLIC_KEY_PATH",
  "RUN_SPOOL_DIR",
  "TEST_DATA_DIR",
])
  if (process.env[key]) process.env[key] = resolve(root, process.env[key]);
process.env.DATA_DIR ??= resolve(root, ".local/data");
process.env.MANIFEST_DIR ??= resolve(root, ".local/manifests");
process.env.UV_CACHE_DIR ??= resolve(root, ".local/cache/uv");
process.env.GOCACHE ??= resolve(root, ".local/cache/go-build");
process.env.GOMODCACHE ??= resolve(root, ".local/cache/go-mod");
const services = {
  studio: [
    "uv",
    [
      "run",
      "--project",
      "services/studio",
      "uvicorn",
      "app.main:app",
      "--no-access-log",
      "--host",
      "127.0.0.1",
      "--port",
      process.env.STUDIO_PORT ?? "18000",
    ],
    root,
  ],
  worker: [
    "uv",
    [
      "run",
      "--project",
      "services/studio",
      "python",
      "-m",
      "app.workers.temporal",
    ],
    root,
  ],
  orchestrator: [
    "go",
    ["run", "./cmd/orchestrator"],
    resolve(root, "services/orchestrator"),
  ],
};
const service = process.argv[2];
if (!Object.hasOwn(services, service))
  throw Error("Choose studio, worker or orchestrator");
if (service === "worker") process.env.SERVICE_NAME = "studio-worker";
if (service === "orchestrator")
  process.env.ADDR ??= `:${process.env.ORCHESTRATOR_PORT ?? "18080"}`;
const [command, args, cwd] = services[service];
const child = spawn(command, args, { cwd, env: process.env, stdio: "inherit" });
for (const signal of ["SIGINT", "SIGTERM"])
  process.on(signal, () => child.kill(signal));
child.on("error", () => {
  console.error(`Unable to start ${service}`);
  process.exitCode = 1;
});
child.on("exit", (code) => {
  process.exitCode = code ?? 0;
});
