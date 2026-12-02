import { spawnSync } from "node:child_process";
let failed = false;
for (const [name, args] of [
  ["node", ["--version"]],
  ["pnpm", ["--version"]],
  ["uv", ["--version"]],
  ["go", ["version"]],
  ["docker", ["compose", "version"]],
]) {
  const result = spawnSync(name, args, { encoding: "utf8" });
  const ok = result.status === 0;
  console.log(
    `${ok ? "OK" : "MISSING"} ${name}: ${(result.stdout || result.stderr || "not installed").trim()}`,
  );
  if (!ok) failed = true;
}
const docker = spawnSync("docker", ["info", "--format", "{{.ServerVersion}}"], {
  encoding: "utf8",
});
console.log(
  docker.status === 0
    ? "OK Docker daemon"
    : "Docker daemon is unavailable; start Docker Desktop before make up.",
);
process.exitCode = failed ? 1 : 0;
