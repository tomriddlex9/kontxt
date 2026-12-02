import Link from "next/link";
import type { Context } from "@/lib/contracts/models";
import { DomainTag } from "@/components/shared/domain-tag";
import { Button } from "@/components/ui/button";
export function SuggestedContextCard({ context: d }: { context: Context }) {
  return (
    <div className="flex flex-col items-start gap-3 rounded-lg border border-dashed border-info/40 bg-surface p-4 sm:flex-row sm:justify-between">
      <div className="min-w-0">
        <div className="mb-1 flex items-center gap-2">
          <DomainTag>{d.domain}</DomainTag>
          <span className="text-xs text-ink-2">
            {d.suggestedFrom === "handoff"
              ? "From a Helio handoff"
              : d.suggestedFrom === "egress"
                ? "From a new KP version"
                : "Proposed Context"}
          </span>
        </div>
        <p className="text-sm font-semibold text-ink">{d.name}</p>
        <p className="mt-1 text-[13px] text-ink-2">{d.suggestedReason}</p>
      </div>
      <Button asChild size="sm" variant="secondary" className="shrink-0">
        <Link href={`/contexts/${d.id}/assemble`}>Review draft</Link>
      </Button>
    </div>
  );
}
