"use client";
import { useState } from "react";
import * as Dialog from "@radix-ui/react-dialog";
import type {
  ContextDetail,
  Proposal,
  ProposalChange,
  Mapping,
  ManifestRule,
} from "@/lib/contracts/models";
import {
  ExampleSchema,
  KpPinSchema,
  MappingSchema,
  ManifestRuleSchema,
} from "@/lib/contracts/schemas";
import { useWorkspace } from "@/lib/hooks/use-workspace";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ErrorState } from "@/components/shared/error-state";
import { EngineerOnly } from "@/components/shared/engineer";
import { TestStep } from "./steps/test";
const record = (value: unknown): Record<string, unknown> =>
  value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
export function canChangeProposal(proposal: Proposal) {
  return (
    proposal.payload.kind === "mapping" ||
    proposal.payload.kind === "compiled_rule" ||
    ["describe", "knowledge", "logic", "test"].includes(
      String(proposal.payload.step),
    )
  );
}
function ChangeForm({
  proposal,
  context,
  onSave,
}: {
  proposal: Proposal;
  context: ContextDetail;
  onSave: (change: ProposalChange) => void;
}) {
  const { allFields, kps } = useWorkspace();
  const original = record(proposal.payload.patch);
  const pins = KpPinSchema.array().safeParse(original.pins);
  const [draftPins, setPins] = useState(pins.success ? pins.data : []);
  const parsedMapping = MappingSchema.safeParse(proposal.payload.mapping);
  const mapping: Mapping = parsedMapping.success
    ? parsedMapping.data
    : {
        termId: proposal.subject,
        status: "unmapped",
        target: { kind: "none" },
      };
  const initialTarget =
    mapping.target.kind === "field"
      ? mapping.target.fieldId
      : mapping.target.kind;
  const [target, setTarget] = useState(initialTarget);
  const [localError, setError] = useState("");
  const commit = (
    step: ProposalChange["step"],
    patch: ProposalChange["patch"],
  ) => {
    setError("");
    if (JSON.stringify(patch) === JSON.stringify(original)) {
      setError("Change a proposed value before saving an adaptation.");
      return;
    }
    onSave({ revision: context.assembly.revision, step, patch });
  };
  if (proposal.payload.kind === "mapping")
    return (
      <form
        className="space-y-4"
        onSubmit={(event) => {
          event.preventDefault();
          if (target === initialTarget) {
            setError("Choose a different mapping before saving.");
            return;
          }
          commit("data", {
            mappings: {
              [proposal.subject]: {
                termId: proposal.subject,
                status: target === "none" ? "unmapped" : "confirmed",
                manual: true,
                target:
                  target === "question"
                    ? { kind: "question" }
                    : target === "none"
                      ? { kind: "none" }
                      : target === "derived"
                        ? mapping.target
                        : { kind: "field", fieldId: target },
              },
            },
          });
        }}
      >
        <label className="text-sm">
          New mapping for {proposal.subject}
          <select
            aria-label="Changed mapping"
            className="mt-2 block w-full rounded border border-line bg-raised p-2"
            value={target}
            onChange={(event) => setTarget(event.target.value)}
          >
            <option value="none">Unmapped</option>
            <option value="question">Ask the user</option>
            {mapping.target.kind === "derived" && (
              <option value="derived">Original authored calculation</option>
            )}
            {allFields().map((field) => (
              <option value={field.id} key={field.id}>
                {field.dp.name} · {field.name} ({field.type})
              </option>
            ))}
          </select>
        </label>
        {localError && (
          <p role="alert" className="text-sm text-bad">
            {localError}
          </p>
        )}
        <Button type="submit" disabled={target === initialTarget}>
          Save changed mapping
        </Button>
      </form>
    );
  if (proposal.payload.kind === "compiled_rule") {
    const source = record(proposal.payload.source);
    const kp = kps.find(
      (item) => item.id === source.kpId && item.version === source.version,
    );
    const sourceRule = kp?.rules.find((rule) => rule.id === source.ruleId);
    if (!kp || !sourceRule)
      return (
        <p className="text-sm text-ink-2">
          The exact pinned source rule is unavailable. Reload the Context before
          changing this compilation.
        </p>
      );
    const reviewed = ManifestRuleSchema.array().safeParse(
      context.assembly.steps.knowledge?.compiledRules,
    );
    const existing = reviewed.success
      ? reviewed.data.find(
          (rule) =>
            rule.kp === kp.id &&
            (rule.source_rule_id === sourceRule.id ||
              rule.id === sourceRule.id),
        )
      : undefined;
    const rule: ManifestRule = existing ?? {
      id: sourceRule.id,
      kp: kp.id,
      kp_version: kp.version,
      source_rule_id: sourceRule.id,
      text: `${sourceRule.when}; ${sourceRule.then}`,
      cel: String(proposal.payload.cel ?? ""),
      page: sourceRule.page,
      kind: "rule",
    };
    return (
      <>
        <p className="mb-3 text-sm text-ink-2">
          Enable Engineer view to edit the typed compiled rule. The source
          identity remains pinned and the server validates the amendment.
        </p>
        <EngineerOnly>
          <form
            className="space-y-3"
            onSubmit={(event) => {
              event.preventDefault();
              const data = new FormData(event.currentTarget);
              const changed = {
                ...rule,
                cel: String(data.get("cel")),
                kind: data.get("kind") as ManifestRule["kind"],
                on_fail: data.get("on_fail") || undefined,
              };
              if (
                changed.cel === rule.cel &&
                changed.kind === rule.kind &&
                changed.on_fail === rule.on_fail
              ) {
                setError(
                  "Change the compiled expression or reviewed rule behavior before saving.",
                );
                return;
              }
              commit("knowledge", {
                compiledRules: [ManifestRuleSchema.parse(changed)],
              });
            }}
          >
            <p className="text-xs text-ink-2">
              Source: {kp.name} v{kp.version} · Rule {sourceRule.n} · Page{" "}
              {sourceRule.page}
            </p>
            <label className="block text-sm">
              Changed CEL expression
              <textarea
                className="mt-1 w-full rounded border border-line p-2 font-mono text-xs"
                rows={5}
                name="cel"
                required
                defaultValue={rule.cel}
              />
            </label>
            <label className="block text-sm">
              Reviewed rule kind
              <select
                className="ml-2 rounded border border-line p-2"
                name="kind"
                defaultValue={rule.kind}
              >
                <option value="rule">Rule</option>
                <option value="precondition">Precondition</option>
                <option value="exception">Exception</option>
              </select>
            </label>
            <label className="block text-sm">
              Failure behavior
              <select
                className="ml-2 rounded border border-line p-2"
                name="on_fail"
                defaultValue={rule.on_fail ?? ""}
              >
                <option value="">Inherit normal behavior</option>
                <option value="no">No</option>
                <option value="cant_decide">Can’t decide</option>
              </select>
            </label>
            {localError && (
              <p role="alert" className="text-sm text-bad">
                {localError}
              </p>
            )}
            <Button type="submit">Save changed compilation</Button>
          </form>
        </EngineerOnly>
      </>
    );
  }
  if (proposal.payload.step === "describe")
    return (
      <form
        className="space-y-3"
        onSubmit={(event) => {
          event.preventDefault();
          const form = new FormData(event.currentTarget);
          commit("describe", {
            ...original,
            name: String(form.get("name")),
            question: String(form.get("question")),
            sampleQuestions: String(form.get("sampleQuestions"))
              .split("\n")
              .map((value) => value.trim())
              .filter(Boolean),
          });
        }}
      >
        <label className="block text-sm">
          Changed Context name
          <Input
            name="name"
            required
            defaultValue={String(original.name ?? context.name)}
          />
        </label>
        <label className="block text-sm">
          Changed question
          <Input
            name="question"
            required
            defaultValue={String(original.question ?? context.question)}
          />
        </label>
        <label className="block text-sm">
          Changed sample questions
          <textarea
            name="sampleQuestions"
            className="mt-1 w-full rounded border border-line p-2 text-sm"
            rows={4}
            defaultValue={
              Array.isArray(original.sampleQuestions)
                ? original.sampleQuestions.join("\n")
                : ""
            }
          />
        </label>
        {localError && (
          <p role="alert" className="text-sm text-bad">
            {localError}
          </p>
        )}
        <Button type="submit">Save changed intent</Button>
      </form>
    );
  if (proposal.payload.step === "knowledge")
    return (
      <form
        className="space-y-4"
        onSubmit={(event) => {
          event.preventDefault();
          commit("knowledge", { pins: draftPins });
        }}
      >
        {draftPins.map((pin, index) => (
          <fieldset key={pin.kpId} className="rounded border border-line p-3">
            <legend className="px-1 text-sm font-medium">
              {kps.find((kp) => kp.id === pin.kpId)?.name ?? pin.kpId}
            </legend>
            <label className="text-xs">
              Pinned policy version
              <Input
                value={pin.version}
                onChange={(event) =>
                  setPins((rows) =>
                    rows.map((row, i) =>
                      i === index
                        ? { ...row, version: event.target.value }
                        : row,
                    ),
                  )
                }
              />
            </label>
            <div className="mt-3 flex flex-wrap gap-3">
              {(kps.find((kp) => kp.id === pin.kpId)?.rules ?? []).map(
                (rule) => (
                  <label className="text-xs" key={rule.id}>
                    <input
                      type="checkbox"
                      className="mr-1"
                      checked={pin.ruleIds.includes(rule.id)}
                      onChange={(event) =>
                        setPins((rows) =>
                          rows.map((row, i) =>
                            i === index
                              ? {
                                  ...row,
                                  ruleIds: event.target.checked
                                    ? [...row.ruleIds, rule.id]
                                    : row.ruleIds.filter(
                                        (id) => id !== rule.id,
                                      ),
                                }
                              : row,
                          ),
                        )
                      }
                    />
                    Rule {rule.n}
                  </label>
                ),
              )}
            </div>
          </fieldset>
        ))}
        {localError && (
          <p role="alert" className="text-sm text-bad">
            {localError}
          </p>
        )}
        <Button type="submit">Save changed pins</Button>
      </form>
    );
  if (proposal.payload.step === "logic")
    return (
      <form
        className="space-y-4"
        onSubmit={(event) => {
          event.preventDefault();
          commit("logic", {
            chainAccepted:
              new FormData(event.currentTarget).get("chainAccepted") === "on",
          });
        }}
      >
        <label className="text-sm">
          <input
            className="mr-2"
            type="checkbox"
            name="chainAccepted"
            defaultChecked={original.chainAccepted === true}
          />
          Accept the authored Context chain
        </label>
        {localError && (
          <p role="alert" className="text-sm text-bad">
            {localError}
          </p>
        )}
        <Button type="submit">Save changed chain review</Button>
      </form>
    );
  if (proposal.payload.step === "test") {
    const examples = ExampleSchema.array().safeParse(original.examples);
    return (
      <>
        {localError && (
          <p role="alert" className="text-sm text-bad">
            {localError}
          </p>
        )}
        <TestStep
          d={context}
          examples={examples.success ? examples.data : []}
          results={null}
          running={false}
          editingOnly
          onRun={() => {}}
          onSave={(value) => commit("test", { examples: value })}
        />
      </>
    );
  }
  return (
    <p className="text-sm text-ink-2">
      This proposal has no editable artifact. Review and accept or reject its
      original metadata.
    </p>
  );
}
export function ChangeProposalDialog({
  proposal,
  context,
  pending,
  error,
  onSave,
  onClose,
}: {
  proposal?: Proposal;
  context: ContextDetail;
  pending: boolean;
  error?: unknown;
  onSave: (change: ProposalChange) => void;
  onClose: () => void;
}) {
  return (
    <Dialog.Root
      open={Boolean(proposal)}
      onOpenChange={(open) => {
        if (!open && !pending) onClose();
      }}
    >
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-40 bg-ink/30" />
        <Dialog.Content className="fixed left-1/2 top-1/2 z-50 max-h-[85vh] w-[min(760px,calc(100vw-32px))] -translate-x-1/2 -translate-y-1/2 overflow-auto rounded-lg border border-line bg-raised p-5">
          <Dialog.Title className="text-lg font-semibold">
            Change {proposal?.agent} proposal
          </Dialog.Title>
          <Dialog.Description className="my-3 text-sm text-ink-2">
            Save human edits to the working artifact and record this proposal as
            changed. Original proposal content is preserved. Tests and approvals
            must be renewed.
          </Dialog.Description>
          {error != null && <ErrorState error={error} />}
          <fieldset disabled={pending} className="min-w-0">
            {proposal && (
              <ChangeForm
                key={proposal.id}
                proposal={proposal}
                context={context}
                onSave={onSave}
              />
            )}
          </fieldset>
          <Dialog.Close asChild>
            <Button className="mt-4" disabled={pending}>
              Cancel
            </Button>
          </Dialog.Close>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
