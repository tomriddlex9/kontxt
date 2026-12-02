import { Suspense } from "react";
import { AdminView } from "@/components/screens/admin-view";
export default async function Page({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | undefined>>;
}) {
  const params = await searchParams;
  return (
    <Suspense>
      <AdminView tab={params.tab ?? "health"} />
    </Suspense>
  );
}
