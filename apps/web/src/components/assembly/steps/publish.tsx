"use client";
import { useState } from "react";
import type { Context, AssemblyState, Readiness } from "@/lib/contracts/models";
import { Panel, PanelHeader } from "@/components/shared/panel";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
const callerRoles = [
  "asker",
  "context_owner",
  "reviewer",
  "policy_owner",
  "data_owner",
  "domain_admin",
  "admin",
];
export function PublishStep({
  d,
  assembly,
  blockers,
  pending,
  onSubmit,
  onPublish,
  onSave,
  onWithdraw,
}: {
  d: Context;
  assembly: AssemblyState;
  blockers: Readiness["blockers"];
  pending: boolean;
  onSubmit: () => void;
  onPublish: () => void;
  onSave: (fields: Record<string, unknown>) => void;
  onWithdraw?: (reason: string) => void;
}) {
  const [formError, setFormError] = useState("");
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
      {d.state === "in_review" && onWithdraw && (
        <Panel className="p-5">
          <h2 className="text-sm font-semibold">
            Return this version to draft
          </h2>
          <p className="mt-2 text-sm text-ink-2">
            The Context owner can withdraw the review to make changes. Approval
            requests are cleared; unchanged recorded test evidence is preserved.
          </p>
          <form
            className="mt-3 space-y-3"
            onSubmit={(event) => {
              event.preventDefault();
              onWithdraw(
                String(new FormData(event.currentTarget).get("reason")),
              );
            }}
          >
            <label className="block text-sm">
              Reason for returning to draft
              <textarea
                className="mt-1 block w-full rounded border border-line p-2"
                name="reason"
                required
                minLength={5}
              />
            </label>
            <Button type="submit" disabled={pending}>
              Return to draft
            </Button>
          </form>
        </Panel>
      )}
      <Panel className="p-5">
        <h2 className="text-sm font-semibold">Lifecycle and callers</h2>
        <form
          className="mt-3 grid gap-3 sm:grid-cols-2"
          onSubmit={(event) => {
            event.preventDefault();
            const form = new FormData(event.currentTarget);
            const machineIds = String(form.get("machineIds") ?? "")
              .split("\n")
              .map((value) => value.trim())
              .filter(Boolean);
            const callers = [
              ...new Set([...form.getAll("callers"), ...machineIds]),
            ];
            if (callers.length === 0) {
              setFormError(
                "Choose a caller role or add a registered client ID.",
              );
              return;
            }
            setFormError("");
            onSave({
              effectiveFrom: form.get("effectiveFrom"),
              reviewBy: form.get("reviewBy"),
              callers,
            });
          }}
        >
          <label className="text-xs">
            Effective from
            <input
              name="effectiveFrom"
              type="date"
              className="mt-1 block w-full rounded border border-line p-2 text-sm"
              defaultValue={String(
                assembly.steps.publish?.effectiveFrom ??
                  new Date().toISOString().slice(0, 10),
              )}
              required
            />
          </label>
          <label className="text-xs">
            Review by
            <input
              name="reviewBy"
              type="date"
              className="mt-1 block w-full rounded border border-line p-2 text-sm"
              defaultValue={d.reviewBy}
              required
            />
          </label>
          <fieldset className="sm:col-span-2">
            <legend className="mb-2 text-xs">Who can call this Context</legend>
            <div className="flex flex-wrap gap-3">
              {callerRoles.map((role) => (
                <label className="text-sm" key={role}>
                  <input
                    name="callers"
                    type="checkbox"
                    value={role}
                    className="mr-2"
                    defaultChecked={d.callers.includes(role)}
                  />
                  {role.replaceAll("_", " ")}
                </label>
              ))}
            </div>
          </fieldset>
          <label className="text-xs sm:col-span-2">
            Registered app and agent client IDs
            <textarea
              name="machineIds"
              className="mt-1 block w-full rounded border border-line p-2 text-sm"
              rows={2}
              defaultValue={d.callers
                .filter((caller) => !callerRoles.includes(caller))
                .join("\n")}
              placeholder="One registered client ID per line"
              aria-describedby="machine-caller-hint"
            />
            <span id="machine-caller-hint" className="mt-1 block text-ink-2">
              Use client IDs from Admin and remove any old display labels.
              Registered client scopes also restrict execution; changes require
              fresh tests and approval.
            </span>
          </label>
          {formError && (
            <p role="alert" className="text-sm text-bad">
              {formError}
            </p>
          )}
          <Button type="submit" disabled={pending || assembly.submitted}>
            Save lifecycle settings
          </Button>
        </form>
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
        <ul className="mb-4 space-y-2 text-sm text-ink-2">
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
