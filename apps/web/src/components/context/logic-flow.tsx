"use client";
import {
  ReactFlow,
  Background,
  Controls,
  Handle,
  Position,
  MarkerType,
  type Node,
  type Edge,
  type NodeProps,
} from "@xyflow/react";
import "@xyflow/react/dist/style.css";
import { Database } from "lucide-react";
import { useWorkspace } from "@/lib/hooks/use-workspace";
import type { Context } from "@/lib/types";
import { cn } from "@/lib/utils";

type RuleData = {
  kind: "start" | "rule" | "outcome" | "data";
  title: string;
  body?: string;
  tag?: string;
};

function FlowNode({ data }: NodeProps<Node<RuleData>>) {
  const d = data;
  return (
    <div
      className={cn(
        "w-[240px] rounded-lg border bg-raised px-3 py-2.5 text-left",
        d.kind === "start" && "border-ink bg-ink text-white",
        d.kind === "outcome" && "border-brand-strong bg-brand-wash",
        d.kind === "rule" && "border-line-strong",
        d.kind === "data" &&
          "w-[200px] border-dashed border-line-strong bg-surface",
      )}
    >
      <Handle
        type="target"
        position={d.kind === "data" ? Position.Left : Position.Top}
        className="!opacity-0"
      />
      <div className="flex items-center gap-1.5">
        {d.kind === "data" && <Database className="size-3.5 text-ink-2" />}
        {d.tag && (
          <span
            className={cn(
              "text-[11px]",
              d.kind === "start" ? "text-white/60" : "text-ink-2",
            )}
          >
            {d.tag}
          </span>
        )}
      </div>
      <p
        className={cn(
          "text-[13px] font-medium leading-snug",
          d.kind === "start" ? "text-white" : "text-ink",
        )}
      >
        {d.title}
      </p>
      {d.body && (
        <p className="mt-0.5 text-xs leading-snug text-ink-2">{d.body}</p>
      )}
      <Handle
        type="source"
        position={d.kind === "data" ? Position.Left : Position.Bottom}
        className="!opacity-0"
      />
    </div>
  );
}

const nodeTypes = { flow: FlowNode };

export function LogicFlow({ context }: { context: Context }) {
  const { findDataProduct, findKp } = useWorkspace();
  const rules = context.pins.flatMap((p) => {
    const kp = findKp(p.kpId);
    return (kp?.rules ?? [])
      .filter((r) => p.ruleIds.includes(r.id))
      .map((r) => ({ r, kp: kp! }));
  });
  const nodes: Node<RuleData>[] = [
    {
      id: "start",
      type: "flow",
      position: { x: 0, y: 0 },
      data: { kind: "start", tag: "Input", title: context.question },
    },
    ...rules.map(({ r, kp }, i) => ({
      id: `${kp.id}-${r.id}`,
      type: "flow",
      position: { x: 0, y: 120 + i * 150 },
      data: {
        kind: "rule" as const,
        tag: `${kp.name.split(",")[0]} · Rule ${r.n}`,
        title: `If ${r.when}`,
        body: r.then.length > 90 ? r.then.slice(0, 88) + "…" : r.then,
      },
    })),
    {
      id: "out",
      type: "flow",
      position: { x: 0, y: 120 + rules.length * 150 },
      data: {
        kind: "outcome",
        tag: "Outcome",
        title: context.outcomes.join(" / "),
      },
    },
    ...context.dataProducts.map((id, i) => {
      const dp = findDataProduct(id);
      return {
        id: `dp-${id}`,
        type: "flow",
        position: { x: 340, y: 120 + i * 150 },
        data: {
          kind: "data" as const,
          title: dp?.name ?? id,
          body: dp?.system,
        },
      };
    }),
  ];
  const seq = ["start", ...rules.map(({ r, kp }) => `${kp.id}-${r.id}`), "out"];
  const edges: Edge[] = [
    ...seq.slice(1).map((t, i) => ({
      id: `e${i}`,
      source: seq[i],
      target: t,
      markerEnd: { type: MarkerType.ArrowClosed, width: 14, height: 14 },
    })),
  ];
  return (
    <section
      aria-label="Pinned policy rules"
      className="overflow-hidden rounded-lg border border-line bg-surface"
    >
      <p className="border-b border-line bg-raised p-3 text-xs text-ink-2">
        Pinned policy rules and referenced data products. Open a saved run to
        inspect the evaluated order and facts.
      </p>
      <div className="h-[640px]">
        <ReactFlow
          nodes={nodes}
          edges={edges}
          nodeTypes={nodeTypes}
          fitView
          fitViewOptions={{ padding: 0.12, minZoom: 0.9, maxZoom: 1 }}
          minZoom={0.4}
          nodesConnectable={false}
          proOptions={{ hideAttribution: true }}
        >
          <Background gap={20} size={1} color="var(--color-line)" />
          <Controls showInteractive={false} position="bottom-right" />
        </ReactFlow>
      </div>
    </section>
  );
}
