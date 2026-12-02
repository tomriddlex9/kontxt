"use client";
import type { Context } from "@/lib/types";
import { useWorkspace } from "@/lib/hooks/use-workspace";
import { MappingCanvas } from "@/components/mapping/canvas";
import type { Mapping } from "@/lib/contracts/models";

export function DataStep({
  d,
  mappings,
  onChange,
  accessRequested,
  onRequestAccess,
}: {
  d: Context;
  mappings: Record<string, Mapping>;
  onChange: (m: Record<string, Mapping>) => void;
  accessRequested: string[];
  onRequestAccess: (id: string) => void;
}) {
  const { dataProducts, glossary } = useWorkspace();
  const products = dataProducts.filter((p) => d.dataProducts.includes(p.id));
  return (
    <section aria-label="Context data" className="space-y-3">
      <p className="text-[13px] text-ink-2">
        Terms come from the selected rules and the KP&apos;s “Business
        information needed” list. The Mapping agent has drawn every line it
        could; select a line to see why, drag from a term to any field to map it
        yourself.
      </p>
      <MappingCanvas
        terms={glossary.filter((g) =>
          g.sourceKps.some((id) => d.pins.some((p) => p.kpId === id)),
        )}
        products={products}
        mappings={mappings}
        onChange={onChange}
        accessRequested={accessRequested}
        onRequestAccess={onRequestAccess}
        sampleContext={{ id: d.id, version: d.version }}
      />
    </section>
  );
}
