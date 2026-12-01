import type { ContextState } from "@/lib/contracts/models";
import { Badge, type Tone } from "@/components/ui/badge";
const stateMap: Record<ContextState, [Tone, string]> = {
  suggested: ["info", "Suggested"],
  draft: ["neutral", "Draft"],
  in_review: ["warn", "Awaiting review"],
  live: ["brand", "Live"],
  expiring: ["warn", "Expiring soon"],
  retired: ["outline", "Retired"],
  needs_attention: ["warn", "Needs attention"],
};

export function StatePill({ state }: { state: ContextState }) {
  const [t, label] = stateMap[state];
  return (
    <Badge tone={t} dot>
      {label}
    </Badge>
  );
}
