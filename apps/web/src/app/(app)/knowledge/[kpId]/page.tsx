import { ApiError } from "@/lib/api/client";
import { notFound } from "next/navigation";
import { studioGet } from "@/lib/server/studio";
import type { Kp } from "@/lib/types";
import { KpDetail } from "@/components/screens/kp-detail";
export default async function KnowledgeDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ kpId: string }>;
  searchParams: Promise<{ v?: string }>;
}) {
  const { kpId } = await params;
  const { v } = await searchParams;
  const data = await studioGet<Kp>(
    `/knowledge/${encodeURIComponent(kpId)}${v ? `?v=${encodeURIComponent(v)}` : ""}`,
  ).catch((e: unknown) => {
    if (e instanceof ApiError && e.status === 404) return null;
    throw e;
  });
  if (!data) notFound();
  return <KpDetail kp={data} />;
}
