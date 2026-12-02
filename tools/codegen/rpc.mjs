import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
const tool = existsSync(".local/bin/buf")
  ? process.cwd() + "/.local/bin/buf"
  : "buf";
const result = spawnSync(tool, ["generate"], {
  cwd: "packages/contracts",
  stdio: "inherit",
  env: {
    ...process.env,
    BUF_CACHE_DIR:
      process.env.BUF_CACHE_DIR || process.cwd() + "/.local/cache/buf",
  },
});
if (result.error)
  throw new Error(
    "Install Buf v1.75.0 or run make bootstrap-rpc before pnpm codegen:rpc.",
  );
process.exit(result.status ?? 1);
