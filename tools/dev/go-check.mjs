/** Pinned Go developer tools, isolated from application module dependencies. */
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const directory = resolve(root, "services/orchestrator");
const bin = resolve(root, ".local/bin");
const env = {
  ...process.env,
  GOTOOLCHAIN: "go1.27.4",
  GOBIN: bin,
  GOCACHE: process.env.GOCACHE ?? resolve(root, ".local/cache/go-build"),
  GOMODCACHE: process.env.GOMODCACHE ?? resolve(root, ".local/cache/go-mod"),
  GOLANGCI_LINT_CACHE: resolve(root, ".local/cache/golangci-lint"),
};
const tools = [
  ["gofumpt", "mvdan.cc/gofumpt", "v0.12.0"],
  ["golangci-lint", "github.com/golangci/golangci-lint/v2", "v2.15.0"],
];
const flags = new Set(process.argv.slice(2));
if ([...flags].some((flag) => !["--install", "--format"].includes(flag)))
  throw Error("Use no flags to check, --install to bootstrap, or --format to apply gofumpt");
mkdirSync(bin, { recursive: true });
function run(command, args, capture = false) {
  const result = spawnSync(command, args, {
    cwd: directory,
    env,
    encoding: "utf8",
    stdio: capture ? "pipe" : "inherit",
  });
  if (result.status !== 0) {
    if (capture) process.stderr.write(result.stderr ?? "");
    throw Error(`${command} failed; no checks were skipped`);
  }
  return result.stdout ?? "";
}
for (const [name, module, version] of tools) {
  const binary = resolve(bin, name);
  const metadata = existsSync(binary)
    ? run("go", ["version", "-m", binary], true)
    : "";
  const moduleLine = metadata.split("\n").some((line) => {
    const fields = line.trim().split(/\s+/);
    return fields[0] === "mod" && fields[1] === module && fields[2] === version;
  });
  if (!moduleLine || !metadata.split("\n")[0].includes("go1.27.4")) {
    // Exact module versions use Go's checksum database. No -u, workspace tool
    // directives or production go.mod changes can alter the pinned tool graph.
    const executable = name === "golangci-lint" ? `${module}/cmd/golangci-lint` : module;
    run("go", ["install", `${executable}@${version}`]);
  }
}
if (!flags.has("--install")) {
  const formatter = resolve(bin, "gofumpt");
  if (flags.has("--format")) {
    run(formatter, ["-w", "."]);
  } else {
    const changed = run(formatter, ["-l", "."], true).trim();
    if (changed) {
      process.stderr.write(changed + "\n");
      throw Error("Go formatting differs; run make format-go");
    }
    run(resolve(bin, "golangci-lint"), ["run", "--config", ".golangci.yml", "./..."]);
  }
}
