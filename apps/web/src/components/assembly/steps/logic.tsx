"use client";
import { useState } from "react";
import type { Context, AssemblyState } from "@/lib/contracts/models";
import { useWorkspace } from "@/lib/hooks/use-workspace";
import { Panel, PanelHeader } from "@/components/shared/panel";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
export function LogicStep({
  d,
  assembly,
  onResolve,
  chainAccepted,
  onChain,
}: {
  d: Context;
  assembly: AssemblyState;
  onResolve: (conflict: string, reason: string) => void;
  chainAccepted: boolean;
  onChain: () => void;
}) {
  const { findKp } = useWorkspace();
  const [reason, setReason] = useState(
    String(assembly.steps.logic?.reason ?? ""),
  );
  const ordered = d.pins.flatMap((pin) =>
    (findKp(pin.kpId)?.rules ?? [])
      .filter((rule) => pin.ruleIds.includes(rule.id))
      .map((rule) => ({ rule, kp: findKp(pin.kpId)! })),
  );
  const remote = d.pins.find((pin) => pin.kpId === "kp_remote_002");
  return (
    <div className="space-y-4">
      <Panel>
        <PanelHeader
          title="Pinned rule order"
          description="Preconditions and rules come from the exact policy versions selected in Knowledge."
        />
        <ol className="divide-y divide-line">
          {ordered.map(({ rule, kp }, index) => (
            <li className="p-4 text-sm" key={`${kp.id}:${rule.id}`}>
              <span className="mr-2 text-xs text-ink-2">{index + 1}</span>
              {rule.when}
              <p className="mt-1 text-xs text-ink-2">
                {kp.name} · Rule {rule.n} · page {rule.page}
              </p>
            </li>
          ))}
        </ol>
      </Panel>
      {(remote || assembly.conflict === null) && (
        <Panel className="p-5">
          <h2 className="text-base font-semibold">Confirm policy precedence</h2>
          <p className="mt-2 text-sm text-ink-2">
            {remote
              ? `Keep Remote Work Policy v${remote.version} and its pinned annual cap. A different cap requires selecting a different approved policy version and re-running examples.`
              : "Confirm which pinned policy applies before testing this Context."}
          </p>
          {assembly.conflict && (
            <p className="mt-2 text-sm">
              <Badge tone="brand">Precedence recorded</Badge>
            </p>
          )}
          <label className="mt-4 block text-sm">
            Reason for policy precedence
            <textarea
              className="mt-1 w-full rounded border border-line bg-raised p-2"
              value={reason}
              onChange={(event) => setReason(event.target.value)}
              placeholder="Explain why the pinned policy applies to this question"
              rows={3}
            />
          </label>
          <Button
            className="mt-3"
            disabled={!reason.trim()}
            onClick={() => onResolve("keep_pinned", reason)}
          >
            Keep pinned policy
          </Button>
        </Panel>
      )}
      {d.pins.length > 1 && (
        <Panel>
          <PanelHeader
            title="Reuse approved Contexts"
            description="Chained calls keep explicit versions and the same caller permissions."
          />
          <div className="flex flex-wrap items-center justify-between gap-3 p-4 text-sm">
            <span>
              Review the authored Context chain before including it in this
              version.
            </span>
            {chainAccepted ? (
              <Badge tone="brand">Chain reviewed</Badge>
            ) : (
              <Button onClick={onChain}>Accept authored chain</Button>
            )}
          </div>
        </Panel>
      )}
    </div>
  );
}
