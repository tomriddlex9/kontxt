"use client";
import Link from "next/link";
import { useMemo, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import {
  AlertTriangle,
  CircleCheck,
  FilePen,
  Hourglass,
  Plus,
  Search,
  Sparkles,
} from "lucide-react";
import { useWorkspace } from "@/lib/hooks/use-workspace";
import type { Context } from "@/lib/types";
import { StatCard } from "@/components/shared/stat-card";
import { PageHeader } from "@/components/shared/page-header";
import { Button } from "@/components/ui/button";
import { ContextCard } from "./context-card";
import { SuggestedContextCard } from "./suggested-context-card";
import { Input, Select } from "@/components/ui/input";
import { Empty } from "@/components/shared/empty";
import { CreateContext } from "./create-context";

const groups: Record<string, (d: Context) => boolean> = {
  live: (d) => d.state === "live" || d.state === "expiring",
  in_review: (d) => d.state === "in_review",
  attention: (d) => !!d.needsAttention || d.state === "expiring",
  drafts: (d) => d.state === "draft",
  suggested: (d) => d.state === "suggested",
  all: () => true,
};

export function ContextCatalog({ state }: { state: string }) {
  const { contexts, findKp } = useWorkspace();
  const params = useSearchParams();
  const router = useRouter();
  const q = params.get("q") ?? "";
  const domain = params.get("domain") ?? "all";
  const [creating, setCreating] = useState(false);
  const filter = groups[state] ?? groups.live;
  const list = useMemo(
    () =>
      contexts
        .filter(filter)
        .filter(
          (d) =>
            (domain === "all" || d.domain === domain) &&
            (q === "" ||
              (d.name + d.question).toLowerCase().includes(q.toLowerCase())),
        ),
    [contexts, filter, q, domain],
  );
  const suggested = contexts
    .filter(groups.suggested)
    .filter(
      (context) =>
        (domain === "all" || context.domain === domain) &&
        (!q ||
          `${context.name} ${context.question}`
            .toLowerCase()
            .includes(q.toLowerCase())),
    );
  const suggestedParams = new URLSearchParams(params.toString());
  suggestedParams.set("state", "suggested");
  const pick = (f: (d: Context) => boolean) =>
    contexts.filter(f).map((d) => ({
      label: d.name,
      sub: `${d.domain} · v${d.version}`,
      href: `/contexts/${d.id}`,
    }));

  return (
    <>
      <PageHeader
        title="Contexts"
        description="Governed Contexts that turn Knowledge Products and live data into answers people can act on."
        actions={
          <Button variant="primary" onClick={() => setCreating(true)}>
            <Plus /> Create Context
          </Button>
        }
      />

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatCard
          label="Live"
          value={contexts.filter(groups.live).length}
          icon={<CircleCheck />}
          href="/contexts?state=live"
          active={state === "live"}
          items={pick(groups.live)}
        />
        <StatCard
          label="Awaiting review"
          value={contexts.filter(groups.in_review).length}
          icon={<Hourglass />}
          href="/contexts?state=in_review"
          active={state === "in_review"}
          items={pick(groups.in_review)}
        />
        <StatCard
          label="Needs attention"
          value={contexts.filter(groups.attention).length}
          icon={<AlertTriangle />}
          tone="warn"
          href="/contexts?state=attention"
          active={state === "attention"}
          items={pick(groups.attention)}
        />
        <StatCard
          label="Drafts and revisions"
          value={contexts.filter(groups.drafts).length}
          icon={<FilePen />}
          href="/contexts?state=drafts"
          active={state === "drafts"}
          items={pick(groups.drafts)}
        />
      </div>

      {state !== "suggested" && suggested.length > 0 && (
        <section className="mt-8" aria-labelledby="suggested">
          <div className="mb-3 flex items-baseline justify-between">
            <h2
              id="suggested"
              className="flex items-center gap-2 text-[15px] font-semibold text-ink"
            >
              <Sparkles className="size-4 text-brand-ink" aria-hidden />
              Suggested by agents
            </h2>
            <Link
              href={`/contexts?${suggestedParams}`}
              className="text-[13px] text-ink-2 hover:text-ink"
            >
              See all {suggested.length}
            </Link>
          </div>
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
            {suggested.slice(0, 2).map((d) => (
              <SuggestedContextCard key={d.id} context={d} />
            ))}
          </div>
        </section>
      )}

      <section className="mt-8" aria-label="Context list">
        <div className="mb-3 flex items-center justify-between gap-3">
          <h2 className="text-[15px] font-semibold">
            {(
              {
                live: "Live Contexts",
                in_review: "Awaiting review",
                attention: "Needs attention",
                drafts: "Drafts and revisions",
                suggested: "Suggested Contexts",
                all: "All Contexts",
              } as Record<string, string>
            )[state] ?? "Contexts"}
          </h2>
          <p className="tabular text-xs text-ink-2" role="status">
            {list.length} {list.length === 1 ? "Context" : "Contexts"}
          </p>
        </div>
        <form
          action="/contexts"
          method="get"
          className="mb-4 flex flex-wrap items-end gap-2"
        >
          <div className="min-w-0 basis-full sm:min-w-[220px] sm:flex-1 sm:basis-auto">
            <label htmlFor="dsearch" className="mb-1 block text-xs text-ink-2">
              Search Contexts
            </label>
            <div className="relative">
              <Search
                className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-ink-2"
                aria-hidden
              />
              <Input
                id="dsearch"
                name="q"
                defaultValue={q}
                key={q}
                placeholder="Search by name or question"
                className="pl-8"
              />
            </div>
          </div>
          <label className="flex-1 text-xs text-ink-2 sm:flex-none">
            Domain
            <Select
              aria-label="Domain"
              name="domain"
              defaultValue={domain}
              key={domain}
              className="mt-1 w-full"
            >
              <option value="all">All domains</option>
              <option>HR</option>
              <option>Finance</option>
              <option>IT</option>
            </Select>
          </label>
          <label className="flex-1 text-xs text-ink-2 sm:flex-none">
            State
            <Select
              aria-label="State"
              name="state"
              defaultValue={state}
              key={state}
              className="mt-1 w-full"
            >
              <option value="live">Live</option>
              <option value="in_review">Awaiting review</option>
              <option value="attention">Needs attention</option>
              <option value="drafts">Drafts</option>
              <option value="suggested">Suggested</option>
              <option value="all">All</option>
            </Select>
          </label>
          <Button type="submit">Apply filters</Button>
          {(q || domain !== "all") && (
            <Button asChild variant="ghost">
              <Link href={`/contexts?state=${state}`}>Clear filters</Link>
            </Button>
          )}
        </form>

        {list.length === 0 ? (
          <Empty
            title="No Contexts match"
            body="Clear the search or pick another state. New KPs from the egress create suggestions automatically."
            action={
              <Button onClick={() => router.replace("/contexts?state=all")}>
                Clear filters
              </Button>
            }
          />
        ) : (
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
            {list.map((d) => (
              <ContextCard
                key={d.id}
                context={d}
                sourceNames={d.pins.map(
                  (pin) => findKp(pin.kpId)?.name ?? "Unavailable source",
                )}
              />
            ))}
          </div>
        )}
      </section>

      <CreateContext open={creating} onOpenChange={setCreating} />
    </>
  );
}
