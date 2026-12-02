"use client";
import { useEffect, useRef } from "react";
import { useForm } from "react-hook-form";
import type { Context, AssemblyState } from "@/lib/contracts/models";
import { Panel } from "@/components/shared/panel";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Suggested } from "../suggested";
interface DescribeFields {
  name: string;
  question: string;
  outcomeType: Context["outcomeType"];
  askers: string[];
  sampleQuestions: string;
  outcomes: string;
  inputs: string;
}
export function DescribeStep({
  d,
  assembly,
  accepted,
  onAccept,
  onChange,
}: {
  d: Context;
  assembly: AssemblyState;
  accepted: boolean;
  onAccept: (fields: Record<string, unknown>) => void;
  onChange: (fields: Record<string, unknown>) => void;
}) {
  const questions = assembly.steps.describe?.sampleQuestions;
  const form = useForm<DescribeFields>({
    defaultValues: {
      name: d.name,
      question: d.question,
      outcomeType: d.outcomeType,
      askers: d.askers,
      outcomes: d.outcomes.join("\n"),
      inputs: d.inputs.join("\n"),
      sampleQuestions: Array.isArray(questions)
        ? questions.join("\n")
        : d.question,
    },
  });
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const callback = useRef(onChange);
  callback.current = onChange;
  const dirty = useRef(false);
  const flush = () => {
    if (timer.current) clearTimeout(timer.current);
    if (!dirty.current) return;
    dirty.current = false;
    const fields = form.getValues();
    callback.current({
      ...fields,
      outcomes: fields.outcomes
        .split("\n")
        .map((s) => s.trim())
        .filter(Boolean),
      inputs: fields.inputs
        .split("\n")
        .map((s) => s.trim())
        .filter(Boolean),
      sampleQuestions: fields.sampleQuestions
        .split("\n")
        .map((s) => s.trim())
        .filter(Boolean),
    });
  };
  const flushRef = useRef(flush);
  flushRef.current = flush;
  useEffect(() => {
    const sub = form.watch(() => {
      dirty.current = true;
      if (timer.current) clearTimeout(timer.current);
      timer.current = setTimeout(() => {
        if (!dirty.current) return;
        dirty.current = false;
        const fields = form.getValues();
        callback.current({
          ...fields,
          outcomes: fields.outcomes
            .split("\n")
            .map((s) => s.trim())
            .filter(Boolean),
          inputs: fields.inputs
            .split("\n")
            .map((s) => s.trim())
            .filter(Boolean),
          sampleQuestions: fields.sampleQuestions
            .split("\n")
            .map((s) => s.trim())
            .filter(Boolean),
        });
      }, 800);
    });
    return () => {
      sub.unsubscribe();
      flushRef.current();
    };
  }, [form]);
  return (
    <div className="space-y-4">
      <Panel className="p-5">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-base font-semibold">
            The question this Context answers
          </h2>
          <Suggested
            agent="Intent agent"
            reason="Drafted from Knowledge Product business context and scope."
            accepted={accepted}
            onAccept={() => {
              if (timer.current) clearTimeout(timer.current);
              dirty.current = false;
              const fields = form.getValues();
              onAccept({
                ...fields,
                outcomes: fields.outcomes
                  .split("\n")
                  .map((s) => s.trim())
                  .filter(Boolean),
                inputs: fields.inputs
                  .split("\n")
                  .map((s) => s.trim())
                  .filter(Boolean),
                sampleQuestions: fields.sampleQuestions
                  .split("\n")
                  .map((s) => s.trim())
                  .filter(Boolean),
              });
            }}
          />
        </div>
        <form
          onBlur={(event) => {
            if (
              !event.currentTarget.contains(event.relatedTarget as Node | null)
            )
              flush();
          }}
          onSubmit={(e) => {
            e.preventDefault();
            flush();
          }}
          className="space-y-4"
        >
          <div className="grid gap-4 sm:grid-cols-2">
            <label className="text-sm">
              Name
              <Input
                className="mt-1"
                {...form.register("name", { required: true })}
              />
            </label>
            <label className="text-sm">
              Question
              <Input
                className="mt-1"
                {...form.register("question", { required: true })}
              />
            </label>
          </div>
          <fieldset>
            <legend className="mb-2 text-sm font-medium">Outcome type</legend>
            <div className="flex flex-wrap gap-3">
              {["eligibility", "value", "classification", "checklist"].map(
                (type) => (
                  <label
                    className="rounded border border-line p-2 text-sm"
                    key={type}
                  >
                    <input
                      type="radio"
                      className="mr-2"
                      value={type}
                      {...form.register("outcomeType")}
                    />
                    {type}
                  </label>
                ),
              )}
            </div>
          </fieldset>
          <div className="grid gap-4 sm:grid-cols-2">
            <label className="block text-sm">
              Possible outcomes (one per line)
              <textarea
                className="mt-2 w-full rounded border border-line bg-raised p-3 text-sm"
                rows={4}
                {...form.register("outcomes")}
              />
            </label>
            <label className="block text-sm">
              Inputs needed (one per line)
              <textarea
                className="mt-2 w-full rounded border border-line bg-raised p-3 text-sm"
                rows={4}
                {...form.register("inputs")}
              />
            </label>
          </div>
          <label className="block text-sm">
            Sample questions (one per line)
            <textarea
              rows={5}
              className="mt-2 w-full rounded border border-line bg-raised p-3 text-sm"
              {...form.register("sampleQuestions")}
            />
            <span className="text-xs text-ink-2">
              At least three questions demonstrate the intended scope.
            </span>
          </label>
          <fieldset>
            <legend className="mb-2 text-sm font-medium">Who can ask</legend>
            <div className="flex flex-wrap gap-3">
              {[
                "Employees (about themselves)",
                "People managers",
                "HR agents",
                "Finance agents",
              ].map((role) => (
                <label className="text-sm" key={role}>
                  <input
                    className="mr-2"
                    type="checkbox"
                    value={role}
                    {...form.register("askers")}
                  />
                  {role}
                </label>
              ))}
            </div>
          </fieldset>
          <Button type="submit">Save description</Button>
        </form>
      </Panel>
    </div>
  );
}
