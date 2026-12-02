import type { ContextDetail, Blocker } from "@/lib/contracts/models";
/** Temporary UI projection only; server readiness and publication remain authoritative. */
export function projectAssemblyPatch(
  value: ContextDetail,
  step: Blocker["step"],
  patch: Record<string, unknown>,
): ContextDetail {
  const next = structuredClone(value);
  for (const key of [
    "name",
    "question",
    "outcomeType",
    "outcomes",
    "inputs",
    "askers",
    "reviewBy",
    "callers",
    "pins",
    "dataProducts",
  ])
    if (key in patch) Object.assign(next, { [key]: patch[key] });
  for (const key of [
    "describeAccepted",
    "confirmedRules",
    "mappings",
    "accessRequested",
    "conflict",
    "chainAccepted",
    "examples",
  ])
    if (key in patch) Object.assign(next.assembly, { [key]: patch[key] });
  next.assembly.steps[step] = { ...next.assembly.steps[step], ...patch };
  return next;
}
