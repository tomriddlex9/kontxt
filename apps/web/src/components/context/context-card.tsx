import Link from "next/link";
import { AlertTriangle } from "lucide-react";
import type { Context } from "@/lib/contracts/models";
import { StatePill } from "./state-pill";
import { DomainTag } from "@/components/shared/domain-tag";
import { Sparkline } from "@/components/shared/sparkline";
export function ContextCard({
  context: d,
  sourceNames,
}: {
  context: Context;
  sourceNames: string[];
}) {
  return (
    <Link
      href={`/contexts/${d.id}`}
      className="group flex min-w-0 flex-col rounded-lg border border-line bg-raised p-4 transition-colors hover:border-line-strong"
    >
      <div className="flex items-center justify-between">
        <DomainTag>{d.domain}</DomainTag>
        <StatePill state={d.state} />
      </div>
      <h3 className="mt-3 break-words text-[15px] leading-[22px] font-semibold text-ink group-hover:underline group-hover:decoration-line-strong group-hover:underline-offset-4">
        {d.name}
      </h3>
      <p className="mt-1 line-clamp-2 text-[13px] text-ink-2">{d.question}</p>
      {d.needsAttention && (
        <p className="mt-2 flex items-start gap-1.5 text-xs text-ink-2">
          <AlertTriangle className="mt-0.5 size-3.5 shrink-0" />
          {d.needsAttention}
        </p>
      )}
      <div className="mt-auto flex items-end justify-between gap-3 pt-4">
        <div className="min-w-0 flex-1 text-xs text-ink-2">
          <div className="mb-1 font-medium text-ink">{d.owner}</div>
          <div>
            Uses {d.pins.length} {d.pins.length === 1 ? "policy" : "policies"}{" "}
            and {d.dataProducts.length} data products
          </div>
          <div className="mt-0.5 truncate" title={sourceNames.join(", ")}>
            {sourceNames.join(", ")}
          </div>
        </div>
        <Sparkline values={d.answers7d} />
      </div>
    </Link>
  );
}
