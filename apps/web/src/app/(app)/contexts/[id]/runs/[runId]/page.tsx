import { ApiError } from "@/lib/api/client";
import { notFound } from "next/navigation";
import { studioGet } from "@/lib/server/studio";
import type { ContextPackage } from "@/lib/contracts/models";
import { AnswerCard } from "@/components/ask/answer-card";
export default async function RunPage({
  params,
}: {
  params: Promise<{ id: string; runId: string }>;
}) {
  const { id, runId } = await params;
  const pkg = await studioGet<ContextPackage>(
    `/runs/${encodeURIComponent(runId)}`,
  ).catch((e: unknown) => {
    if (e instanceof ApiError && e.status === 404) return null;
    throw e;
  });
  if (!pkg || pkg.context.id !== id) notFound();
  return (
    <div className="space-y-5">
      <h1 className="text-2xl font-semibold">Saved run</h1>
      <p className="text-sm text-ink-2">
        The exact package recorded for this run, with its original facts and
        pinned rules.
      </p>
      <AnswerCard pkg={pkg} expanded />
    </div>
  );
}
