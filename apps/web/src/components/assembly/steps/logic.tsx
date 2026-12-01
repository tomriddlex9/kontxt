"use client";
import { useState } from "react";
import type { Context } from "@/lib/types";
import { useWorkspace } from "@/lib/hooks/use-workspace";
import { Panel, PanelHeader } from "@/components/shared/panel";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Suggested } from "../suggested";
import { cn } from "@/lib/utils";

export function LogicStep({
  d,
  conflict,
  onResolve,
  chainAccepted,
  onChain,
}: {
  d: Context;
  conflict: string | null;
  onResolve: (c: "global_mobility" | "travel", reason: string) => void;
  chainAccepted: boolean;
  onChain: () => void;
}) {
  const { findKp } = useWorkspace();
  const [choice, setChoice] = useState(conflict);
  const [reason, setReason] = useState("");
  const ordered = d.pins.flatMap((p) =>
    (findKp(p.kpId)?.rules ?? [])
      .filter((r) => p.ruleIds.includes(r.id))
      .map((r) => ({ r, kp: findKp(p.kpId)! })),
  );
  const pre = ordered.filter(({ r }) => /served|probation/.test(r.when));
  const rest = ordered.filter((x) => !pre.includes(x));
  return (
    <div className="space-y-4">
      <Panel>
        <PanelHeader
          title="Rule order"
          description="Worked out from dependencies: preconditions first, exceptions after the rule they change."
          actions={
            <Suggested
              agent="Logic agent"
              reason="No rule depends on a later rule's result; no cycles found."
              accepted
            />
          }
        />
        <ol className="divide-y divide-line">
          {[...pre, ...rest].map(({ r, kp }, i) => (
            <li
              key={kp.id + r.id}
              className="flex items-center gap-3 px-4 py-2.5 text-[13px]"
            >
              <span className="tabular grid size-6 place-items-center rounded-full border border-line text-xs text-ink-2">
                {i + 1}
              </span>
              <span className="flex-1 text-ink">If {r.when}</span>
              <span className="text-xs text-ink-3">
                {kp.name.split(",")[0]}, Rule {r.n}
              </span>
              {pre.some((x) => x.r === r) && (
                <Badge tone="outline">Precondition</Badge>
              )}
            </li>
          ))}
        </ol>
      </Panel>

      {d.id === "ctx_wfa" && (
        <Panel>
          <PanelHeader
            title="Two policies disagree"
            description="The Logic agent found a conflict it can't settle. Your choice and reason go into the audit log."
          />
          <div className="p-4">
            <p className="text-[13px] text-ink">
              Remote Work Policy v1.3 caps work abroad at <b>30 working days</b>{" "}
              a year. Global Mobility guidance allows <b>45 days</b> for
              employees on an assignment. Which applies to this Context?
            </p>
            <div className="mt-3 grid gap-2 sm:grid-cols-2" role="radiogroup">
              {(
                [
                  [
                    "global_mobility",
                    "Remote Work Policy applies",
                    "Use 30 days; assignments are handled by another Context.",
                  ],
                  [
                    "travel",
                    "Global Mobility applies",
                    "Use 45 days when the employee has an active assignment.",
                  ],
                ] as const
              ).map(([id, t, s]) => (
                <button
                  key={id}
                  role="radio"
                  aria-checked={choice === id}
                  onClick={() => setChoice(id)}
                  className={cn(
                    "rounded-lg border p-3 text-left",
                    choice === id
                      ? "border-ink bg-surface"
                      : "border-line hover:border-line-strong",
                  )}
                >
                  <p className="text-[13px] font-medium">{t}</p>
                  <p className="text-xs text-ink-2">{s}</p>
                </button>
              ))}
            </div>
            <label className="mt-4 block text-sm">
              Why does this policy apply?
              <input
                className="mt-1 w-full rounded border border-line p-2"
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                placeholder="Record the reason for this precedence choice"
              />
            </label>
            <Button
              className="mt-3"
              disabled={!choice || !reason.trim()}
              onClick={() =>
                onResolve(choice as "global_mobility" | "travel", reason)
              }
            >
              Save conflict resolution
            </Button>
          </div>
        </Panel>
      )}

      <Panel>
        <PanelHeader
          title="Reuse another Context"
          description="When a fact is itself a Context, call it instead of copying its rules."
        />
        <div className="flex flex-wrap items-center justify-between gap-3 p-4 text-[13px]">
          <span>
            The leave part is already answered by{" "}
            <b>Privilege leave eligibility v1.2</b>. Chain to it (max depth 2).
          </span>
          {chainAccepted ? (
            <Badge tone="brand">Chained</Badge>
          ) : (
            <Button size="sm" variant="primary" onClick={onChain}>
              Chain to it
            </Button>
          )}
        </div>
      </Panel>
    </div>
  );
}
