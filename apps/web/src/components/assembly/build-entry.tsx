"use client";
import { useSearchParams } from "next/navigation";
import type { Context } from "@/lib/types";
import { BuildView } from "./build-view";
import { STEPS } from "./model";
export function BuildEntry({ context }: { context: Context }) {
  const params = useSearchParams();
  const step = STEPS.find((s) => s.id === params.get("step"))?.id ?? "describe";
  return <BuildView context={context} step={step} />;
}
