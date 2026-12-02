"use client";
import { useState } from "react";
import type {
  GlossaryTerm,
  MappingTarget,
  MappingSampleResult,
} from "@/lib/contracts/models";
import { useWorkspace } from "@/lib/hooks/use-workspace";
import { useMappingSample } from "@/lib/hooks/use-mapping-sample";
import { Button } from "@/components/ui/button";
import { Input, Select } from "@/components/ui/input";
import { MappingSampleState } from "./sample-result";
export function MappingSample({
  term,
  target,
  context,
}: {
  term: GlossaryTerm;
  target: MappingTarget;
  context?: { id: string; version: string };
}) {
  const { employees, contexts, allFields } = useWorkspace();
  const [candidate, setCandidate] = useState<MappingTarget>(target);
  const [selectedId, setSelectedId] = useState("");
  const [lastSample, setLastSample] = useState<MappingSampleResult>();
  const selected = context ?? contexts.find((item) => item.id === selectedId);
  const available = contexts.filter(
    (item) =>
      item.state !== "retired" &&
      item.pins.some((pin) => term.sourceKps.includes(pin.kpId)),
  );
  const sample = useMappingSample(selected?.id, selected?.version, term.id);
  return (
    <section
      aria-label={`Sample test for ${term.name}`}
      className="mt-4 border-t border-line pt-3"
    >
      <h3 className="text-sm font-semibold">Test on a sample</h3>
      <p className="mt-1 text-xs text-ink-2">
        Uses a synthetic employee and this Context version&apos;s test access.
        Candidate mappings can be checked before saving. This test does not
        change the saved mapping.
      </p>
      <form
        className="mt-3 flex flex-wrap items-end gap-3"
        onSubmit={(event) => {
          event.preventDefault();
          if (!selected || candidate.kind === "none") return;
          const data = new FormData(event.currentTarget);
          const raw = String(data.get("input") ?? "");
          const input =
            term.type === "number"
              ? Number(raw)
              : term.type === "bool"
                ? raw === "true"
                : raw;
          sample.mutate(
            {
              employeeId: String(data.get("employeeId")),
              target: candidate,
              ...(candidate.kind === "question" ? { input } : {}),
            },
            { onSuccess: setLastSample },
          );
        }}
      >
        {!context && (
          <label className="min-w-0 max-w-full text-xs">
            Context for test access
            <Select
              aria-label="Context for test access"
              className="mt-1 block w-full max-w-full"
              value={selectedId}
              onChange={(event) => {
                setSelectedId(event.target.value);
                sample.reset();
                setLastSample(undefined);
              }}
              required
            >
              <option value="">Choose a Context</option>
              {available.map((item) => (
                <option value={item.id} key={item.id}>
                  {item.name} · v{item.version}
                </option>
              ))}
            </Select>
          </label>
        )}
        <label className="min-w-0 max-w-full text-xs">
          Candidate mapping to test
          <Select
            aria-label="Candidate mapping to test"
            className="mt-1 block w-full max-w-full"
            value={
              candidate.kind === "field" ? candidate.fieldId : candidate.kind
            }
            onChange={(event) => {
              const value = event.target.value;
              setCandidate(
                value === "question"
                  ? { kind: "question" }
                  : value === "none"
                    ? { kind: "none" }
                    : value === "derived"
                      ? target
                      : { kind: "field", fieldId: value },
              );
              sample.reset();
              setLastSample(undefined);
            }}
          >
            <option value="none">Choose a candidate</option>
            <option value="question">Provided question value</option>
            {target.kind === "derived" && (
              <option value="derived">Current calculated value</option>
            )}
            {allFields()
              .filter((field) => field.type === term.type)
              .map((field) => (
                <option key={field.id} value={field.id}>
                  {field.dp.name} · {field.id}
                </option>
              ))}
          </Select>
        </label>
        <label className="min-w-0 max-w-full text-xs">
          Synthetic employee
          <Select
            className="mt-1 block"
            aria-label="Synthetic employee"
            name="employeeId"
            required
            defaultValue=""
          >
            <option value="">Choose a person</option>
            {employees.map((person) => (
              <option value={person.id} key={person.id}>
                {person.name}
              </option>
            ))}
          </Select>
        </label>
        {candidate.kind === "question" && (
          <label className="min-w-0 max-w-full text-xs">
            Provided test value ({term.type})
            {term.type === "bool" ? (
              <Select
                aria-label="Provided test value"
                className="mt-1 block"
                name="input"
                required
                defaultValue=""
              >
                <option value="">Choose a value</option>
                <option value="true">True</option>
                <option value="false">False</option>
              </Select>
            ) : (
              <Input
                aria-label="Provided test value"
                className="mt-1"
                name="input"
                type={
                  term.type === "number"
                    ? "number"
                    : term.type === "date"
                      ? "date"
                      : "text"
                }
                step={term.type === "number" ? "any" : undefined}
                required
              />
            )}
          </label>
        )}
        <Button
          size="sm"
          type="submit"
          disabled={!selected || candidate.kind === "none" || sample.isPending}
        >
          {sample.isPending ? "Resolving sample…" : "Test on a sample"}
        </Button>
      </form>
      {candidate.kind === "none" && (
        <p className="mt-2 text-xs text-ink-2">
          Choose a candidate mapping before testing.
        </p>
      )}
      <MappingSampleState
        result={sample.data ?? lastSample}
        employeeName={
          employees.find(
            (person) => person.id === (sample.data ?? lastSample)?.employeeId,
          )?.name
        }
        pending={sample.isPending}
        error={sample.error}
      />
    </section>
  );
}
