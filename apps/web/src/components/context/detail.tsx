"use client";
import Link from "next/link";
import { useRuntimeContexts } from "@/lib/hooks/use-runtime-contexts";
import { useRouter, useSearchParams } from "next/navigation";
import { useQuery, useMutation } from "@tanstack/react-query";
import type { Context, ContextDetail } from "@/lib/contracts/models";
import { api, json } from "@/lib/api/client";
import {
  PinnedKnowledgeProvider,
  useWorkspace,
  useRefreshWorkspace,
} from "@/lib/hooks/use-workspace";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { StatePill } from "@/components/context/state-pill";
import { OutcomePill } from "@/components/shared/outcome-pill";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Panel, PanelHeader } from "@/components/shared/panel";
import { EngineerOnly, Code } from "@/components/shared/engineer";
import { ErrorState } from "@/components/shared/error-state";
import { LifecycleActions } from "./lifecycle-actions";
import { LogicFlow } from "./logic-flow";
import { formatDate } from "@/lib/format";
export function ContextDetail({ context }: { context: Context }) {
  const params = useSearchParams();
  const router = useRouter();
  const refresh = useRefreshWorkspace();
  const { findKp, findDataProduct, runs, user } = useWorkspace();
  const runtime = useRuntimeContexts();
  const version = params.get("v");
  const query = useQuery({
    queryKey: ["context", context.id, version],
    queryFn: () =>
      api<ContextDetail>(
        `/contexts/${context.id}${version ? `?v=${version}` : ""}`,
      ),
  });
  const d = query.data ?? context;
  const detail = query.data;
  const runtimeVersion =
    d.liveVersion ??
    (d.state === "live" || d.state === "expiring" ? d.version : undefined);
  const runnable = Boolean(
    runtimeVersion &&
    runtime.data?.some(
      (item) => item.id === d.id && item.version === runtimeVersion,
    ),
  );
  const edit = useMutation({
    mutationFn: () =>
      api<ContextDetail>(
        `/contexts/${d.id}/versions/${d.version}:working-copy`,
        json({}),
      ),
    onSuccess: (result) => {
      void refresh();
      router.push(`/contexts/${d.id}/assemble?v=${result.version}`);
    },
  });
  const lifecycle = useMutation({
    mutationFn: ({
      action,
      reason,
    }: {
      action: "clone" | "retire";
      reason?: string;
    }) =>
      api<ContextDetail>(
        `/contexts/${d.id}:${action}`,
        json(
          action === "clone"
            ? { name: `${d.name} copy`, version: d.version }
            : { reason },
        ),
      ),
    onSuccess: (result) => {
      void refresh();
      if (result.id !== d.id) router.push(`/contexts/${result.id}/assemble`);
      else void query.refetch();
    },
  });
  const tab = params.get("tab") ?? "overview";
  const setTab = (value: string) => {
    const p = new URLSearchParams(params.toString());
    p.set("tab", value);
    router.replace(`?${p}`);
  };
  return (
    <PinnedKnowledgeProvider pins={d.pins}>
      <div>
        <Link href="/contexts" className="text-sm text-ink-2">
          ← Contexts
        </Link>
        <div className="mt-4 flex flex-wrap justify-between gap-4">
          <div>
            <div className="flex flex-wrap items-center gap-3">
              <h1 className="text-2xl font-semibold">{d.name}</h1>
              <StatePill state={d.state} />
            </div>
            <p className="mt-2 text-sm text-ink-2">{d.question}</p>
          </div>
          <div className="flex flex-wrap gap-2">
            {user.roles.some((role) =>
              ["admin", "context_owner", "domain_admin"].includes(role),
            ) && (
              <LifecycleActions
                name={d.name}
                retired={d.state === "retired"}
                pending={lifecycle.isPending}
                onClone={() => lifecycle.mutate({ action: "clone" })}
                onRetire={(reason) =>
                  lifecycle.mutate({ action: "retire", reason })
                }
              />
            )}
            {d.state === "live" || d.state === "expiring" ? (
              <Button onClick={() => edit.mutate()} disabled={edit.isPending}>
                {edit.isPending ? "Opening…" : "Open working copy"}
              </Button>
            ) : (
              <Button asChild>
                <Link href={`/contexts/${d.id}/assemble`}>Open Assembly</Link>
              </Button>
            )}
            {runnable ? (
              <Button asChild variant="primary">
                <Link
                  href={`/ask?context=${d.id}&q=${encodeURIComponent(d.question)}`}
                >
                  Try it
                </Link>
              </Button>
            ) : (
              <Button disabled>
                {runtime.isPending ? "Checking runtime…" : "Try it"}
              </Button>
            )}
          </div>
        </div>
        {runtime.error && (
          <ErrorState
            error={runtime.error}
            retry={() => void runtime.refetch()}
          />
        )}
        {runtime.isSuccess && !runnable && (
          <p role="status" className="mt-3 text-sm text-ink-2">
            No published runtime artifact.{" "}
            <Link
              className="underline"
              href={`/contexts/${d.id}/assemble?step=publish`}
            >
              Review Assembly and readiness
            </Link>
          </p>
        )}
        {(query.error || edit.error || lifecycle.error) && (
          <ErrorState error={query.error ?? edit.error ?? lifecycle.error} />
        )}
        <div className="mt-4 flex flex-wrap gap-2">
          <Badge>
            {d.examples.pass}/{d.examples.total} examples pass
          </Badge>
          <Badge>{d.pins.length} KPs pinned</Badge>
          <Badge>Review by {formatDate(d.reviewBy)}</Badge>
        </div>
        {d.needsAttention && (
          <div className="mt-4 rounded border border-warn/30 bg-warn-wash p-3 text-sm">
            {d.needsAttention}
          </div>
        )}
        <div className="mt-6 grid grid-cols-1 gap-6 xl:grid-cols-[minmax(0,1fr)_300px]">
          <Tabs value={tab} onValueChange={setTab}>
            <TabsList>
              <TabsTrigger value="overview">Overview</TabsTrigger>
              <TabsTrigger value="logic">Logic</TabsTrigger>
              <TabsTrigger value="sources">Knowledge and data</TabsTrigger>
              <TabsTrigger value="examples">Examples</TabsTrigger>
              <TabsTrigger value="activity">Activity</TabsTrigger>
              <TabsTrigger value="package">Package</TabsTrigger>
            </TabsList>
            <TabsContent value="overview">
              <Panel className="p-5">
                <dl className="grid grid-cols-1 gap-5 sm:grid-cols-2">
                  {[
                    ["Question", d.question],
                    ["Outcomes", d.outcomes.join(", ")],
                    ["Inputs", d.inputs.join(", ")],
                    ["Who can ask", d.askers.join(", ")],
                    ["Owner", d.owner],
                    ["Callers", d.callers.join(", ") || "None configured"],
                  ].map(([label, value]) => (
                    <div key={label}>
                      <dt className="text-xs text-ink-2">{label}</dt>
                      <dd className="mt-1 text-sm">{value}</dd>
                    </div>
                  ))}
                </dl>
              </Panel>
            </TabsContent>
            <TabsContent value="logic">
              <LogicFlow context={d} />
            </TabsContent>
            <TabsContent value="sources" className="space-y-4">
              <Panel>
                <PanelHeader
                  title="Pinned Knowledge Products"
                  description="New KP versions never alter a live Context automatically."
                />
                <ul className="divide-y divide-line">
                  {d.pins.map((p) => (
                    <li
                      key={p.kpId}
                      className="flex items-center justify-between gap-3 p-4 text-sm"
                    >
                      <Link href={`/knowledge/${p.kpId}?v=${p.version}`}>
                        {findKp(p.kpId)?.name ?? p.kpId}
                      </Link>
                      <Badge>v{p.version}</Badge>
                    </li>
                  ))}
                </ul>
              </Panel>
              <Panel>
                <PanelHeader title="Data products" />
                <ul className="divide-y divide-line">
                  {d.dataProducts.map((id) => (
                    <li key={id} className="flex justify-between p-4 text-sm">
                      <Link href={`/data/products/${id}`}>
                        {findDataProduct(id)?.name ?? id}
                      </Link>
                      <Badge>
                        {findDataProduct(id)?.access ?? "Unavailable"}
                      </Badge>
                    </li>
                  ))}
                </ul>
              </Panel>
            </TabsContent>
            <TabsContent value="examples">
              <Panel>
                <PanelHeader
                  title="Examples"
                  actions={
                    <Button asChild>
                      <Link href={`/contexts/${d.id}/assemble?step=test`}>
                        Run examples
                      </Link>
                    </Button>
                  }
                />
                {detail?.assembly.tests ? (
                  <ul className="divide-y divide-line">
                    {detail.assembly.tests.results.map((e) => (
                      <li
                        key={e.id}
                        className="flex justify-between gap-3 p-4 text-sm"
                      >
                        <span>{e.label}</span>
                        <Badge tone={e.pass ? "brand" : "bad"}>
                          {e.pass ? "Pass" : "Fail"}
                        </Badge>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="p-4 text-sm text-ink-2">
                    No test results on this version yet.
                  </p>
                )}
              </Panel>
            </TabsContent>
            <TabsContent value="activity">
              <Panel>
                <PanelHeader title="Saved runs" />
                {runs.filter((r) => r.contextId === d.id).length === 0 ? (
                  <p className="p-4 text-sm text-ink-2">No saved runs yet.</p>
                ) : (
                  <ul className="divide-y divide-line">
                    {runs
                      .filter((r) => r.contextId === d.id)
                      .map((r) => (
                        <li key={r.id}>
                          <Link
                            href={`/contexts/${d.id}/runs/${r.id}`}
                            className="flex justify-between p-4 text-sm"
                          >
                            <span>{r.question}</span>
                            <OutcomePill outcome={r.outcome} />
                          </Link>
                        </li>
                      ))}
                  </ul>
                )}
              </Panel>
            </TabsContent>
            <TabsContent value="package">
              <Panel className="p-5">
                <h2 className="text-sm font-semibold">Context package</h2>
                <p className="mt-2 text-sm text-ink-2">
                  Every completed run stores its outcome, conditions, facts,
                  citations and trace in one package.
                </p>
                {runs
                  .filter((r) => r.contextId === d.id)
                  .map((r) => (
                    <Link
                      key={r.id}
                      href={`/contexts/${d.id}/runs/${r.id}`}
                      className="mt-3 block text-sm underline"
                    >
                      Open package from {r.at}
                    </Link>
                  ))}
                {!runs.some((r) => r.contextId === d.id) && (
                  <p className="mt-3 text-sm text-ink-2">
                    Run this Context from Ask to inspect a package.
                  </p>
                )}
              </Panel>
            </TabsContent>
          </Tabs>
          <aside className="space-y-4">
            <Panel className="p-4">
              <h2 className="text-sm font-semibold">Versions</h2>
              <ul className="mt-3 space-y-2">
                {detail?.versions.map((v) => (
                  <li key={v.version}>
                    <Link
                      className="text-sm underline"
                      href={`?v=${v.version}&tab=${tab}`}
                    >
                      v{v.version} · {v.state.replaceAll("_", " ")}
                    </Link>
                  </li>
                ))}
              </ul>
              {!detail && <p className="mt-2 text-sm">v{d.version}</p>}
            </Panel>
            <EngineerOnly>
              <Panel className="p-4">
                <h2 className="text-sm font-semibold">Identity</h2>
                <Code>{d.id}</Code>
                <p className="mt-2 text-xs">POST /v1/contexts/{d.id}:run</p>
              </Panel>
            </EngineerOnly>
          </aside>
        </div>
      </div>
    </PinnedKnowledgeProvider>
  );
}
