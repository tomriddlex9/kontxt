"use client";
import Link from "next/link";
import { ArrowLeft, CalendarClock, FileText, Workflow } from "lucide-react";
import type { Kp } from "@/lib/types";
import { useWorkspace } from "@/lib/hooks/use-workspace";
import { formatDate } from "@/lib/format";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Panel, PanelHeader } from "@/components/shared/panel";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { EngineerOnly, Code } from "@/components/shared/engineer";

export function KpDetail({ kp }: { kp: Kp }) {
  const { contexts, glossary } = useWorkspace();
  const usedBy = contexts.filter((d) => d.pins.some((p) => p.kpId === kp.id));
  const terms = glossary.filter((g) => g.sourceKps.includes(kp.id));
  return (
    <div>
      <Link
        href="/knowledge"
        className="mb-4 inline-flex items-center gap-1.5 text-[13px] text-ink-2 hover:text-ink"
      >
        <ArrowLeft className="size-3.5" />
        Knowledge
      </Link>
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="flex flex-wrap items-center gap-3">
          <h1 className="text-2xl font-semibold">{kp.name}</h1>
          <Badge tone="brand" dot>
            Live
          </Badge>
        </div>
        <div className="flex gap-2">
          <Button asChild variant="primary">
            <Link href="/contexts/ctx_sick_cert/assemble">
              <Workflow />
              Start a Context from this
            </Link>
          </Button>
        </div>
      </div>
      <div className="mt-4 flex flex-wrap gap-2">
        <Badge tone="brand">{kp.confidence} confidence</Badge>
        <Badge>
          <CalendarClock className="size-3" />
          Review by {formatDate(kp.reviewBy)}
        </Badge>
        <Badge>
          <FileText className="size-3" />
          {kp.rulesTraced[0]}/{kp.rulesTraced[1]} rules traced to source
        </Badge>
      </div>

      <div className="mt-6 grid gap-6 lg:grid-cols-[1fr_300px]">
        <Tabs defaultValue="overview">
          <TabsList>
            <TabsTrigger value="overview">Overview</TabsTrigger>
            <TabsTrigger value="rules" count={kp.rules.length}>
              Rules
            </TabsTrigger>
            <TabsTrigger value="keywords">Keywords</TabsTrigger>
            <TabsTrigger value="glossary" count={terms.length}>
              Glossary terms
            </TabsTrigger>
          </TabsList>
          <TabsContent value="overview">
            <Panel className="grid gap-6 p-5 md:grid-cols-2">
              <div>
                <h3 className="text-sm font-semibold">Business context</h3>
                <p className="mt-1.5 text-[13px] text-ink-2">
                  {kp.businessContext}
                </p>
              </div>
              <div>
                <h3 className="text-sm font-semibold">Scope</h3>
                <p className="mt-1.5 text-[13px] text-ink-2">
                  <span className="text-ink">In scope:</span> {kp.scopeIn}
                </p>
                <p className="mt-1.5 text-[13px] text-ink-2">
                  <span className="text-ink">Out of scope:</span> {kp.scopeOut}
                </p>
              </div>
              <div>
                <h3 className="text-sm font-semibold">Stakeholders</h3>
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {kp.stakeholders.map((s) => (
                    <Badge key={s}>{s}</Badge>
                  ))}
                </div>
              </div>
              <div>
                <h3 className="text-sm font-semibold">Preconditions</h3>
                <ul className="mt-1.5 list-disc space-y-1 pl-4 text-[13px] text-ink-2">
                  {kp.preconditions.map((p) => (
                    <li key={p}>{p}</li>
                  ))}
                </ul>
              </div>
            </Panel>
          </TabsContent>
          <TabsContent value="rules">
            <Panel>
              <ul className="divide-y divide-line">
                {kp.rules.length === 0 && (
                  <li className="px-4 py-4 text-[13px] text-ink-2">
                    This pinned Knowledge Product contains no recorded rules.{" "}
                    <Link href="/knowledge" className="underline">
                      Browse Knowledge Products
                    </Link>
                  </li>
                )}
                {kp.rules.map((r) => (
                  <li
                    key={r.id}
                    id={`rule-${r.id}`}
                    className="px-4 py-4 text-[13px]"
                  >
                    <p className="mb-1 text-xs text-ink-2">Rule {r.n}</p>
                    <p>
                      <span className="mr-2 text-[11px] font-semibold text-ink-2">
                        IF
                      </span>
                      {r.when}
                    </p>
                    <p className="mt-1">
                      <span className="mr-2 text-[11px] font-semibold text-ink-2">
                        THEN
                      </span>
                      {r.then}
                    </p>
                    {r.exceptions && (
                      <p className="mt-1 text-ink-2">
                        <span className="text-ink">Exceptions:</span>{" "}
                        {r.exceptions}
                      </p>
                    )}
                    <div className="mt-2 flex flex-wrap gap-1.5">
                      {r.params.map((x) => (
                        <span
                          key={x.name}
                          className="rounded border border-line bg-surface px-1.5 py-0.5 text-xs text-ink-2"
                        >
                          {x.name} = {x.value}
                        </span>
                      ))}
                      <Badge tone="outline">p.{r.page}</Badge>
                    </div>
                    <EngineerOnly>
                      {r.cel && (
                        <p className="mt-2">
                          <Code>{r.cel}</Code>
                        </p>
                      )}
                    </EngineerOnly>
                  </li>
                ))}
              </ul>
            </Panel>
          </TabsContent>
          <TabsContent value="keywords">
            <div className="grid gap-4 md:grid-cols-2">
              <Panel>
                <PanelHeader title="Thresholds and limits" />
                <ul className="divide-y divide-line">
                  {kp.thresholds.map((t) => (
                    <li key={t} className="px-4 py-2 text-[13px]">
                      {t}
                    </li>
                  ))}
                </ul>
              </Panel>
              <Panel>
                <PanelHeader
                  title="Business information needed"
                  description="Becomes the terms on the mapping canvas."
                />
                <ul className="divide-y divide-line">
                  {kp.businessInfo.map((t) => (
                    <li key={t} className="px-4 py-2 text-[13px]">
                      {t}
                    </li>
                  ))}
                </ul>
              </Panel>
            </div>
          </TabsContent>
          <TabsContent value="glossary">
            <Panel>
              <ul className="divide-y divide-line">
                {terms.map((t) => (
                  <li
                    key={t.id}
                    className="flex items-center justify-between gap-3 px-4 py-2.5 text-[13px]"
                  >
                    <span>{t.name}</span>
                    <Badge
                      tone={
                        t.status === "confirmed"
                          ? "brand"
                          : t.status === "suggested"
                            ? "info"
                            : "bad"
                      }
                    >
                      {t.status === "confirmed"
                        ? "Mapped"
                        : t.status === "suggested"
                          ? "Suggested"
                          : "Unmapped"}
                    </Badge>
                  </li>
                ))}
              </ul>
            </Panel>
          </TabsContent>
        </Tabs>
        <aside className="space-y-4">
          <Panel className="p-4">
            <h3 className="text-sm font-semibold">Version history</h3>
            <ol className="mt-3 space-y-3 border-l border-line pl-4">
              {kp.versions.map((v, i) => (
                <li key={v.version} className="relative">
                  <span
                    className={`absolute -left-[21px] top-1 size-2.5 rounded-full border-2 border-raised ${i === 0 ? "bg-brand-strong ring-1 ring-brand-strong" : "bg-line-strong"}`}
                  />
                  <p className="text-[13px] font-medium">
                    v{v.version}{" "}
                    {v.sample && (
                      <span className="ml-1 text-xs font-normal text-ink-2">
                        Sample
                      </span>
                    )}
                  </p>
                  <p className="text-xs text-ink-2">{v.note}</p>
                  <p className="tabular text-xs text-ink-2">
                    {v.by}, {formatDate(v.at)}
                  </p>
                </li>
              ))}
            </ol>
          </Panel>
          <Panel className="p-4">
            <h3 className="text-sm font-semibold">Used by</h3>
            <ul className="mt-2 space-y-1.5 text-[13px]">
              {usedBy.length === 0 && (
                <li className="text-ink-2">No Context uses this yet.</li>
              )}
              {usedBy.map((d) => {
                const pin = d.pins.find((p) => p.kpId === kp.id)!;
                return (
                  <li
                    key={d.id}
                    className="flex items-center justify-between gap-2"
                  >
                    <Link
                      href={`/contexts/${d.id}`}
                      className="truncate text-ink hover:underline"
                    >
                      {d.name}
                    </Link>
                    <span
                      className={`shrink-0 text-xs ${pin.version !== kp.version ? "text-ink-2" : "text-ink-2"}`}
                    >
                      v{pin.version}
                    </span>
                  </li>
                );
              })}
            </ul>
          </Panel>
        </aside>
      </div>
    </div>
  );
}
