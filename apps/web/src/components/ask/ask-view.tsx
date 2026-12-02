"use client";
import { useState, useEffect } from "react";
import Link from "next/link";
import { useRuntimeContexts } from "@/lib/hooks/use-runtime-contexts";
import { canAccess } from "@/lib/permissions";
import { useRouter, useSearchParams } from "next/navigation";
import { useMutation } from "@tanstack/react-query";
import { ArrowUp } from "lucide-react";
import { api, json } from "@/lib/api/client";
import type { ContextPackage } from "@/lib/contracts/models";
import { useWorkspace, useRefreshWorkspace } from "@/lib/hooks/use-workspace";
import { useUi } from "@/lib/store";
import { AnswerCard } from "./answer-card";
import { Understood } from "./understood";
import { ErrorState } from "@/components/shared/error-state";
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
  return (
    <div className="mx-auto max-w-3xl">
      <h1
        className={`font-semibold ${pkg ? "text-2xl" : "pt-16 text-center text-[32px]"}`}
      >
        Ask about your policies
      </h1>
      <p className="mt-2 text-sm text-ink-2">
        Approved rules, source citations and the facts behind every answer.
      </p>
      <div className="mt-5">
        <label className="text-xs text-ink-2">
          Published Context
          <select
            aria-label="Published Context"
            className="mt-1 block max-w-full rounded border border-line bg-raised p-2 text-sm text-ink"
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
          </select>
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
        className="mt-6 flex gap-2 rounded-lg border border-line bg-raised p-2"
        onSubmit={(event) => {
          event.preventDefault();
          if (blocked) return;
          setPackage(undefined);
          rerun.reset();
          ask.mutate(question);
        }}
      >
        <label htmlFor="ask" className="sr-only">
          Your question
        </label>
        <input
          id="ask"
          value={question}
          onChange={(e) => setQuestion(e.target.value)}
          placeholder="Can Priya take leave, then work from Dubai?"
          className="min-w-0 flex-1 bg-transparent px-2 text-sm"
          required
          minLength={3}
          maxLength={500}
        />
        <button
          type="submit"
          disabled={pending || blocked || question.trim().length < 3}
          aria-label="Ask"
          className="grid size-9 place-items-center rounded-md bg-ink text-white disabled:opacity-40"
        >
          <ArrowUp className="size-4" />
        </button>
      </form>
      {!pkg && (
        <div className="mt-4 flex flex-wrap gap-2">
          {(previewAs
            ? [
                "Can I take 5 days leave from 14 Dec then work from Dubai for 10 days?",
                "Can I take 3 days leave from 14 Dec?",
              ]
            : examples
          ).map((text) => (
            <button
              key={text}
              className="rounded-full border border-line bg-raised px-3 py-2 text-left text-xs"
              onClick={() => {
                setQuestion(text);
                ask.mutate(text);
              }}
              disabled={pending || blocked}
            >
              {text}
            </button>
          ))}
        </div>
      )}
      {(ask.isError || rerun.isError) && (
        <ErrorState
          error={ask.error ?? rerun.error}
          retry={blocked ? undefined : () => ask.mutate(question)}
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
          {runs.length === 0 ? (
            <p className="mt-3 text-sm text-ink-2">
              Your saved runs will appear here after you ask a question.
            </p>
          ) : (
            <ul className="mt-3 divide-y divide-line rounded-lg border border-line bg-raised">
              {runs
                .filter((r) => r.mode === "live")
                .slice(0, 5)
                .map((r) => (
                  <li key={r.id}>
                    <a
                      className="block p-3 text-sm hover:bg-surface"
                      href={`/contexts/${r.contextId}/runs/${r.id}`}
                    >
                      {r.question}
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
