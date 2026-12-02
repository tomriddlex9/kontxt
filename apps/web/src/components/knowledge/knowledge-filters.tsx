"use client";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Input, Select } from "@/components/ui/input";
export function KnowledgeFilters({
  q,
  domain,
  view = "live",
}: {
  q: string;
  domain: string;
  view?: string;
}) {
  const router = useRouter();
  return (
    <div className="mt-6 flex flex-wrap items-end gap-3">
      <form
        action="/knowledge"
        method="get"
        className="flex min-w-0 flex-1 flex-wrap items-end gap-3"
        onSubmit={(event) => {
          event.preventDefault();
          const data = new FormData(event.currentTarget);
          const params = new URLSearchParams();
          const question = String(data.get("q") ?? "").trim();
          const selected = String(data.get("domain") ?? "all");
          if (question) params.set("q", question);
          if (selected !== "all") params.set("domain", selected);
          if (view !== "live") params.set("view", view);
          router.replace(`/knowledge${params.size ? `?${params}` : ""}`);
        }}
      >
        <input type="hidden" name="view" value={view} />
        <label className="min-w-48 flex-1 text-xs">
          Search knowledge
          <Input
            className="mt-1"
            name="q"
            defaultValue={q}
            placeholder="Name, owner or policy scope"
          />
        </label>
        <label className="text-xs">
          Domain
          <Select name="domain" className="mt-1 block" defaultValue={domain}>
            <option value="all">All domains</option>
            <option>HR</option>
            <option>IT</option>
            <option>Finance</option>
          </Select>
        </label>
        <Button type="submit">Apply filters</Button>
      </form>
      <ClearKnowledgeFilters />
    </div>
  );
}
/** A plain GET clears search parameters even before client hydration. */
export function ClearKnowledgeFilters() {
  return (
    <form action="/knowledge" method="get">
      <Button type="submit">Clear filters</Button>
    </form>
  );
}
