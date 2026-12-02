import { Suspense } from "react";
import { SettingsView } from "@/components/screens/settings-view";
export default async function Page({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | undefined>>;
}) {
  const params = await searchParams;
  return (
    <Suspense>
      <SettingsView tab={params.tab ?? "defaults"} />
    </Suspense>
  );
}
