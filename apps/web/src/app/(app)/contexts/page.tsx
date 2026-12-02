import { Suspense } from "react";
import { ContextCatalog } from "@/components/context/catalog";
export default async function Page({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | undefined>>;
}) {
  const params = await searchParams;
  return (
    <Suspense>
      <ContextCatalog state={params.state ?? "live"} />
    </Suspense>
  );
}
