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
import { Select } from "@/components/ui/input";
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
  const update = (key: string, value: string) => {
    const next = new URLSearchParams(params.toString());
    next.set(key, value);
    router.replace(`?${next}`);
  };
  const setQ = (value: string) => update("q", value);
  const setDomain = (value: string) => update("domain", value);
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
  const suggested = contexts.filter(groups.suggested);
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
              href="/contexts?state=suggested"
              className="text-[13px] text-ink-2 hover:text-ink"
            >
              See all {suggested.length}
            </Link>
          </div>
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
            {suggested.map((d) => (
              <SuggestedContextCard key={d.id} context={d} />
            ))}
          </div>
        </section>
      )}

      <section className="mt-8" aria-label="Context list">
        <div className="mb-3 flex flex-wrap items-center gap-2">
          <div className="relative min-w-[240px] flex-1">
            <Search
              className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-ink-2"
              aria-hidden
            />
            <label htmlFor="dsearch" className="sr-only">
              Search Contexts
            </label>
            <input
              id="dsearch"
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Search by name or question"
              className="h-8 w-full rounded-md border border-line bg-raised pl-8 pr-3 text-[13px] placeholder:text-ink-2 hover:border-line-strong focus-visible:border-ink focus-visible:outline-none"
            />
          </div>
          <Select
            aria-label="Domain"
            value={domain}
            onChange={(e) => setDomain(e.target.value)}
          >
            <option value="all">All domains</option>
            <option>HR</option>
            <option>Finance</option>
            <option>IT</option>
          </Select>
          <Select
            aria-label="State"
            value={state}
            onChange={(e) => update("state", e.target.value)}
          >
            <option value="live">Live</option>
            <option value="in_review">Awaiting review</option>
            <option value="attention">Needs attention</option>
            <option value="drafts">Drafts</option>
            <option value="suggested">Suggested</option>
            <option value="all">All</option>
          </Select>
        </div>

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
