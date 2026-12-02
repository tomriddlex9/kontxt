import type { Run } from "@/lib/contracts/models";

/** Structured callers do not supply a question; never render an empty run link. */
export function runLabel(run: Pick<Run, "question">, contextName?: string) {
  return (
    run.question.trim() ||
    (contextName ? `Structured request: ${contextName}` : "Structured request")
  );
}
