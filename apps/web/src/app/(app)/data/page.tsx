import { Suspense } from "react";
import { DataView } from "@/components/screens/data-view";
export default async function Page({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | undefined>>;
}) {
  const params = await searchParams;
  return (
    <Suspense>
      <DataView tab={params.tab ?? "products"} />
    </Suspense>
  );
}
