"use client";
import { MappingSample } from "./mapping-sample";
import { useRouter, useSearchParams } from "next/navigation";
import { useCallback, useMemo, useState, useEffect } from "react";
import {
  ReactFlow,
  Background,
  Controls,
  Handle,
  Position,
  type Connection,
  type Edge,
  type Node,
  type NodeProps,
} from "@xyflow/react";
import "@xyflow/react/dist/style.css";
import {
  Calculator,
  Database,
  KeyRound,
  MessageCircleQuestion,
  Sparkles,
  TriangleAlert,
} from "lucide-react";
import { useWorkspace } from "@/lib/hooks/use-workspace";
import type { DataProduct, GlossaryTerm, MappingStatus } from "@/lib/types";
import type { Mapping } from "@/components/assembly/model";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { useUi } from "@/lib/store";
import { cn } from "@/lib/utils";

/*
  The mapping canvas: glossary terms on the left, data products and their
  fields on the right, lines are mappings. The Mapping agent draws every line
  before the owner arrives; dashed = suggested, solid = confirmed.
*/

type TermData = { term: GlossaryTerm; status: MappingStatus };
type FieldData = {
  label: string;
  businessLabel?: string;
  type: string;
  pii?: boolean;
  kind: "field" | "derived" | "question";
  sub?: string;
};
type GroupData = {
  name: string;
  system: string;
  access: DataProduct["access"];
  requested: boolean;
  more?: boolean;
};

function TermNode({ data }: NodeProps<Node<TermData>>) {
  const { term, status } = data;
  return (
    <div
      className={cn(
        "w-[280px] rounded-lg border bg-raised px-3 py-2",
        status === "unmapped"
          ? "border-bad/60"
          : status === "suggested"
            ? "border-line-strong"
            : "border-line",
      )}
    >
      <div className="flex items-center justify-between gap-2">
        <span className="truncate text-[13px] font-medium text-ink">
          {term.name}
        </span>
        <span
          className={cn(
            "shrink-0 text-[11px]",
            status === "unmapped"
              ? "text-bad"
              : status === "suggested"
                ? "text-info"
                : "text-brand-ink",
          )}
        >
          {status === "unmapped"
            ? "Unmapped"
            : status === "suggested"
              ? "Suggested"
              : "Confirmed"}
        </span>
      </div>
      <Handle type="source" position={Position.Right} />
    </div>
  );
}

function FieldNode({ data }: NodeProps<Node<FieldData>>) {
  const engineer = useUi((s) => s.engineerView);
  const Icon =
    data.kind === "derived"
      ? Calculator
      : data.kind === "question"
        ? MessageCircleQuestion
        : null;
  return (
    <div
      className={cn(
        "w-[230px] rounded-md border px-3 py-1.5",
        data.kind === "field"
          ? "border-line bg-raised"
          : "border-line-strong bg-sunken",
      )}
    >
      <Handle type="target" position={Position.Left} />
      <div className="flex items-center justify-between gap-2">
        <span className="flex min-w-0 items-center gap-1.5 text-[13px] text-ink">
          {Icon && <Icon className="size-3.5 shrink-0 text-ink-2" />}
          <span
            className={cn(
              "truncate",
              data.kind === "field" && engineer && "font-mono text-[12px]",
            )}
          >
            {data.label}
          </span>
        </span>
        <span className="flex items-center gap-1 text-[11px] text-ink-2">
          {data.pii && (
            <KeyRound className="size-3" aria-label="Personal data" />
          )}
          {data.type}
        </span>
      </div>
      {data.sub &&
        (engineer || data.kind !== "derived") &&
        (engineer || data.kind !== "derived") && (
          <p className="text-[11px] text-ink-2">{data.sub}</p>
        )}
    </div>
  );
}

function GroupNode({ data }: NodeProps<Node<GroupData>>) {
  if (data.more)
    return (
      <p className="w-[230px] pl-1 text-[11px] text-ink-2">
        {data.name} hidden
      </p>
    );
  return (
    <div className="flex w-[230px] items-center justify-between gap-2 pb-1">
      <span className="flex items-center gap-1.5 text-[13px] font-semibold text-ink">
        <Database className="size-3.5 text-ink-2" />
        {data.name}
      </span>
      <span
        className={cn(
          "rounded-full px-1.5 text-[10.5px] font-medium",
          data.access === "granted"
            ? "bg-brand-wash text-brand-ink"
            : data.access === "test"
              ? "bg-info-wash text-info"
              : "bg-warn-wash text-ink-2",
        )}
      >
        {data.access === "granted"
          ? "Granted"
          : data.access === "test"
            ? "Test only"
            : data.requested
              ? "Requested"
              : "No access"}
      </span>
    </div>
  );
}

const nodeTypes = { term: TermNode, field: FieldNode, product: GroupNode };

const targetNodeId = (t: GlossaryTerm["target"]) =>
  t.kind === "field"
    ? `f:${t.fieldId}`
    : t.kind === "derived"
      ? `derived:${t.from}:${encodeURIComponent(t.expr)}`
      : t.kind === "question"
        ? "question"
        : null;

export function MappingCanvas({
  terms,
  products,
  mappings,
  onChange,
  accessRequested,
  onRequestAccess,
  height = 620,
  sampleContext,
}: {
  terms: GlossaryTerm[];
  products: DataProduct[];
  mappings: Record<string, Mapping>;
  onChange: (m: Record<string, Mapping>) => void;
  accessRequested: string[];
  onRequestAccess: (dpId: string) => void;
  height?: number;
  sampleContext?: { id: string; version: string };
}) {
  const { allFields, glossary } = useWorkspace();
  const router = useRouter();
  const params = useSearchParams();
  const [selected, setSelectedState] = useState<string | null>(
    params.get("term") ??
      terms.find((t) => mappings[t.id]?.status === "suggested")?.id ??
      null,
  );
  const setSelected = useCallback(
    (id: string | null) => {
      setSelectedState(id);
      const next = new URLSearchParams(params.toString());
      if (id) next.set("term", id);
      else next.delete("term");
      router.replace(`?${next}`);
    },
    [params, router],
  );
  const selectedFromUrl = params.get("term");
  useEffect(() => {
    if (selectedFromUrl) setSelectedState(selectedFromUrl);
  }, [selectedFromUrl]);
  const [filter, setFilter] = useState<"all" | MappingStatus>("all");
  const [allFieldsShown, setAllFieldsShown] = useState(false);

  const counts = useMemo(() => {
    const c = { unmapped: 0, suggested: 0, confirmed: 0, rejected: 0 };
    terms.forEach((t) => c[mappings[t.id]?.status ?? "unmapped"]++);
    return c;
  }, [terms, mappings]);

  const visibleTerms = terms.filter(
    (t) => filter === "all" || mappings[t.id]?.status === filter,
  );

  const nodes = useMemo(() => {
    const n: Node[] = visibleTerms.map((t, i) => ({
      id: `t:${t.id}`,
      type: "term",
      position: { x: 0, y: i * 54 },
      data: { term: t, status: mappings[t.id]?.status ?? "unmapped" },
      draggable: false,
    }));
    let y = 0;
    const targets = new Set(
      terms
        .map((t) => mappings[t.id]?.target)
        .filter(
          (x): x is Extract<GlossaryTerm["target"], { kind: "field" }> =>
            x?.kind === "field",
        )
        .map((x) => x.fieldId),
    );
    const derived = terms.flatMap((term) => {
      const target = mappings[term.id]?.target;
      return target?.kind === "derived" ? [{ term, target }] : [];
    });
    const derivedFrom = new Set(derived.map((item) => item.target.from));
    const seen = new Set<string>();
    for (const { term, target } of derived) {
      const id = targetNodeId(target)!;
      if (seen.has(id)) continue;
      seen.add(id);
      n.push({
        id,
        type: "field",
        position: { x: 440, y },
        draggable: false,
        data: {
          label: `Calculated: ${term.name}`,
          type: term.type,
          kind: "derived",
          sub: target.expr,
        },
      });
      y += 64;
    }
    n.push({
      id: "question",
      type: "field",
      position: { x: 440, y },
      draggable: false,
      data: {
        label: "From the question",
        type: "asked",
        kind: "question",
        sub: "Asked of the user if missing",
      },
    });
    y += 72;
    products.forEach((dp) => {
      n.push({
        id: `g:${dp.id}`,
        type: "product",
        position: { x: 440, y },
        draggable: false,
        selectable: false,
        data: {
          name: dp.name,
          system: dp.system,
          access: dp.access,
          requested: accessRequested.includes(dp.id),
        },
      });
      y += 30;
      let hidden = 0;
      dp.tables.forEach((tb) =>
        tb.fields.forEach((f) => {
          const used =
            targets.has(f.id) ||
            derivedFrom.has(f.id) ||
            /(^|_)id$|assigned_to/.test(f.name);
          if (!allFieldsShown && !used) {
            hidden++;
            return;
          }
          n.push({
            id: `f:${f.id}`,
            type: "field",
            position: { x: 440, y },
            draggable: false,
            data: {
              label: `${tb.name}.${f.name}`,
              businessLabel: f.description,
              type: f.type,
              pii: f.pii,
              kind: "field",
            },
          });
          y += 40;
        }),
      );
      if (hidden) {
        n.push({
          id: `more:${dp.id}`,
          type: "product",
          position: { x: 440, y: y - 4 },
          draggable: false,
          selectable: false,
          data: {
            name: `${hidden} more ${hidden === 1 ? "field" : "fields"}`,
            system: "",
            access: dp.access,
            requested: false,
            more: true,
          },
        });
        y += 26;
      }
      y += 18;
    });
    return n;
  }, [
    visibleTerms,
    terms,
    products,
    mappings,
    accessRequested,
    allFieldsShown,
  ]);

  const edges = useMemo<Edge[]>(
    () =>
      visibleTerms.flatMap((t) => {
        const m = mappings[t.id];
        const target = m && targetNodeId(m.target);
        if (!m || !target || m.status === "unmapped") return [];
        const isSel = selected === t.id;
        return [
          {
            id: `e:${t.id}`,
            source: `t:${t.id}`,
            target,
            style: {
              stroke: isSel
                ? "var(--color-brand-strong)"
                : m.status === "confirmed"
                  ? "var(--color-ink-3)"
                  : "var(--color-line-strong)",
              strokeWidth: isSel ? 2.25 : 1.5,
              strokeDasharray: m.status === "suggested" ? "6 5" : undefined,
            },
            interactionWidth: 18,
          },
        ];
      }),
    [visibleTerms, mappings, selected],
  );

  const onConnect = useCallback(
    (c: Connection) => {
      if (!c.source?.startsWith("t:") || !c.target) return;
      const termId = c.source.slice(2);
      const target: GlossaryTerm["target"] =
        c.target === "question"
          ? { kind: "question" }
          : c.target.startsWith("f:")
            ? { kind: "field", fieldId: c.target.slice(2) }
            : c.target.startsWith("derived:")
              ? (terms
                  .map((term) => mappings[term.id]?.target)
                  .find(
                    (target) =>
                      target?.kind === "derived" &&
                      targetNodeId(target) === c.target,
                  ) ?? { kind: "none" })
              : { kind: "none" };
      if (target.kind === "none") return;
      onChange({
        ...mappings,
        [termId]: { termId, target, status: "confirmed", manual: true },
      });
      setSelected(termId);
    },
    [mappings, onChange, setSelected, terms],
  );

  const sel = selected ? terms.find((t) => t.id === selected) : undefined;
  const selMap = sel ? mappings[sel.id] : undefined;
  const selField =
    selMap?.target.kind === "field"
      ? allFields().find(
          (f) => f.id === (selMap.target as { fieldId: string }).fieldId,
        )
      : undefined;
  const reused = (t: GlossaryTerm) => t.reuse > 0;

  const acceptAll = () => {
    const next = { ...mappings };
    terms.forEach((t) => {
      if (next[t.id]?.status === "suggested" && reused(t))
        next[t.id] = { ...next[t.id], status: "confirmed" };
    });
    onChange(next);
  };
  const reusedLeft = terms.filter(
    (t) => mappings[t.id]?.status === "suggested" && reused(t),
  ).length;

  return (
    <section
      aria-label="Mapping editor"
      onKeyDown={(event) => {
        const target = event.target as HTMLElement;
        if (
          ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName) ||
          target.isContentEditable ||
          !sel ||
          !selMap
        )
          return;
        if (event.key.toLowerCase() === "a" && selMap.status === "suggested") {
          event.preventDefault();
          onChange({
            ...mappings,
            [sel.id]: { ...selMap, status: "confirmed" },
          });
        }
        if (event.key.toLowerCase() === "r") {
          event.preventDefault();
          onChange({
            ...mappings,
            [sel.id]: {
              ...selMap,
              status: "unmapped",
              target: { kind: "none" },
            },
          });
        }
      }}
      className="overflow-hidden rounded-lg border border-line bg-raised"
    >
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line px-3 py-2">
        <div
          className="flex items-center gap-1"
          role="group"
          aria-label="Filter terms"
        >
          {(
            [
              ["all", `All ${terms.length}`],
              ["unmapped", `Unmapped ${counts.unmapped}`],
              ["suggested", `Suggested ${counts.suggested}`],
              ["confirmed", `Confirmed ${counts.confirmed}`],
            ] as const
          ).map(([k, l]) => (
            <button
              key={k}
              onClick={() => setFilter(k)}
              aria-pressed={filter === k}
              className={cn(
                "h-7 rounded-md px-2.5 text-[13px]",
                filter === k
                  ? "bg-ink text-white"
                  : "text-ink-2 hover:bg-sunken",
              )}
            >
              {l}
            </button>
          ))}
        </div>
        <div className="flex items-center gap-2">
          <button
            onClick={() => setAllFieldsShown(!allFieldsShown)}
            className="h-7 rounded-md px-2.5 text-[13px] text-ink-2 hover:bg-sunken"
          >
            {allFieldsShown ? "Show mapped fields only" : "Show all fields"}
          </button>
          <Button
            size="sm"
            variant="secondary"
            onClick={acceptAll}
            disabled={!reusedLeft}
          >
            <Sparkles />
            Accept {reusedLeft || "all"} reused{" "}
            {reusedLeft === 1 ? "match" : "matches"}
          </Button>
        </div>
      </div>

      <details className="border-b border-line p-3">
        <summary className="cursor-pointer text-sm font-medium">
          Edit mappings as a table
        </summary>
        <p className="mt-2 text-xs text-ink-2">
          Select a term, then press A to accept or R to reject. Every mapping is
          editable by keyboard below.
        </p>
        <div className="mt-3 overflow-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr>
                <th className="p-2">Term</th>
                <th className="p-2">Data source</th>
                <th className="p-2">Status and actions</th>
              </tr>
            </thead>
            <tbody>
              {terms.map((term) => {
                const mapping = mappings[term.id];
                if (!mapping) return null;
                return (
                  <tr key={term.id} className="border-t border-line">
                    <td className="p-2">
                      <button
                        onClick={() => setSelected(term.id)}
                        className="text-left underline"
                        aria-label={`Select mapping for ${term.name}`}
                        data-readiness-target={`mapping:${term.id}`}
                      >
                        {term.name}
                      </button>
                    </td>
                    <td className="p-2">
                      <select
                        aria-label={`Mapping for ${term.name}`}
                        className="max-w-60 rounded border border-line bg-raised p-2"
                        value={
                          mapping.target.kind === "field"
                            ? mapping.target.fieldId
                            : mapping.target.kind
                        }
                        onChange={(e) => {
                          const value = e.target.value;
                          onChange({
                            ...mappings,
                            [term.id]: {
                              termId: term.id,
                              status:
                                value === "none" ? "unmapped" : "confirmed",
                              manual: true,
                              target:
                                value === "none"
                                  ? { kind: "none" }
                                  : value === "question"
                                    ? { kind: "question" }
                                    : { kind: "field", fieldId: value },
                            },
                          });
                        }}
                      >
                        <option value="none">Unmapped</option>
                        <option value="question">Ask the user</option>
                        {mapping.target.kind === "derived" && (
                          <option value="derived">Calculated value</option>
                        )}
                        {allFields().map((f) => (
                          <option key={f.id} value={f.id}>
                            {f.dp.name} · {f.name} ({f.type})
                          </option>
                        ))}
                      </select>
                    </td>
                    <td className="p-2">
                      {mapping.status}
                      {mapping.status === "suggested" && (
                        <Button
                          size="sm"
                          className="ml-2"
                          onClick={() =>
                            onChange({
                              ...mappings,
                              [term.id]: { ...mapping, status: "confirmed" },
                            })
                          }
                        >
                          Accept
                        </Button>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </details>
      <div style={{ height }} className="bg-surface">
        <ReactFlow
          nodes={nodes}
          edges={edges}
          nodeTypes={nodeTypes}
          onConnect={onConnect}
          onEdgeClick={(_, e) => setSelected(e.id.slice(2))}
          onNodeClick={(_, n) =>
            n.id.startsWith("t:") && setSelected(n.id.slice(2))
          }
          fitView
          fitViewOptions={{ padding: 0.06, maxZoom: 1.05 }}
          minZoom={0.5}
          proOptions={{ hideAttribution: true }}
        >
          <Background gap={20} size={1} color="var(--color-line)" />
          <Controls showInteractive={false} position="bottom-left" />
        </ReactFlow>
      </div>

      {sel && selMap && (
        <div className="border-t border-line px-4 py-3">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="min-w-0">
              <p className="text-[13px] font-semibold text-ink">
                {sel.name}
                <span className="font-normal text-ink-2"> maps to </span>
                {selMap.target.kind === "field"
                  ? selField?.name
                  : selMap.target.kind === "derived"
                    ? "a calculated value"
                    : selMap.target.kind === "question"
                      ? "the question"
                      : "nothing yet"}
                {selField && (
                  <span className="font-normal text-ink-2">
                    {" "}
                    in {selField.dp.name}
                  </span>
                )}
              </p>
              <p className="mt-0.5 text-[13px] text-ink-2">
                {selMap.manual
                  ? "Mapped by hand; validation runs when this change is saved."
                  : `Why: ${glossary.find((g) => g.id === sel.id)?.reason}`}
              </p>
              {selField && (
                <p className="mt-1 text-xs text-ink-2">
                  Masked catalog samples:{" "}
                  {selField.samples.filter(Boolean).join(", ")}
                </p>
              )}
              {selMap.target.kind === "derived" && (
                <p className="mt-1 text-xs text-ink-2">
                  Calculation: {selMap.target.expr}
                </p>
              )}
            </div>
            <div className="flex items-center gap-2">
              {selMap.status === "unmapped" ? (
                <>
                  <span className="flex items-center gap-1 text-xs text-bad">
                    <TriangleAlert className="size-3.5" />
                    Drag from the term to a field, or
                  </span>
                  <Button
                    size="sm"
                    onClick={() =>
                      onChange({
                        ...mappings,
                        [sel.id]: {
                          ...selMap,
                          target: { kind: "question" },
                          status: "confirmed",
                          manual: true,
                        },
                      })
                    }
                  >
                    Ask in the question
                  </Button>
                </>
              ) : selMap.status === "suggested" ? (
                <>
                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={() =>
                      onChange({
                        ...mappings,
                        [sel.id]: {
                          ...selMap,
                          status: "unmapped",
                          target: { kind: "none" },
                        },
                      })
                    }
                  >
                    Reject
                  </Button>
                  <Button
                    size="sm"
                    variant="primary"
                    onClick={() =>
                      onChange({
                        ...mappings,
                        [sel.id]: { ...selMap, status: "confirmed" },
                      })
                    }
                  >
                    Accept
                  </Button>
                </>
              ) : (
                <>
                  <Badge tone="brand">Confirmed</Badge>
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() =>
                      onChange({
                        ...mappings,
                        [sel.id]: {
                          ...selMap,
                          status: "unmapped",
                          target: { kind: "none" },
                        },
                      })
                    }
                  >
                    Remove
                  </Button>
                </>
              )}
            </div>
          </div>
          <MappingSample
            key={`${sel.id}:${JSON.stringify(selMap.target)}`}
            term={sel}
            target={selMap.target}
            context={sampleContext}
          />
          {products.some(
            (p) => p.access === "none" && !accessRequested.includes(p.id),
          ) && (
            <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-line pt-3 text-[13px] text-ink-2">
              {products
                .filter(
                  (p) => p.access === "none" && !accessRequested.includes(p.id),
                )
                .map((p) => (
                  <span key={p.id} className="flex items-center gap-2">
                    {p.name} has no access for this Context yet.
                    <Button
                      size="sm"
                      variant="secondary"
                      onClick={() => onRequestAccess(p.id)}
                    >
                      Request access
                    </Button>
                  </span>
                ))}
            </div>
          )}
        </div>
      )}
    </section>
  );
}
