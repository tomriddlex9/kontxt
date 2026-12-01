"use client";
import { FileText } from "lucide-react";
import type { Context } from "@/lib/types";
import { useWorkspace } from "@/lib/hooks/use-workspace";
import { Panel, PanelHeader } from "@/components/shared/panel";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { EngineerOnly, Code } from "@/components/shared/engineer";
import { Suggested } from "../suggested";

export function KnowledgeStep({
  d,
  confirmed,
  onConfirm,
}: {
  d: Context;
  confirmed: string[];
  onConfirm: (key: string) => void;
}) {
  const { findKp } = useWorkspace();
  return (
    <div className="space-y-4">
      {d.pins.map((p) => {
        const kp = findKp(p.kpId);
        if (!kp) return null;
        const rules = kp.rules.filter((r) => p.ruleIds.includes(r.id));
        return (
          <Panel key={p.kpId}>
            <PanelHeader
              title={kp.name}
              description={`Pinned v${p.version}${kp.version !== p.version ? `, v${kp.version} is live in the KP app` : ""}. Owner: ${kp.owner}`}
              actions={
                <Suggested
                  agent="Knowledge agent"
                  reason={`Rules ${rules.map((r) => r.n).join(", ")} answer the sample questions; other rules cover attendance and holidays.`}
                  accepted={d.state !== "suggested"}
                />
              }
            />
            {rules.length === 0 && (
              <p className="px-4 py-4 text-[13px] text-ink-2">
                The Knowledge agent is still choosing rules from this policy.
              </p>
            )}
            <ul className="divide-y divide-line">
              {rules.map((r) => {
                const key = `${p.kpId}:${r.id}`;
                const needsCheck =
                  r.compile === "check" && !confirmed.includes(key);
                return (
                  <li
                    key={r.id}
                    className="grid gap-3 px-4 py-4 sm:grid-cols-[80px_1fr_auto]"
                  >
                    <div className="flex items-start gap-2 sm:flex-col">
                      <span className="text-xs text-ink-2">Pinned</span>
                      <span className="text-xs text-ink-3">Rule {r.n}</span>
                    </div>
                    <div className="min-w-0 text-[13px]">
                      <p>
                        <span className="mr-2 text-[11px] font-semibold text-ink-3">
                          IF
                        </span>
                        {r.when}
                      </p>
                      <p className="mt-1">
                        <span className="mr-2 text-[11px] font-semibold text-ink-3">
                          THEN
                        </span>
                        {r.then}
                      </p>
                      <div className="mt-2 flex flex-wrap gap-1.5">
                        {r.params.map((x) => (
                          <span
                            key={x.name}
                            className="rounded border border-line bg-surface px-1.5 py-0.5 text-xs text-ink-2"
                          >
                            {x.name} = {x.value}
                          </span>
                        ))}
                        <Badge tone="outline">
                          <FileText className="size-3" />
                          p.{r.page}
                        </Badge>
                      </div>
                      <EngineerOnly>
                        {r.cel && (
                          <p className="mt-2">
                            <Code>{r.cel}</Code>
                          </p>
                        )}
                      </EngineerOnly>
                      {needsCheck && (
                        <p className="mt-2 rounded-md border border-warn/30 bg-warn-wash px-2.5 py-1.5 text-xs text-ink">
                          Please check: the source sentence says “accrues up to
                          60 days”, which could mean a cap on the balance or on
                          yearly accrual. The compiler used the balance cap.
                        </p>
                      )}
                    </div>
                    <div className="flex items-start">
                      {needsCheck ? (
                        <Button
                          size="sm"
                          variant="primary"
                          onClick={() => onConfirm(key)}
                        >
                          Confirm rule
                        </Button>
                      ) : (
                        <Badge tone={r.compile === "auto" ? "info" : "brand"}>
                          {r.compile === "auto"
                            ? "Compiled by agent"
                            : "Compiled and confirmed"}
                        </Badge>
                      )}
                    </div>
                  </li>
                );
              })}
            </ul>
          </Panel>
        );
      })}
    </div>
  );
}
