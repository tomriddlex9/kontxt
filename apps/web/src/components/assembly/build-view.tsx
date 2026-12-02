"use client";
import Link from "next/link";
import { toast } from "sonner";
import { useRouter, useSearchParams } from "next/navigation";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type {
  Context,
  ContextDetail,
  Readiness,
  ContextPackage,
  AgentRun,
  Proposal,
  ProposalChange,
} from "@/lib/contracts/models";
import { AgentRunSchema, TestResultsSchema } from "@/lib/contracts/schemas";
import { projectAssemblyPatch } from "@/lib/api/assembly-patch";
import { api, json } from "@/lib/api/client";
import {
  PinnedKnowledgeProvider,
  useRefreshWorkspace,
  useWorkspace,
} from "@/lib/hooks/use-workspace";
import { useUi } from "@/lib/store";
import { STEPS, type StepId } from "./model";
import { EngineerAuthoring } from "./engineer-authoring";
import { DescribeStep } from "./steps/describe";
import { KnowledgeStep } from "./steps/knowledge";
import { DataStep } from "./steps/data";
import { LogicStep } from "./steps/logic";
import { TestStep } from "./steps/test";
import { PublishStep } from "./steps/publish";
import { Button } from "@/components/ui/button";
import { StatePill } from "@/components/context/state-pill";
import { ErrorState } from "@/components/shared/error-state";
import { AnswerCard } from "@/components/ask/answer-card";
import { useState, useCallback, useEffect } from "react";
import { ChangeProposalDialog, canChangeProposal } from "./change-proposal";
import { ReadinessRail } from "./readiness-rail";
import { useAgentRun } from "@/lib/hooks/use-agent-run";
export function BuildView({
  context,
  step,
}: {
  context: Context;
  step: StepId;
}) {
  const router = useRouter();
  const params = useSearchParams();
  const client = useQueryClient();
  const refresh = useRefreshWorkspace();
  const { user } = useWorkspace();
  const previewAs = useUi((s) => s.previewAs);
  const [preview, setPreview] = useState<ContextPackage>();
  const [changing, setChanging] = useState<Proposal>();
  const [agent, setAgent] = useState("intent");
  const [runId, setRunId] = useState<string | undefined>(
    params.get("agentRunId") ?? undefined,
  );
  const [testRunId, setTestRunId] = useState<string | undefined>(
    params.get("testRunId") ?? undefined,
  );
  const requestedVersion = params.get("v");
  const query = useQuery({
    queryKey: ["context", context.id, requestedVersion],
    queryFn: () =>
      api<ContextDetail>(
        `/contexts/${context.id}${requestedVersion ? `?v=${requestedVersion}` : ""}`,
      ),
  });
  const d = query.data;
  const s = d?.assembly;
  const version = d?.version ?? context.version;
  const base = `/contexts/${context.id}/versions/${version}`;
  const readiness = useQuery({
    queryKey: ["readiness", context.id, version, s?.revision],
    queryFn: () => api<Readiness>(`${base}/readiness`),
    enabled: !!s,
  });
  const invalidate = async () => {
    await client.invalidateQueries({ queryKey: ["context", context.id] });
    await client.invalidateQueries({ queryKey: ["readiness", context.id] });
    void refresh();
  };
  const save = useMutation({
    scope: { id: `assembly:${context.id}:${version}` },
    mutationFn: ({
      patch,
      target = step,
    }: {
      patch: Record<string, unknown>;
      target?: StepId;
    }) =>
      api<ContextDetail>(`${base}/${target}`, {
        method: "PATCH",
        body: JSON.stringify({
          patch,
          revision:
            client.getQueryData<ContextDetail>([
              "context",
              context.id,
              requestedVersion,
            ])?.assembly.revision ?? s?.revision,
        }),
      }),
    onMutate: async ({ patch, target = step }) => {
      const key = ["context", context.id, requestedVersion];
      await client.cancelQueries({ queryKey: key });
      const previous = client.getQueryData<ContextDetail>(key);
      if (previous)
        client.setQueryData(key, projectAssemblyPatch(previous, target, patch));
      return { previous };
    },
    onError: (_error, _variables, snapshot) => {
      if (snapshot?.previous)
        client.setQueryData(
          ["context", context.id, requestedVersion],
          snapshot.previous,
        );
    },
    onSuccess: async (result, variables) => {
      const patch = variables.patch;
      if (patch.describeAccepted === true)
        toast.success("Description accepted");
      else if ("confirmedRules" in patch) toast.success("Rule confirmed");
      else if ("mappings" in patch) toast.success("Mappings saved");
      else if ("accessRequested" in patch) toast.success("Access requested");
      else if ("conflict" in patch) toast.success("Policy precedence saved");
      else if ("chainAccepted" in patch) toast.success("Chain review saved");
      else if ("examples" in patch) toast.success("Examples saved");
      else if ("callers" in patch) toast.success("Lifecycle settings saved");
      client.setQueryData(["context", context.id, requestedVersion], result);
      await invalidate();
    },
  });
  const amend = useMutation({
    mutationFn: (change: ProposalChange) =>
      api(`/proposals/${changing!.id}:change`, json(change)),
    onSuccess: async () => {
      setChanging(undefined);
      toast.success("Proposal changed");
      await invalidate();
    },
    onError: () => {
      void invalidate();
    },
  });
  const action = useMutation({
    mutationFn: ({ path, body = {} }: { path: string; body?: unknown }) =>
      api(path, json(body)),
    onSuccess: async (_result, { path }) => {
      toast.success(
        path.endsWith(":publish")
          ? "Publication request saved"
          : path.endsWith(":submit")
            ? "Approval requested"
            : path.endsWith(":withdraw")
              ? "Returned to draft"
              : path.endsWith(":working-copy")
                ? "Working copy opened"
                : path.endsWith(":accept")
                  ? "Proposal accepted"
                  : path.endsWith(":reject")
                    ? "Proposal rejected"
                    : "Changes saved",
      );
      await invalidate();
    },
  });
  const refreshAgent = useCallback(() => {
    void client.invalidateQueries({ queryKey: ["context", context.id] });
    void client.invalidateQueries({ queryKey: ["readiness", context.id] });
  }, [client, context.id]);
  const agentEvents = useAgentRun(runId, refreshAgent);
  const runAgent = useMutation({
    mutationFn: () => api<AgentRun>(`${base}/agents/${agent}:run`, json({})),
    onSuccess: (result) => {
      setRunId(result.id);
      toast.success("Agent job requested");
      const next = new URLSearchParams(params.toString());
      next.set("agentRunId", result.id);
      router.replace(`?${next}`);
      void invalidate();
    },
  });
  const testEvents = useAgentRun(testRunId, refreshAgent);
  const testRunning = Boolean(
    testRunId &&
    ["queued", "running", "reconnecting"].includes(testEvents.status),
  );
  const test = useMutation({
    mutationFn: async () => {
      setTestRunId(undefined);
      const result = await api(`${base}/tests:run`, json({}));
      const job = AgentRunSchema.safeParse(result);
      if (job.success) {
        setTestRunId(job.data.id);
        const next = new URLSearchParams(params.toString());
        next.set("testRunId", job.data.id);
        router.replace(`?${next}`);
        return;
      }
      TestResultsSchema.parse(result);
      const next = new URLSearchParams(params.toString());
      next.delete("testRunId");
      router.replace(`?${next}`);
    },
    onSuccess: async () => {
      toast.success("Test execution requested");
      await invalidate();
    },
  });
  const previewRun = useMutation({
    mutationFn: (question: string) =>
      api<ContextPackage>(
        `/contexts/${context.id}:resolve`,
        json({
          question,
          version,
          mode: "test",
        }),
      ),
    onSuccess: setPreview,
  });
  const focusTarget = params.get("focus");
  useEffect(() => {
    if (!focusTarget) return;
    const target =
      focusTarget.startsWith("confirm:") || focusTarget.startsWith("compile:")
        ? `rule:${focusTarget.split(":").slice(1).join(":")}`
        : focusTarget;
    let attempts = 0;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const focus = () => {
      const element = document.querySelector<HTMLElement>(
        `[data-readiness-target="${CSS.escape(target)}"]`,
      );
      if (element) {
        const details = element.closest("details");
        if (details) details.open = true;
        element.focus();
        element.scrollIntoView({ block: "nearest" });
        return;
      }
      if (attempts++ < 10) timer = setTimeout(focus, 100);
      else {
        const heading = document.querySelector<HTMLElement>(
          "[data-step-content] h2",
        );
        if (heading) {
          heading.tabIndex = -1;
          heading.focus();
        }
      }
    };
    timer = setTimeout(focus, 0);
    return () => {
      if (timer) clearTimeout(timer);
    };
  }, [focusTarget, step]);
  const fixBlocker = (blocker: Readiness["blockers"][number]) => {
    const next = new URLSearchParams(params.toString());
    next.set("step", blocker.step);
    next.set("focus", blocker.id);
    if (blocker.id.startsWith("mapping:"))
      next.set("term", blocker.id.slice("mapping:".length));
    router.push(`?${next}`);
  };
  const setStep = (id: StepId) => {
    const p = new URLSearchParams(params.toString());
    p.set("step", id);
    router.push(`?${p}`);
  };
  if (query.isLoading || !d || !s)
    return query.error ? (
      <ErrorState error={query.error} retry={() => void query.refetch()} />
    ) : (
      <div
        role="status"
        aria-label="Loading Assembly"
        className="h-80 animate-pulse rounded-lg bg-sunken"
      />
    );
  const blockers = readiness.data?.blockers ?? [];
  const patch = (p: Record<string, unknown>, target: StepId = step) =>
    save.mutate({ patch: p, target });
  const busy =
    save.isPending || action.isPending || test.isPending || testRunning;
  if (d.state === "live" || d.state === "expiring")
    return (
      <div className="rounded-lg border border-line bg-raised p-6">
        <h1 className="text-2xl font-semibold">Open a working copy</h1>
        <p className="my-4 text-sm text-ink-2">
          Live versions are immutable. Create a working copy to review changes
          beside v{d.version}.
        </p>
        <Button
          disabled={action.isPending}
          onClick={() => action.mutate({ path: `${base}:working-copy` })}
        >
          Create working copy
        </Button>
        {action.error && <ErrorState error={action.error} />}
      </div>
    );
  return (
    <PinnedKnowledgeProvider pins={d.pins}>
      <div>
        <ChangeProposalDialog
          proposal={changing}
          context={d}
          pending={amend.isPending}
          error={amend.error}
          onSave={(change) => amend.mutate(change)}
          onClose={() => setChanging(undefined)}
        />
        <Link href={`/contexts/${d.id}`} className="text-sm text-ink-2">
          ← {d.name}
        </Link>
        <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <h1 className="text-2xl font-semibold">Assembly</h1>
            <StatePill state={d.state} />
            <span className="text-sm text-ink-2">
              Working copy v{d.version}
            </span>
          </div>
          <span role="status" className="text-xs text-ink-2">
            {save.isPending
              ? "Saving…"
              : save.isError
                ? "Changes not saved"
                : "Saved to Studio"}
          </span>
        </div>
        <nav
          aria-label="Assembly steps"
          className="mt-6 grid grid-cols-3 overflow-hidden rounded-lg border border-line sm:grid-cols-6"
        >
          {STEPS.map((x, i) => (
            <button
              key={x.id}
              onClick={() => setStep(x.id)}
              aria-current={x.id === step ? "step" : undefined}
              className={`border-b-2 p-3 text-left text-sm ${x.id === step ? "border-brand-strong bg-raised" : "border-transparent bg-surface"}`}
            >
              {i + 1} {x.label}
              <span className="mt-1 block text-xs text-ink-2">
                {blockers.some((b) => b.step === x.id) ? "Needs attention" : ""}
              </span>
            </button>
          ))}
        </nav>
        {(save.error ||
          action.error ||
          test.error ||
          query.error ||
          readiness.error) && (
          <ErrorState
            error={
              save.error ??
              action.error ??
              test.error ??
              query.error ??
              readiness.error
            }
          />
        )}
        <div className="mt-6 grid gap-6 xl:grid-cols-[1fr_300px]">
          <div className="min-w-0">
            <fieldset
              disabled={busy || (d.state === "in_review" && step !== "publish")}
              className="space-y-4"
              data-step-content
            >
              {step === "describe" && (
                <DescribeStep
                  key={d.version}
                  d={d}
                  assembly={s}
                  accepted={s.describeAccepted}
                  onAccept={(fields) =>
                    patch({ ...fields, describeAccepted: true })
                  }
                  onChange={(fields) => patch(fields)}
                />
              )}{" "}
              {step === "knowledge" && (
                <KnowledgeStep
                  d={d}
                  confirmed={s.confirmedRules}
                  onPins={(pins) => patch({ pins })}
                  onUpgrade={(kpId, version, reason) =>
                    action.mutate({
                      path: `${base}:upgrade`,
                      body: { kpId, version, reason, revision: s.revision },
                    })
                  }
                  onConfirm={(key) =>
                    patch({ confirmedRules: [...s.confirmedRules, key] })
                  }
                />
              )}{" "}
              {step === "data" && (
                <DataStep
                  d={d}
                  mappings={s.mappings}
                  onChange={(mappings) => patch({ mappings })}
                  accessRequested={s.accessRequested}
                  onRequestAccess={(id) =>
                    patch({ accessRequested: [...s.accessRequested, id] })
                  }
                />
              )}{" "}
              {step === "logic" && (
                <LogicStep
                  d={d}
                  assembly={s}
                  onResolve={(conflict, reason) => patch({ conflict, reason })}
                  chainAccepted={s.chainAccepted}
                  onChain={() => patch({ chainAccepted: true })}
                />
              )}{" "}
              {step === "test" && (
                <TestStep
                  d={d}
                  examples={s.examples}
                  onSave={(examples) => patch({ examples })}
                  results={s.tests}
                  running={test.isPending || testRunning}
                  jobStatus={testRunId ? testEvents.status : undefined}
                  onRun={() => test.mutate()}
                />
              )}{" "}
              {step === "publish" && (
                <PublishStep
                  d={d}
                  blockers={blockers}
                  assembly={s}
                  pending={action.isPending}
                  onSubmit={() => action.mutate({ path: `${base}:submit` })}
                  onPublish={() => action.mutate({ path: `${base}:publish` })}
                  onSave={(fields) => patch(fields)}
                  onWithdraw={
                    user.roles.some((role) =>
                      ["admin", "domain_admin", "context_owner"].includes(role),
                    )
                      ? (reason) =>
                          action.mutate({
                            path: `${base}:withdraw`,
                            body: { reason },
                          })
                      : undefined
                  }
                />
              )}
              {["describe", "knowledge", "data", "logic"].includes(step) && (
                <EngineerAuthoring
                  key={`${d.version}:${step}`}
                  d={d}
                  assembly={s}
                  step={step}
                  onSave={patch}
                />
              )}
            </fieldset>
            <div className="mt-6 flex justify-between">
              <Button
                disabled={step === "describe"}
                onClick={() =>
                  setStep(
                    STEPS[
                      Math.max(0, STEPS.findIndex((x) => x.id === step) - 1)
                    ].id,
                  )
                }
              >
                Back
              </Button>
              {step !== "publish" && (
                <Button
                  onClick={() =>
                    setStep(STEPS[STEPS.findIndex((x) => x.id === step) + 1].id)
                  }
                >
                  Next: {STEPS[STEPS.findIndex((x) => x.id === step) + 1].label}
                </Button>
              )}
            </div>
          </div>
          <aside className="space-y-4 xl:sticky xl:top-20 xl:self-start">
            <ReadinessRail
              readiness={readiness.data}
              loading={readiness.isPending}
              error={readiness.error}
              onFix={fixBlocker}
              onRetry={() => void readiness.refetch()}
            />
            <section className="rounded-lg border border-line bg-raised p-4">
              <h2 className="text-sm font-semibold">Live preview</h2>
              <p className="mt-1 text-xs text-ink-2">
                Runs this working copy on local test data.
              </p>
              <form
                className="mt-3 space-y-2"
                onSubmit={(e) => {
                  e.preventDefault();
                  const form = new FormData(e.currentTarget);
                  previewRun.mutate(String(form.get("question")));
                }}
              >
                <input
                  aria-label="Sample question"
                  name="question"
                  defaultValue="Can Priya take 5 days leave from 14 Dec then work from Dubai for 10 days?"
                  className="w-full rounded border border-line p-2 text-xs"
                />
                <Button
                  disabled={previewRun.isPending || !!previewAs}
                  size="sm"
                >
                  {previewRun.isPending ? "Running…" : "Run preview"}
                </Button>
              </form>
              {previewAs && (
                <p className="mt-3 text-xs text-ink-2">
                  Stop previewing as another person before running a
                  working-copy test.
                </p>
              )}
              {previewRun.error && <ErrorState error={previewRun.error} />}
            </section>
            <section className="rounded-lg border border-line bg-raised p-4">
              <h2 className="text-sm font-semibold">Agent proposals</h2>
              <div className="mt-3 flex flex-wrap gap-2">
                <select
                  aria-label="Assembly agent"
                  className="max-w-full rounded border border-line bg-raised p-2 text-xs"
                  value={agent}
                  onChange={(e) => setAgent(e.target.value)}
                >
                  {[
                    "intake",
                    "intent",
                    "knowledge",
                    "rule_compiler",
                    "mapping",
                    "logic",
                    "test",
                    "review",
                    "triage",
                  ].map((name) => (
                    <option key={name} value={name}>
                      {name.replaceAll("_", " ")}
                    </option>
                  ))}
                </select>
                <Button
                  size="sm"
                  disabled={runAgent.isPending || d.state === "in_review"}
                  onClick={() => runAgent.mutate()}
                >
                  Run agent
                </Button>
              </div>
              <p role="status" className="mt-2 text-xs text-ink-2">
                {agentEvents.status !== "idle"
                  ? `Agent stream: ${agentEvents.status}`
                  : "Deterministic local adapters"}
              </p>
              {runAgent.error && <ErrorState error={runAgent.error} />}

              <ul className="mt-3 space-y-3">
                {s.proposals.map((p) => (
                  <li key={p.id} data-proposal-id={p.id} className="text-xs">
                    <span className="font-medium">{p.agent}</span>
                    <p className="mt-1">{p.reason}</p>
                    <span className="mt-1 block text-info">
                      {p.outcome === "open" ? "Suggested" : p.outcome}
                    </span>
                    {p.outcome === "changed" && (
                      <p className="mt-2 text-ink-2">
                        Human edits saved to{" "}
                        {p.amendment?.step ?? "the working artifact"}; original
                        proposal preserved.
                      </p>
                    )}
                    {p.outcome === "open" && (
                      <div className="mt-2 flex gap-2">
                        <Button
                          size="sm"
                          onClick={() =>
                            action.mutate({ path: `/proposals/${p.id}:accept` })
                          }
                        >
                          Accept
                        </Button>
                        {canChangeProposal(p) && (
                          <Button
                            size="sm"
                            onClick={() => {
                              amend.reset();
                              setChanging(p);
                            }}
                          >
                            Change
                          </Button>
                        )}
                        <Button
                          size="sm"
                          onClick={() =>
                            action.mutate({ path: `/proposals/${p.id}:reject` })
                          }
                        >
                          Reject
                        </Button>
                      </div>
                    )}
                  </li>
                ))}
              </ul>
            </section>
          </aside>
        </div>
        {preview && (
          <div className="mt-6">
            <AnswerCard pkg={preview} />
          </div>
        )}
      </div>
    </PinnedKnowledgeProvider>
  );
}
