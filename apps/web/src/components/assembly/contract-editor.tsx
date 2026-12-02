"use client";
import { useState } from "react";
import type { ZodType } from "zod";
import { Button } from "@/components/ui/button";
export function ContractEditor<T>({
  label,
  value,
  schema,
  onSave,
}: {
  label: string;
  value: T;
  schema: ZodType<T>;
  onSave: (value: T) => void;
}) {
  const [text, setText] = useState(() => JSON.stringify(value, null, 2));
  const [error, setError] = useState("");
  return (
    <form
      className="space-y-2"
      onSubmit={(event) => {
        event.preventDefault();
        try {
          const parsed = schema.parse(JSON.parse(text));
          setError("");
          onSave(parsed);
        } catch (err) {
          setError(
            err instanceof Error ? err.message : "Provide valid contract JSON",
          );
        }
      }}
    >
      <label className="block text-sm font-medium">
        {label}
        <textarea
          className="mt-2 w-full rounded border border-line bg-raised p-3 font-mono text-xs"
          rows={8}
          value={text}
          onChange={(event) => setText(event.target.value)}
          spellCheck={false}
        />
      </label>
      {error && (
        <p role="alert" className="text-xs text-bad">
          {error}
        </p>
      )}
      <Button type="submit">Save {label.toLowerCase()}</Button>
    </form>
  );
}
