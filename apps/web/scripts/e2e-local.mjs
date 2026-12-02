import { spawnSync } from "node:child_process";
import { readFileSync, existsSync, readdirSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";
const web = fileURLToPath(new URL("..", import.meta.url));
const env = { ...process.env, PLAYWRIGHT_NO_COPY_PROMPT: "1" };
const installedChrome =
  "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
if (
  !env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH &&
  process.platform === "darwin" &&
  existsSync(installedChrome)
)
  env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH = installedChrome;
const local = new URL("../../../.env", import.meta.url);
if (existsSync(local)) {
  const values = Object.fromEntries(
    readFileSync(local, "utf8")
      .split("\n")
      .filter((line) => line && !line.startsWith("#") && line.includes("="))
      .map((line) => {
        const at = line.indexOf("=");
        return [
          line.slice(0, at),
          line
            .slice(at + 1)
            .trim()
            .replace(/^['"]|['"]$/g, ""),
        ];
      }),
  );
  env.E2E_PASSWORD ??= values.SEED_ADMIN_PASSWORD;
  env.E2E_EMAIL ??= values.SEED_ADMIN_EMAIL ?? "admin@context.local";
}
const secrets = [env.E2E_PASSWORD, env.SEED_ADMIN_PASSWORD]
  .filter(Boolean)
  .flatMap((secret) => [
    secret,
    JSON.stringify(secret).slice(1, -1),
    encodeURIComponent(secret),
  ]);
const redact = (text) =>
  secrets.reduce((text, secret) => text.split(secret).join("[REDACTED]"), text);
const result = spawnSync(
  "pnpm",
  ["exec", "playwright", "test", ...process.argv.slice(2)],
  { cwd: web, env, encoding: "utf8", maxBuffer: 20 * 1024 * 1024 },
);
for (const directory of ["test-results", "playwright-report"]) {
  const root = path.join(web, directory);
  if (existsSync(root))
    for (const entry of readdirSync(root, {
      recursive: true,
      withFileTypes: true,
    })) {
      if (entry.isFile() && /\.(md|txt|json|html)$/.test(entry.name)) {
        const file = path.join(entry.parentPath, entry.name);
        const before = readFileSync(file, "utf8");
        const after = redact(before);
        if (after !== before) writeFileSync(file, after);
      }
    }
}
process.stdout.write(redact(result.stdout ?? ""));
process.stderr.write(redact(result.stderr ?? ""));
if (result.error)
  process.stderr.write(
    "Browser tests could not start. Check the local Playwright installation.\n",
  );
process.exit(result.status ?? 1);
