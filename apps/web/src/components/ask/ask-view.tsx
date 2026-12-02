"use client";
import { useState, useEffect } from "react";
import Link from "next/link";
import { useRuntimeContexts } from "@/lib/hooks/use-runtime-contexts";
import { canAccess } from "@/lib/permissions";
import { useRouter, useSearchParams } from "next/navigation";
import { useMutation } from "@tanstack/react-query";
import { ArrowUp, ArrowUpRight, MessageSquareText } from "lucide-react";
import { api, json } from "@/lib/api/client";
import type { ContextPackage } from "@/lib/contracts/models";
import { useWorkspace, useRefreshWorkspace } from "@/lib/hooks/use-workspace";
import { useUi } from "@/lib/store";
import { AnswerCard } from "./answer-card";
import { Understood } from "./understood";
import { ErrorState } from "@/components/shared/error-state";
import { OutcomePill } from "@/components/shared/outcome-pill";
import { Select } from "@/components/ui/input";
const examples = [
  "Can Priya take 5 days leave from 14 Dec and then work from Dubai for 10 days?",
  "Can Rahul work from Dubai for 12 days after 5 days leave from 14 Dec?",
  "Can Arjun work from Singapore for 5 days after 2 days leave from 14 Dec?",
  "Can Meera work from London for 8 days after 5 days leave from 14 Dec?",
];
export function AskView() {
  const params = useSearchParams();
  const router = useRouter();
  const runtime = useRuntimeContexts();
  const selectedId = params.get("context") ?? "";
  const [question, setQuestion] = useState(params.get("q") ?? "");
  const [pkg, setPackage] = useState<ContextPackage>();
  const previewAs = useUi((s) => s.previewAs);
  const { runs, user, kps } = useWorkspace();
  const recentQuestions = runs
    .filter((run) => run.mode === "live" && run.question.trim())
    .slice(0, 5);
  const unavailable = Boolean(
    selectedId &&
    runtime.isSuccess &&
    !runtime.data.some((item) => item.id === selectedId),
  );
  const blocked =
    runtime.isPending ||
    runtime.isError ||
    !runtime.data?.length ||
    unavailable;
  const refresh = useRefreshWorkspace();
  const ask = useMutation({
    mutationFn: (text: string) =>
      api<ContextPackage>(
        "/ask",
        json({
          question: text,
          ...(params.get("context")
            ? { context_id: params.get("context") }
            : {}),
          ...(previewAs ? { preview_as: previewAs } : {}),
        }),
      ),
    onSuccess: (data) => {
      setPackage(data);
      void refresh();
    },
  });
  const rerun = useMutation({
    mutationFn: (inputs: Record<string, unknown>) =>
      api<ContextPackage>(
        `/contexts/${pkg!.context.id}:run`,
        json({
          employee_id: inputs.employee_id,
          inputs,
          ...(previewAs ? { preview_as: previewAs } : {}),
        }),
      ),
    onSuccess: (data) => {
      setPackage(data);
      void refresh();
    },
  });
  const resetAsk = ask.reset;
  const resetRerun = rerun.reset;
  useEffect(() => {
    setPackage(undefined);
    resetAsk();
    resetRerun();
  }, [previewAs, selectedId, resetAsk, resetRerun]);
  const pending = ask.isPending || rerun.isPending;
  const submitQuestion = (text: string) => {
    if (blocked || pending || text.trim().length < 3) return;
    setQuestion(text);
    setPackage(undefined);
    rerun.reset();
    ask.mutate(text);
  };
  return (
    <div className="mx-auto max-w-3xl">
      <div className={pkg ? "" : "pb-3 pt-8 text-center sm:pt-12"}>
        {!pkg && (
          <span className="mx-auto mb-5 grid size-10 place-items-center rounded-lg border border-line bg-raised text-brand-ink">
            <MessageSquareText className="size-5" aria-hidden />
          </span>
        )}
        <h1
          className={`font-semibold tracking-[-0.02em] ${pkg ? "text-2xl" : "text-[28px] leading-9 sm:text-[32px] sm:leading-10"}`}
        >
          Ask about your policies
        </h1>
        <p className="mt-2 text-sm text-ink-2">
          Approved rules, source citations and the facts behind every answer.
        </p>
      </div>
      <div className="mt-5">
        <label className="text-xs text-ink-2">
          Published Context
          <Select
            aria-label="Published Context"
            className="mt-1 block h-9 w-full max-w-full sm:w-auto"
            value={selectedId}
            disabled={runtime.isPending || runtime.isError}
            onChange={(event) => {
              const next = new URLSearchParams(params.toString());
              if (event.target.value) next.set("context", event.target.value);
              else next.delete("context");
              router.replace(`?${next}`);
            }}
          >
            <option value="">Find a published Context from my question</option>
            {unavailable && (
              <option value={selectedId} disabled>
                Unavailable Context selection
              </option>
            )}
            {runtime.data?.map((item) => (
              <option key={item.id} value={item.id}>
                {item.name} · v{item.version}
              </option>
            ))}
          </Select>
        </label>
        {runtime.isPending && (
          <p role="status" className="mt-2 text-xs text-ink-2">
            Loading published runtime Contexts…
          </p>
        )}
        {runtime.error && (
          <ErrorState
            error={runtime.error}
            retry={() => void runtime.refetch()}
          />
        )}
        {runtime.isSuccess && (unavailable || runtime.data.length === 0) && (
          <p role="status" className="mt-2 text-sm text-ink-2">
            {unavailable
              ? "This Context has no published runtime artifact."
              : "No published runtime Contexts are available in your scope."}{" "}
            {selectedId && canAccess(user.roles, "contexts") ? (
              <Link
                className="underline"
                href={`/contexts/${selectedId}/assemble?step=publish`}
              >
                Review Assembly and readiness
              </Link>
            ) : (
              "Ask the Context owner to review publication and caller access."
            )}
          </p>
        )}
      </div>
      <form
        className="mt-4 rounded-lg border border-line-strong bg-raised focus-within:border-ink"
        onSubmit={(event) => {
          event.preventDefault();
          submitQuestion(question);
        }}
      >
        <label
          htmlFor="ask"
          className="block px-4 pt-4 text-[13px] font-medium"
        >
          Your question
        </label>
        <textarea
          id="ask"
          value={question}
          onChange={(e) => setQuestion(e.target.value)}
          placeholder="Can Priya take leave, then work from Dubai?"
          className="block min-h-28 w-full resize-y bg-transparent px-4 py-3 text-sm leading-6 placeholder:text-ink-2 focus-visible:outline-offset-[-4px]"
          rows={3}
          aria-describedby="ask-hint"
          onKeyDown={(event) => {
            if ((event.metaKey || event.ctrlKey) && event.key === "Enter") {
              event.preventDefault();
              event.currentTarget.form?.requestSubmit();
            }
          }}
          required
          minLength={3}
          maxLength={500}
        />
        <div className="flex items-center justify-between gap-3 rounded-b-lg border-t border-line bg-surface px-3 py-2">
          <p id="ask-hint" className="text-xs text-ink-2">
            Ctrl or ⌘ + Enter to ask
          </p>
          <button
            type="submit"
            disabled={pending || blocked || question.trim().length < 3}
            aria-label="Ask"
            className="inline-flex h-9 items-center gap-2 rounded-md bg-ink px-3 text-[13px] font-medium text-white hover:bg-ink/85 disabled:opacity-40"
          >
            {pending ? "Running…" : "Ask"}
            <ArrowUp className="size-4" aria-hidden />
          </button>
        </div>
      </form>
      {!pkg && !pending && (
        <section className="mt-6" aria-label="Example questions">
          <h2 className="mb-3 text-xs font-medium text-ink-2">
            Try an example
          </h2>
          <div className="grid gap-2 sm:grid-cols-2">
            {(previewAs
              ? [
                  "Can I take 5 days leave from 14 Dec then work from Dubai for 10 days?",
                  "Can I take 3 days leave from 14 Dec?",
                ]
              : examples
            ).map((text) => (
              <button
                key={text}
                className="flex items-start justify-between gap-3 rounded-md border border-line bg-surface p-3 text-left text-[13px] leading-5 text-ink-2 hover:border-line-strong hover:bg-raised hover:text-ink disabled:opacity-50"
                onClick={() => submitQuestion(text)}
                disabled={pending || blocked}
              >
                {text}
                <ArrowUpRight
                  className="mt-0.5 size-3.5 shrink-0"
                  aria-hidden
                />
              </button>
            ))}
          </div>
        </section>
      )}
      {(ask.isError || rerun.isError) && (
        <ErrorState
          error={ask.error ?? rerun.error}
          retry={
            blocked
              ? undefined
              : () => {
                  if (rerun.isError && rerun.variables)
                    rerun.mutate(rerun.variables);
                  else submitQuestion(question);
                }
          }
        />
      )}
      <div aria-live="polite" aria-busy={pending} className="mt-6 space-y-4">
        {pending && (
          <div
            aria-label="Running Context"
            className="h-44 animate-pulse rounded-lg bg-sunken"
          />
        )}
        {pkg && (
          <>
            <Understood
              input={pkg.inputs}
              onChange={(inputs) => rerun.mutate(inputs)}
              disabled={pending || blocked}
            />
            <AnswerCard
              pkg={pkg}
              knowledgeProducts={kps}
              canOpenKnowledge={canAccess(user.roles, "knowledge")}
            />
          </>
        )}
      </div>
      {!pkg && !previewAs && (
        <section className="mt-12">
          <h2 className="text-sm font-semibold">Recent questions</h2>
          {recentQuestions.length === 0 ? (
            <p className="mt-3 text-sm text-ink-2">
              Your saved runs will appear here after you ask a question.
            </p>
          ) : (
            <ul className="mt-3 divide-y divide-line rounded-lg border border-line bg-raised">
              {recentQuestions.map((r) => (
                <li key={r.id}>
                  <a
                    className="flex flex-wrap items-center justify-between gap-2 p-3 text-[13px] hover:bg-surface"
                    href={`/contexts/${r.contextId}/runs/${r.id}`}
                  >
                    <span className="min-w-0 flex-1 basis-64">
                      {r.question}
                    </span>
                    <OutcomePill outcome={r.outcome} status={r.outcomeStatus} />
                  </a>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}
    </div>
  );
}
