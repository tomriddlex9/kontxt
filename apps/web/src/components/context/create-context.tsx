"use client";
import * as Dialog from "@radix-ui/react-dialog";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { BookOpen, LayoutTemplate, Sparkles, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { api, json } from "@/lib/api/client";
import type { Context } from "@/lib/contracts/models";
import { ErrorState } from "@/components/shared/error-state";
import { useRefreshWorkspace, useWorkspace } from "@/lib/hooks/use-workspace";
import { cn } from "@/lib/utils";

const starts = [
  {
    id: "sentence",
    icon: Sparkles,
    title: "Describe the question",
    body: "Write one sentence. Agents draft all six steps from it.",
  },
  {
    id: "kps",
    icon: BookOpen,
    title: "Start from Knowledge Products",
    body: "Pick KPs or rules from the mirror; agents fill the rest.",
  },
  {
    id: "template",
    icon: LayoutTemplate,
    title: "Use a template",
    body: "Leave eligibility, expense eligibility, work from abroad, purchase approval.",
  },
];

export function CreateContext({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
}) {
  const [mode, setMode] = useState("sentence");
  const [text, setText] = useState(
    "Can an employee take sick leave without a medical certificate?",
  );
  const router = useRouter();
  const refresh = useRefreshWorkspace();
  const { kps, contexts } = useWorkspace();
  const [selected, setSelected] = useState<string[]>([]);
  const [template, setTemplate] = useState("ctx_wfa");
  const [error, setError] = useState<unknown>();
  const [pending, setPending] = useState(false);
  const create = async () => {
    setPending(true);
    try {
      const result = await api<Context>(
        "/contexts",
        json({
          name:
            mode === "template"
              ? `${contexts.find((c) => c.id === template)?.name ?? "Context"} working copy`
              : text,
          question:
            mode === "template"
              ? (contexts.find((c) => c.id === template)?.question ?? text)
              : text,
          source:
            mode === "sentence"
              ? "question"
              : mode === "kps"
                ? "knowledge"
                : "template",
          domain: "HR",
          ...(mode === "template"
            ? { templateId: template }
            : mode === "kps"
              ? { kpIds: selected }
              : {}),
        }),
      );
      await refresh();
      onOpenChange(false);
      router.push(`/contexts/${result.id}/assemble`);
    } catch (e) {
      setError(e);
    } finally {
      setPending(false);
    }
  };
  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-40 bg-ink/30 backdrop-blur-[2px]" />
        <Dialog.Content className="fixed left-1/2 top-[12vh] z-50 w-[min(560px,calc(100vw-32px))] -translate-x-1/2 rounded-xl border border-line bg-raised shadow-[var(--shadow-pop)]">
          <div className="flex items-start justify-between border-b border-line px-5 py-4">
            <div>
              <Dialog.Title className="text-[15px] font-semibold text-ink">
                Create a Context
              </Dialog.Title>
              <Dialog.Description className="mt-0.5 text-[13px] text-ink-2">
                Every option lands on a full draft. You review; agents never
                publish.
              </Dialog.Description>
            </div>
            <Dialog.Close
              className="rounded p-1 text-ink-2 hover:bg-sunken hover:text-ink"
              aria-label="Close"
            >
              <X className="size-4" />
            </Dialog.Close>
          </div>
          <div className="space-y-2 p-5">
            {starts.map((s) => (
              <button
                key={s.id}
                onClick={() => setMode(s.id)}
                aria-pressed={mode === s.id}
                className={cn(
                  "flex w-full items-start gap-3 rounded-lg border p-3 text-left transition-colors",
                  mode === s.id
                    ? "border-ink bg-surface"
                    : "border-line hover:border-line-strong",
                )}
              >
                <s.icon className="mt-0.5 size-4 text-ink-2" aria-hidden />
                <div>
                  <p className="text-[13px] font-medium text-ink">{s.title}</p>
                  <p className="text-xs text-ink-2">{s.body}</p>
                </div>
              </button>
            ))}
            {mode === "kps" && (
              <fieldset className="space-y-2 rounded border border-line p-3">
                <legend className="text-sm">Knowledge Products</legend>
                {kps
                  .filter((k) => k.state === "live")
                  .map((kp) => (
                    <label key={kp.id} className="block text-sm">
                      <input
                        type="checkbox"
                        className="mr-2"
                        checked={selected.includes(kp.id)}
                        onChange={(e) =>
                          setSelected(
                            e.target.checked
                              ? [...selected, kp.id]
                              : selected.filter((id) => id !== kp.id),
                          )
                        }
                      />
                      {kp.name}
                    </label>
                  ))}
              </fieldset>
            )}
            {mode === "template" && (
              <label className="block text-sm">
                Template
                <select
                  className="ml-2 rounded border border-line bg-raised p-2"
                  aria-label="Template"
                  value={template}
                  onChange={(e) => setTemplate(e.target.value)}
                >
                  {contexts
                    .filter((c) => c.state !== "retired")
                    .map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                </select>
              </label>
            )}
            {mode === "sentence" && (
              <div className="pt-2">
                <label
                  htmlFor="sentence"
                  className="text-xs font-medium text-ink-2"
                >
                  The question this Context answers
                </label>
                <textarea
                  id="sentence"
                  value={text}
                  onChange={(e) => setText(e.target.value)}
                  rows={2}
                  className="mt-1 w-full rounded-md border border-line bg-raised p-2.5 text-[13px] focus-visible:border-ink focus-visible:outline-none"
                />
              </div>
            )}
          </div>
          {error != null && (
            <div className="px-5">
              <ErrorState error={error} />
            </div>
          )}
          <div className="flex justify-end gap-2 border-t border-line px-5 py-3">
            <Dialog.Close asChild>
              <Button variant="ghost">Cancel</Button>
            </Dialog.Close>
            <Button
              variant="primary"
              disabled={
                pending ||
                text.trim().length < 3 ||
                (mode === "kps" && selected.length === 0)
              }
              onClick={() => void create()}
            >
              {pending ? "Creating…" : "Create draft"}
            </Button>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
