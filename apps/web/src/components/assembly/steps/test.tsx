"use client";
import { useState } from "react";
import type {
  AssemblyState,
  Example,
  Context,
  AnswerValue,
  OutcomeStatus,
} from "@/lib/contracts/models";
import { ExampleSchema } from "@/lib/contracts/schemas";
import { Panel, PanelHeader } from "@/components/shared/panel";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { OutcomePill } from "@/components/shared/outcome-pill";
import { ContractEditor } from "../contract-editor";
import { EngineerOnly } from "@/components/shared/engineer";
export function TestStep({
  d,
  examples,
  results,
  running,
  jobStatus,
  editingOnly = false,
  onRun,
  onSave,
}: {
  d: Context;
  examples: Example[];
  results: AssemblyState["tests"];
  running: boolean;
  jobStatus?: import("@/lib/hooks/use-agent-run").AgentStreamStatus;
  editingOnly?: boolean;
  onRun: () => void;
  onSave: (examples: Example[]) => void;
}) {
  const [draft, setDraft] = useState(examples);
  const set = (index: number, patch: Partial<Example>) =>
    setDraft((rows) =>
      rows.map((row, i) => (i === index ? { ...row, ...patch } : row)),
    );
  const parseExpected = (text: string): AnswerValue =>
    d.outcomeType === "value"
      ? text === ""
        ? null
        : Number(text)
      : d.outcomeType === "checklist"
        ? text
            .split("\n")
            .map((s) => s.trim())
            .filter(Boolean)
        : text;
  return (
    <section aria-label="Test examples" className="space-y-4">
      {jobStatus && jobStatus !== "idle" && (
        <p
          role={jobStatus === "failed" ? "alert" : "status"}
          className="rounded border border-line bg-raised p-3 text-sm"
        >
          {jobStatus === "failed"
            ? "The test job failed. Retry Run examples to create a new job."
            : `Test job: ${jobStatus}. ${jobStatus === "done" ? "Review the recorded evidence below." : "Results will appear after the worker finishes."}`}
        </p>
      )}
      <Panel>
        <PanelHeader
          title="Examples"
          description="Expected outcomes are authored by people. Run them through the same rules and test data used by the Orchestrator."
          actions={
            !editingOnly && (
              <Button onClick={onRun} disabled={running}>
                {running ? "Running…" : "Run examples"}
              </Button>
            )
          }
        />
        <div className="space-y-3 p-4">
          {draft.map((example, index) => (
            <details
              className="rounded border border-line p-3"
              key={example.id}
            >
              <summary className="cursor-pointer text-sm font-medium">
                {example.label}
              </summary>
              <div className="mt-3 grid gap-3 sm:grid-cols-2">
                <label className="text-xs">
                  Example name
                  <input
                    className="mt-1 w-full rounded border border-line p-2 text-sm"
                    value={example.label}
                    onChange={(e) => set(index, { label: e.target.value })}
                  />
                </label>
                <label className="text-xs">
                  Expected outcome
                  {d.outcomeType === "eligibility" ? (
                    <select
                      className="mt-1 w-full rounded border border-line bg-raised p-2 text-sm"
                      value={String(example.expected)}
                      onChange={(e) => set(index, { expected: e.target.value })}
                    >
                      {["yes", "yes_with_conditions", "no", "cant_decide"].map(
                        (value) => (
                          <option key={value} value={value}>
                            {value.replaceAll("_", " ")}
                          </option>
                        ),
                      )}
                    </select>
                  ) : (
                    <textarea
                      className="mt-1 w-full rounded border border-line p-2 text-sm"
                      rows={d.outcomeType === "checklist" ? 3 : 1}
                      value={
                        Array.isArray(example.expected)
                          ? example.expected.join("\n")
                          : String(example.expected ?? "")
                      }
                      onChange={(e) =>
                        set(index, { expected: parseExpected(e.target.value) })
                      }
                    />
                  )}
                </label>
                {d.outcomeType !== "eligibility" && (
                  <label className="text-xs">
                    Expected status
                    <select
                      className="mt-1 w-full rounded border border-line bg-raised p-2"
                      value={example.expectedStatus ?? "answered"}
                      onChange={(e) =>
                        set(index, {
                          expectedStatus: e.target.value as OutcomeStatus,
                        })
                      }
                    >
                      {["answered", "not_applicable", "cant_decide"].map(
                        (status) => (
                          <option key={status}>{status}</option>
                        ),
                      )}
                    </select>
                  </label>
                )}
                {d.outcomeType === "value" && (
                  <label className="text-xs">
                    Expected unit
                    <input
                      className="mt-1 w-full rounded border border-line p-2 text-sm"
                      value={example.expectedUnit ?? ""}
                      onChange={(event) =>
                        set(index, {
                          expectedUnit: event.target.value || undefined,
                        })
                      }
                      placeholder="For example: days or USD"
                    />
                  </label>
                )}
                {Object.entries(example.input).map(([key, value]) => (
                  <label key={key} className="text-xs">
                    {key.replaceAll("_", " ")}
                    <input
                      className="mt-1 w-full rounded border border-line p-2 text-sm"
                      type={
                        typeof value === "number"
                          ? "number"
                          : key.includes("date")
                            ? "date"
                            : "text"
                      }
                      value={value === null ? "" : String(value)}
                      onChange={(e) =>
                        set(index, {
                          input: {
                            ...example.input,
                            [key]:
                              typeof value === "number"
                                ? Number(e.target.value)
                                : typeof value === "boolean"
                                  ? e.target.value === "true"
                                  : e.target.value,
                          },
                        })
                      }
                    />
                  </label>
                ))}
              </div>
              <Button
                size="sm"
                className="mt-3"
                onClick={() =>
                  setDraft((rows) => rows.filter((_, i) => i !== index))
                }
              >
                Remove example
              </Button>
            </details>
          ))}
          {draft.length === 0 && (
            <p className="text-sm text-ink-2">
              Add examples for each rule boundary and outcome, including missing
              facts.
            </p>
          )}
          <div className="flex flex-wrap gap-2">
            <Button
              onClick={() =>
                setDraft((rows) => [
                  ...rows,
                  {
                    id: `ex_${crypto.randomUUID()}`,
                    label: `Example ${rows.length + 1}`,
                    input: structuredClone(
                      rows[0]?.input ?? {
                        employee_id: "",
                        days: 1,
                        start_date: "",
                      },
                    ),
                    expected:
                      d.outcomeType === "value"
                        ? 0
                        : d.outcomeType === "checklist"
                          ? []
                          : d.outcomeType === "classification"
                            ? ""
                            : "yes",
                    origin: "Authored by owner",
                  },
                ])
              }
            >
              Add example
            </Button>
            <Button
              onClick={() => onSave(draft)}
              disabled={draft.some((row) => !row.label.trim())}
            >
              Save examples
            </Button>
          </div>
          <EngineerOnly>
            <div className="mt-4">
              <ContractEditor
                label="Example inputs"
                value={draft}
                schema={ExampleSchema.array()}
                onSave={(value) => {
                  setDraft(value);
                  onSave(value);
                }}
              />
            </div>
          </EngineerOnly>
        </div>
      </Panel>
      {!editingOnly && (
        <Panel>
          <PanelHeader title="Recorded test results" />
          {!results ? (
            <p className="p-4 text-sm text-ink-2">
              Examples have not been run for this exact working artifact.
            </p>
          ) : (
            <>
              <div className="border-b border-line p-4">
                <Badge tone={results.pass === results.total ? "brand" : "bad"}>
                  {results.pass}/{results.total} pass
                </Badge>
                <p className="mt-2 text-xs text-ink-2">
                  Coverage:{" "}
                  {results.coverage.complete
                    ? "Complete"
                    : "Incomplete; add examples before publishing"}
                </p>
                <details className="mt-3">
                  <summary className="cursor-pointer text-xs">
                    Rule and outcome coverage
                  </summary>
                  <ul className="mt-2 space-y-1 text-xs text-ink-2">
                    {Object.entries(results.coverage.rules).map(
                      ([rule, statuses]) => (
                        <li key={rule}>
                          {rule}: {statuses.join(", ")}
                        </li>
                      ),
                    )}
                    {Object.entries(results.coverage.outcomes).map(
                      ([outcome, count]) => (
                        <li key={outcome}>
                          {outcome}: {count} examples
                        </li>
                      ),
                    )}
                  </ul>
                </details>
              </div>
              <div className="overflow-auto">
                <table className="w-full text-left text-sm">
                  <thead>
                    <tr>
                      <th className="p-3">Example</th>
                      <th className="p-3">Expected</th>
                      <th className="p-3">Actual</th>
                      <th className="p-3">Result</th>
                    </tr>
                  </thead>
                  <tbody>
                    {results.results.map((row) => (
                      <tr className="border-t border-line" key={row.id}>
                        <td className="p-3">
                          {row.label}
                          <p className="text-xs text-ink-2">{row.headline}</p>
                        </td>
                        <td className="p-3">
                          <OutcomePill
                            outcome={row.expected}
                            status={row.expectedStatus}
                          />
                          {row.expectedUnit && (
                            <p className="mt-1 text-xs text-ink-2">
                              Unit: {row.expectedUnit}
                            </p>
                          )}
                        </td>
                        <td className="p-3">
                          <OutcomePill
                            outcome={row.actual}
                            status={row.actualStatus}
                          />
                          {row.actualUnit && (
                            <p className="mt-1 text-xs text-ink-2">
                              Unit: {row.actualUnit}
                            </p>
                          )}
                        </td>
                        <td className="p-3">
                          <Badge tone={row.pass ? "brand" : "bad"}>
                            {row.pass ? "Pass" : "Fail"}
                          </Badge>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </Panel>
      )}
    </section>
  );
}
