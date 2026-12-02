import type { Metadata } from "next";
import Link from "next/link";
import { BookOpen, CircleCheck, History, Unlink } from "lucide-react";
import { bootstrap } from "@/lib/server/studio";
import {
  KnowledgeFilters,
  ClearKnowledgeFilters,
} from "@/components/knowledge/knowledge-filters";
import { Empty } from "@/components/shared/empty";
import { PageHeader } from "@/components/shared/page-header";
import { StatCard } from "@/components/shared/stat-card";
import { Badge } from "@/components/ui/badge";
import { DomainTag } from "@/components/shared/domain-tag";
import { formatDate } from "@/lib/format";

export const metadata: Metadata = { title: "Knowledge" };

export default async function KnowledgePage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string; domain?: string; view?: string }>;
}) {
  const { kps, contexts } = await bootstrap();
  const params = await searchParams;
  const q = params.q ?? "";
  const domain = params.domain ?? "all";
  const views = ["live", "updated", "unused", "retired"];
  const view = views.includes(params.view ?? "") ? params.view! : "live";
  const usedBy = (id: string) =>
    contexts.filter((d) => d.pins.some((p) => p.kpId === id));
  const updated = (receivedAt: string) => {
    const age = Date.now() - Date.parse(receivedAt);
    return age >= 0 && age < 7 * 86400000;
  };
  const matchesView = (kp: (typeof kps)[number]) =>
    view === "unused"
      ? usedBy(kp.id).length === 0
      : view === "updated"
        ? updated(kp.receivedAt)
        : kp.state === (view === "retired" ? "retired" : "live");
  const viewHref = (value: string) => {
    const next = new URLSearchParams();
    next.set("view", value);
    if (q) next.set("q", q);
    if (domain !== "all") next.set("domain", domain);
    return `/knowledge?${next}`;
  };
  const filtered = kps.filter(
    (kp) =>
      matchesView(kp) &&
      (domain === "all" || kp.domain === domain) &&
      (!q ||
        `${kp.name} ${kp.owner} ${kp.scopeIn}`
          .toLowerCase()
          .includes(q.toLowerCase())),
  );
  const unused = kps.filter((k) => usedBy(k.id).length === 0);
  return (
    <>
      <PageHeader
        title="Knowledge"
        description="A read-only mirror of Live Knowledge Products received from the Helio KP app through the egress layer. Edits happen in Helio."
      />
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatCard
          label="Live"
          value={kps.filter((k) => k.state === "live").length}
          icon={<CircleCheck />}
          href={viewHref("live")}
          active={view === "live"}
        />
        <StatCard
          label="Updated this week"
          value={kps.filter((k) => updated(k.receivedAt)).length}
          icon={<History />}
          href={viewHref("updated")}
          active={view === "updated"}
        />
        <StatCard
          label="Not used by any Context"
          value={unused.length}
          icon={<Unlink />}
          href={viewHref("unused")}
          active={view === "unused"}
          items={unused.map((k) => ({
            label: k.name,
            href: `/knowledge/${k.id}`,
          }))}
        />
        <StatCard
          label="Retired"
          value={kps.filter((k) => k.state === "retired").length}
          icon={<BookOpen />}
          href={viewHref("retired")}
          active={view === "retired"}
        />
      </div>
      <KnowledgeFilters
        key={`${q}:${domain}:${view}`}
        q={q}
        domain={domain}
        view={view}
      />
      {filtered.length === 0 ? (
        <div className="mt-6">
          <Empty
            title="No Knowledge Products match"
            body="Clear filters to see the Knowledge Products in your authorized domains."
            action={<ClearKnowledgeFilters />}
          />
        </div>
      ) : (
        <div className="mt-8 overflow-hidden rounded-lg border border-line bg-raised">
          <table className="w-full text-[13px]">
            <thead>
              <tr className="border-b border-line bg-surface text-left text-xs text-ink-2">
                <th className="px-4 py-2.5 font-medium">Knowledge Product</th>
                <th className="px-4 py-2.5 font-medium">Version</th>
                <th className="hidden px-4 py-2.5 font-medium md:table-cell">
                  Owner
                </th>
                <th className="px-4 py-2.5 font-medium">Used by</th>
                <th className="hidden px-4 py-2.5 font-medium lg:table-cell">
                  Received
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {filtered.map((k) => (
                <tr key={k.id} className="hover:bg-surface">
                  <td className="px-4 py-3">
                    <Link
                      href={`/knowledge/${k.id}`}
                      className="font-medium text-ink hover:underline"
                    >
                      {k.name}
                    </Link>
                    <div className="mt-1 flex items-center gap-2">
                      <DomainTag>{k.domain}</DomainTag>
                      <span className="text-xs text-ink-2">
                        {k.rulesTraced[0]}/{k.rulesTraced[1]} rules traced to
                        source
                      </span>
                    </div>
                  </td>
                  <td className="px-4 py-3">
                    <Badge tone={k.state === "live" ? "brand" : "neutral"} dot>
                      v{k.version}
                      {k.state === "retired" && " · Retired"}
                    </Badge>
                  </td>
                  <td className="hidden px-4 py-3 text-ink-2 md:table-cell">
                    {k.owner}
                  </td>
                  <td className="px-4 py-3 text-ink-2">
                    {usedBy(k.id).length
                      ? `${usedBy(k.id).length} Contexts`
                      : "None"}
                  </td>
                  <td className="tabular hidden px-4 py-3 text-ink-2 lg:table-cell">
                    {formatDate(k.receivedAt.slice(0, 10))}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}
