"use client";
import type { Context, AssemblyState, Readiness } from "@/lib/contracts/models";
import { Panel, PanelHeader } from "@/components/shared/panel";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
export function PublishStep({
  d,
  assembly,
  blockers,
  pending,
  onSubmit,
  onPublish,
}: {
  d: Context;
  assembly: AssemblyState;
  blockers: Readiness["blockers"];
  pending: boolean;
  onSubmit: () => void;
  onPublish: () => void;
}) {
  const approved =
    assembly.approvals.length > 0 &&
    assembly.approvals.every((a) => a.result === "approved");
  return (
    <div className="space-y-4">
      <Panel className="p-5">
        <h2 className="text-base font-semibold">Ready to publish?</h2>
        <p className="mt-2 text-sm">
          Answers “{d.question}” using {d.pins.length} pinned Knowledge Products
          and {d.dataProducts.length} data products.
        </p>
        <p className="mt-2 text-sm text-ink-2">
          People approve the exact version. Live versions cannot be edited in
          place.
        </p>
      </Panel>
      <Panel>
        <PanelHeader
          title="Approvals"
          description="Approvers act from their Inbox. Changes invalidate approval of the prior artifact."
        />
        <ul className="divide-y divide-line">
          {assembly.approvals.map((a) => (
            <li
              key={a.id}
              className="flex flex-wrap items-center justify-between gap-2 p-4 text-sm"
            >
              <span>
                {a.approverName}
                <span className="ml-2 text-xs text-ink-2">{a.role}</span>
              </span>
              <Badge
                tone={
                  a.result === "approved"
                    ? "brand"
                    : a.result === "changes_requested"
                      ? "bad"
                      : "warn"
                }
              >
                {a.result.replaceAll("_", " ")}
              </Badge>
            </li>
          ))}
        </ul>
        {assembly.approvals.length === 0 && (
          <p className="p-4 text-sm text-ink-2">
            Approval requests are created when this version is submitted.
          </p>
        )}
      </Panel>
      <Panel className="p-4">
        <ul className="mb-4 space-y-2 text-sm text-warn">
          {blockers.map((b) => (
            <li key={b.id}>{b.text}</li>
          ))}
        </ul>
        <Button
          variant="brand"
          disabled={
            pending || blockers.length > 0 || (!approved && assembly.submitted)
          }
          onClick={approved ? onPublish : onSubmit}
        >
          {pending
            ? "Saving…"
            : approved
              ? "Publish Context"
              : assembly.submitted
                ? "Awaiting approval"
                : blockers.length
                  ? `Resolve ${blockers.length} items before approval`
                  : "Send for approval"}
        </Button>
      </Panel>
    </div>
  );
}
