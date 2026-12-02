import { Suspense } from "react";
import { RunsView } from "@/components/screens/runs-view";
export default async function Page({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | undefined>>;
}) {
  const params = await searchParams;
  return (
    <Suspense>
      <RunsView initialOutcomeValue={params.outcome ?? "all"} />
    </Suspense>
  );
}
