"use client";
import { useState } from "react";
import { z } from "zod";
import type { AssemblyState, Manifest, Context } from "@/lib/contracts/models";
import {
  ManifestRuleSchema,
  ManifestBindingSchema,
} from "@/lib/contracts/schemas";
import { EngineerOnly } from "@/components/shared/engineer";
import { Panel, PanelHeader } from "@/components/shared/panel";
import { Button } from "@/components/ui/button";
import { ContractEditor } from "./contract-editor";
import type { StepId } from "./model";
const relationships = z.array(
  z.object({ left: z.string().min(1), right: z.string().min(1) }),
);
const chains = z.array(
  z.object({
    when: z.string().min(1),
    context_id: z.string().min(1),
    version: z.string().min(1),
  }),
);
const conditions = z.array(
  z.object({
    when: z.string().optional(),
    text: z.string().min(1),
    policy: z.string().min(1),
  }),
);
const rules = ManifestRuleSchema.array();
const bindings = ManifestBindingSchema.array();
function parseOr<T>(schema: ZodType<T>, value: unknown, fallback: T): T {
  const result = schema.safeParse(value);
  return result.success ? result.data : fallback;
}
import type { ZodType } from "zod";
export function EngineerAuthoring({
  d,
  assembly,
  step,
  onSave,
}: {
  d: Context;
  assembly: AssemblyState;
  step: StepId;
  onSave: (patch: Record<string, unknown>) => void;
}) {
  const value = assembly.steps[step] ?? {};
  const [output, setOutput] = useState(String(value.outputExpression ?? ""));
  const [outputUnit, setOutputUnit] = useState(String(value.outputUnit ?? ""));
  return (
    <EngineerOnly>
      <Panel className="mt-6">
        <PanelHeader
          title="Contract authoring"
          description="Changes create a new tested artifact and require fresh approvals. Source policies and caller permissions remain enforced."
        />
        <div className="space-y-6 p-5">
          {step === "describe" && (
            <ContractEditor
              label="Input schema"
              value={parseOr(
                z.record(z.string(), z.unknown()),
                value.inputSchema,
                { type: "object", properties: {}, additionalProperties: false },
              )}
              schema={z.record(z.string(), z.unknown())}
              onSave={(inputSchema) => onSave({ inputSchema })}
            />
          )}{" "}
          {step === "knowledge" && (
            <ContractEditor
              label="Compiled rules"
              value={parseOr(rules, value.compiledRules, [])}
              schema={rules}
              onSave={(compiledRules) => onSave({ compiledRules })}
            />
          )}{" "}
          {step === "data" && (
            <>
              <ContractEditor
                label="Data products"
                value={parseOr(
                  z.array(z.string()),
                  value.dataProducts,
                  d.dataProducts,
                )}
                schema={z.array(z.string())}
                onSave={(dataProducts) => onSave({ dataProducts })}
              />
              <ContractEditor
                label="Bindings"
                value={parseOr(bindings, value.bindings, [])}
                schema={bindings}
                onSave={(bindings) => onSave({ bindings })}
              />
              <ContractEditor
                label="Relationships"
                value={parseOr(relationships, value.relationships, [])}
                schema={relationships}
                onSave={(relationships) => onSave({ relationships })}
              />
            </>
          )}{" "}
          {step === "logic" && (
            <>
              <form
                onSubmit={(event) => {
                  event.preventDefault();
                  onSave({
                    outputExpression: output,
                    ...(d.outcomeType === "value" ? { outputUnit } : {}),
                  });
                }}
              >
                <label className="block text-sm font-medium">
                  Output expression
                  <textarea
                    className="mt-2 w-full rounded border border-line p-3 font-mono text-xs"
                    rows={3}
                    value={output}
                    onChange={(event) => setOutput(event.target.value)}
                    required={d.outcomeType !== "eligibility"}
                  />
                </label>
                <p className="my-2 text-xs text-ink-2">
                  CEL expression returning the {d.outcomeType} output. It can
                  use approved facts and inputs only.
                </p>
                {d.outcomeType === "value" && (
                  <label className="mb-3 block text-sm">
                    Output unit
                    <input
                      className="mt-1 w-full rounded border border-line p-2"
                      value={outputUnit}
                      onChange={(event) => setOutputUnit(event.target.value)}
                      placeholder="For example: days or USD"
                    />
                  </label>
                )}
                <Button type="submit">Save output expression</Button>
              </form>
              <ContractEditor
                label="Rule order"
                value={parseOr(z.array(z.string()), value.order, [])}
                schema={z.array(z.string())}
                onSave={(order) => onSave({ order })}
              />
              <ContractEditor
                label="Chained Contexts"
                value={parseOr(chains, value.chains, [] as Manifest["chains"])}
                schema={chains}
                onSave={(saved) =>
                  onSave({ chains: saved, chainAccepted: false })
                }
              />
              <ContractEditor
                label="Conditions"
                value={parseOr(
                  conditions,
                  value.conditions,
                  [] as Manifest["conditions"],
                )}
                schema={conditions}
                onSave={(saved) => onSave({ conditions: saved })}
              />
            </>
          )}
        </div>
      </Panel>
    </EngineerOnly>
  );
}
