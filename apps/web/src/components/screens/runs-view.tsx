"use client";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useQuery, useMutation } from "@tanstack/react-query";
import { useWorkspace } from "@/lib/hooks/use-workspace";
import { api, json } from "@/lib/api/client";
import type {
  AgentRunSummary,
  EgressEventSummary,
  ExceptionCase,
  AppUser,
} from "@/lib/contracts/models";
import { PageHeader } from "@/components/shared/page-header";
import { ErrorState } from "@/components/shared/error-state";
import { Button } from "@/components/ui/button";
import { Select } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { OutcomePill } from "@/components/shared/outcome-pill";
import { ExceptionPanel } from "@/components/runs/exception-panel";
import { Empty } from "@/components/shared/empty";
export function RunsView({
  initialOutcomeValue,
}: {
  initialOutcomeValue: string;
}) {
  const { contexts, runs, user, findKp } = useWorkspace();
  const params = useSearchParams();
  const router = useRouter();
  const type = params.get("type") ?? "runs";
  const outcome = params.get("outcome") ?? initialOutcomeValue;
  const mode = params.get("mode") ?? "all";
  const context = params.get("context") ?? "all";
  const update = (key: string, value: string) => {
    const p = new URLSearchParams(params.toString());
    p.set(key, value);
    router.replace(`?${p}`);
  };
  const agents = useQuery({
    queryKey: ["agent-runs"],
    queryFn: () => api<AgentRunSummary[]>("/agent-runs"),
    enabled: type === "agents",
  });
  const egress = useQuery({
    queryKey: ["egress-events"],
    queryFn: () => api<EgressEventSummary[]>("/egress/events"),
    enabled: type === "egress" && user.roles.includes("admin"),
  });
  const exceptions = useQuery({
    queryKey: ["exceptions"],
    queryFn: () => api<ExceptionCase[]>("/exceptions"),
  });
  const owners = useQuery({
    queryKey: ["data-owners"],
    queryFn: () => api<AppUser[]>("/data-owners"),
  });
  const followup = useMutation({
    mutationFn: ({
      id,
      action,
      body,
    }: {
      id: string;
      action: "assign" | "resolve";
      body: Record<string, string>;
    }) => api(`/exceptions/${id}:${action}`, json(body)),
    onSuccess: () => void exceptions.refetch(),
  });
  const list = runs.filter(
    (r) =>
      (outcome === "all" ||
        r.outcome === outcome ||
        r.outcomeStatus === outcome) &&
      (mode === "all" || r.mode === mode) &&
      (context === "all" || r.contextId === context),
  );
  return (
    <>
      <PageHeader
        title="Run history"
        description="Recorded answers, tests, agent runs and KP egress events."
      />
      {(followup.error || exceptions.error) && (
        <ErrorState error={followup.error ?? exceptions.error} />
      )}
      <ExceptionPanel
        cases={exceptions.data ?? []}
        owners={owners.data ?? []}
        runs={runs}
        selected={params.get("exception")}
        pending={followup.isPending}
        onAssign={(id, ownerId, reason) =>
          followup.mutate({ id, action: "assign", body: { ownerId, reason } })
        }
        onResolve={(id, runId, reason) =>
          followup.mutate({ id, action: "resolve", body: { runId, reason } })
        }
      />
      <div className="mb-4 flex flex-wrap gap-2">
        <Select
          aria-label="Run type"
          value={type}
          onChange={(e) => update("type", e.target.value)}
        >
          <option value="runs">Answers and tests</option>
          <option value="agents">Agent runs</option>
          {user.roles.includes("admin") && (
            <option value="egress">KP egress events</option>
          )}
        </Select>
        {type === "runs" && (
          <>
            <Select
              aria-label="Outcome"
              value={outcome}
              onChange={(e) => update("outcome", e.target.value)}
            >
              <option value="all">All outcomes</option>
              <option value="answered">Answered (all types)</option>
              <option value="not_applicable">Not applicable</option>
              <option value="yes">Yes</option>
              <option value="yes_with_conditions">Yes, with conditions</option>
              <option value="no">No</option>
              <option value="cant_decide">Can&apos;t decide</option>
            </Select>
            <Select
              aria-label="Mode"
              value={mode}
              onChange={(e) => update("mode", e.target.value)}
            >
              <option value="all">Live and test</option>
              <option value="live">Live only</option>
              <option value="test">Test only</option>
            </Select>
            <Select
              aria-label="Context"
              value={context}
              onChange={(e) => update("context", e.target.value)}
            >
              <option value="all">All Contexts</option>
              {contexts.map((c) => (
                <option value={c.id} key={c.id}>
                  {c.name}
                </option>
              ))}
            </Select>
          </>
        )}
      </div>
      {type === "runs" &&
        (list.length === 0 ? (
          <Empty
            title="No runs match"
            body="Saved runs will appear here. Clear filters or ask a question."
            action={
              <Button asChild>
                <Link
                  href={
                    outcome !== "all" || mode !== "all" || context !== "all"
                      ? "/runs"
                      : "/ask"
                  }
                >
                  {outcome !== "all" || mode !== "all" || context !== "all"
                    ? "Clear filters"
                    : "Ask a question"}
                </Link>
              </Button>
            }
          />
        ) : (
          <div className="overflow-auto rounded-lg border border-line bg-raised">
            <table className="w-full text-left text-sm">
              <thead>
                <tr>
                  <th className="p-3">Question</th>
                  <th className="p-3">Context</th>
                  <th className="p-3">Outcome</th>
                  <th className="p-3">When</th>
                </tr>
              </thead>
              <tbody>
                {list.map((r) => (
                  <tr key={r.id} className="border-t border-line">
                    <td className="max-w-md p-3">
                      <Link
                        href={`/contexts/${r.contextId}/runs/${r.id}`}
                        className="underline"
                      >
                        {r.question}
                      </Link>
                    </td>
                    <td className="p-3">
                      {contexts.find((c) => c.id === r.contextId)?.name ??
                        r.contextId}{" "}
                      v{r.version}
                      <p className="text-xs text-ink-2">{r.mode}</p>
                    </td>
                    <td className="p-3">
                      <OutcomePill
                        outcome={r.outcome}
                        status={r.outcomeStatus}
                      />
                    </td>
                    <td className="p-3 text-xs text-ink-2">{r.at}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ))}
      {type === "agents" && (
        <>
          {agents.error && (
            <ErrorState
              error={agents.error}
              retry={() => void agents.refetch()}
            />
          )}{" "}
          {agents.isPending ? (
            <div
              className="h-40 animate-pulse rounded bg-sunken"
              role="status"
              aria-label="Loading agent runs"
            />
          ) : agents.data?.length ? (
            <ul className="divide-y divide-line rounded-lg border border-line bg-raised">
              {agents.data.map((run) => (
                <li
                  key={run.id}
                  className="flex flex-wrap items-center justify-between gap-3 p-4 text-sm"
                >
                  <div>
                    <Link
                      className="underline"
                      href={`/contexts/${run.contextId}/assemble?agentRunId=${run.id}`}
                    >
                      {run.agent.replaceAll("_", " ")}
                    </Link>
                    <p className="text-xs text-ink-2">
                      {contexts.find((c) => c.id === run.contextId)?.name ??
                        run.contextId}{" "}
                      v{run.version} · {run.at}
                    </p>
                  </div>
                  <Badge>{run.status}</Badge>
                </li>
              ))}
            </ul>
          ) : (
            <Empty
              title="No agent runs"
              body="Run an Assembly agent to see its recorded activity here."
            />
          )}
        </>
      )}
      {type === "egress" && (
        <>
          {!user.roles.includes("admin") ? (
            <p role="alert">
              An administrator role is required to inspect egress events.
            </p>
          ) : egress.error ? (
            <ErrorState
              error={egress.error}
              retry={() => void egress.refetch()}
            />
          ) : egress.isPending ? (
            <div
              className="h-40 animate-pulse rounded bg-sunken"
              role="status"
              aria-label="Loading egress events"
            />
          ) : egress.data?.length ? (
            <ul className="divide-y divide-line rounded-lg border border-line bg-raised">
              {egress.data.map((event) => (
                <li
                  key={event.id}
                  className="flex flex-wrap items-center justify-between gap-3 p-4 text-sm"
                >
                  <div>
                    {event.type}
                    <p className="text-xs text-ink-2">
                      {event.kpId
                        ? (findKp(event.kpId)?.name ?? event.kpId)
                        : "Unvalidated event"}{" "}
                      {event.version && `v${event.version}`} · {event.at}
                    </p>
                  </div>
                  <Badge
                    tone={event.status === "quarantined" ? "warn" : "neutral"}
                  >
                    {event.status}
                  </Badge>
                </li>
              ))}
            </ul>
          ) : (
            <Empty
              title="No KP egress events"
              body="Ingested and quarantined events will appear here."
            />
          )}
        </>
      )}
    </>
  );
}
