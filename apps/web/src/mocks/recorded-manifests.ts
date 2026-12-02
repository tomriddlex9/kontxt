/** Synthetic historical artifacts. Their public fixture key has no runtime authority. */
import type { Context, ContextDetail, Manifest } from "@/lib/contracts/models";
import { ContextSchema, ManifestSchema } from "@/lib/contracts/schemas";
import asset from "./fixtures/recorded-manifests.json";

const records = asset.records.map((record) => ({
  context: ContextSchema.parse(record.contextSnapshot),
  manifest: ManifestSchema.parse(record.manifest),
}));
const publishedStates = new Set([
  "live",
  "needs_attention",
  "expiring",
  "retired",
]);

function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(",")}]`;
  if (value !== null && typeof value === "object")
    return `{${Object.entries(value)
      .sort(([left], [right]) => (left < right ? -1 : left > right ? 1 : 0))
      .map(([key, child]) => `${JSON.stringify(key)}:${canonical(child)}`)
      .join(",")}}`;
  return JSON.stringify(value) ?? "null";
}

/** Operational counters/state are projections, rather than signed authored content. */
export function authoredSnapshot(context: Context): string {
  return canonical(
    Object.fromEntries(
      (
        [
          "id",
          "name",
          "question",
          "domain",
          "version",
          "outcomeType",
          "outcomes",
          "inputs",
          "askers",
          "callers",
          "pins",
          "dataProducts",
          "reviewBy",
        ] as const
      ).map((field) => [field, context[field]]),
    ),
  );
}

export function recordedManifest(
  context: ContextDetail,
  version: string,
): Manifest | null {
  const record = records.find(
    (item) =>
      item.context.id === context.id && item.manifest.version === version,
  );
  if (!record) return null;
  if (context.version === version) {
    if (
      !publishedStates.has(context.state) ||
      authoredSnapshot(context) !== authoredSnapshot(record.context)
    )
      return null;
  } else if (
    !context.versions.some(
      (item) => item.version === version && publishedStates.has(item.state),
    )
  ) {
    return null;
  }
  // A working copy never modifies the independently recorded historical asset.
  return structuredClone(record.manifest);
}
