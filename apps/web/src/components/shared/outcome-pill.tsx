import type {
  OutcomeValue,
  ContextPackage,
  OutcomeStatus,
} from "@/lib/contracts/models";
import { Badge, type Tone } from "@/components/ui/badge";
const outcomeMap: Record<OutcomeValue, [Tone, string]> = {
  yes: ["brand", "Yes"],
  yes_with_conditions: ["brand", "Yes, with conditions"],
  no: ["bad", "No"],
  cant_decide: ["warn", "Can't decide"],
};

export function OutcomePill({
  outcome,
  status,
}: {
  outcome: ContextPackage["outcome"]["value"];
  status?: OutcomeStatus;
}) {
  if (status === "not_applicable")
    return <Badge tone="neutral">Not applicable</Badge>;
  if (status === "cant_decide")
    return <Badge tone="warn">Can&apos;t decide</Badge>;
  const known =
    typeof outcome === "string"
      ? outcomeMap[outcome as OutcomeValue]
      : undefined;
  const [t, label]: [Tone, string] = known ?? [
    "neutral",
    outcome === null
      ? "Can't decide"
      : Array.isArray(outcome)
        ? outcome.join(", ")
        : String(outcome),
  ];
  return <Badge tone={t}>{label}</Badge>;
}
