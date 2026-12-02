import { setTimeout } from "node:timers/promises";
const urls = process.argv.slice(2).map((value) => new URL(value));
if (
  !urls.length ||
  urls.some((url) => !["http:", "https:"].includes(url.protocol))
)
  throw Error("Provide local HTTP readiness URLs");
for (let attempt = 0; attempt < 120; attempt++) {
  const ready = await Promise.all(
    urls.map(async (url) => {
      try {
        return (await fetch(url, { signal: AbortSignal.timeout(2000) })).ok;
      } catch {
        return false;
      }
    }),
  );
  if (ready.every(Boolean)) {
    console.log("All application readiness endpoints responded successfully.");
    process.exit(0);
  }
  await setTimeout(1000);
}
console.error("Application readiness timed out.");
process.exitCode = 1;
