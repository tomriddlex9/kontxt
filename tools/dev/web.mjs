import { loadEnvFile } from "node:process";
import { existsSync } from "node:fs";
import { spawn } from "node:child_process";
if (existsSync(".env")) loadEnvFile(".env");
const child = spawn("pnpm", ["--filter", "@context-studio/web", "dev"], {
  stdio: "inherit",
  env: process.env,
});
for (const signal of ["SIGINT", "SIGTERM"])
  process.on(signal, () => child.kill(signal));
child.on("exit", (code) => process.exit(code ?? 1));
