import type { Metadata } from "next";
import { Suspense } from "react";
import { SettingsRoute } from "@/components/shared/with-param";

export const metadata: Metadata = { title: "Configuration" };

export default function Page() {
  return (
    <Suspense>
      <SettingsRoute />
    </Suspense>
  );
}
