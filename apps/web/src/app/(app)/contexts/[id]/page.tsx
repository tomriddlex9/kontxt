import { ApiError } from "@/lib/api/client";
import { notFound } from "next/navigation";
import { studioGet } from "@/lib/server/studio";
import type { Context } from "@/lib/types";
import { ContextDetail } from "@/components/context/detail";
export default async function ContextPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ v?: string }>;
}) {
  const { id } = await params;
  const { v } = await searchParams;
  const data = await studioGet<Context>(
    `/contexts/${encodeURIComponent(id)}${v ? `?v=${encodeURIComponent(v)}` : ""}`,
  ).catch((e: unknown) => {
    if (e instanceof ApiError && e.status === 404) return null;
    throw e;
  });
  if (!data) notFound();
  return <ContextDetail context={data} />;
}
