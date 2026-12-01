import { ApiError } from "@/lib/api/client";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { studioGet } from "@/lib/server/studio";
import type { Context } from "@/lib/types";
import { BuildEntry } from "@/components/assembly/build-entry";
export default async function AssemblePage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const data = await studioGet<Context>(
    `/contexts/${encodeURIComponent(id)}`,
  ).catch((e: unknown) => {
    if (e instanceof ApiError && e.status === 404) return null;
    throw e;
  });
  if (!data) notFound();
  return (
    <Suspense>
      <BuildEntry context={data} />
    </Suspense>
  );
}
