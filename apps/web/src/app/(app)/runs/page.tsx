import type { Metadata } from "next";
import { Suspense } from "react";
import { RunsRoute } from "@/components/shared/with-param";

export const metadata: Metadata = { title: "Run history" };

export default function Page() {
  return (
    <Suspense>
      <RunsRoute />
    </Suspense>
  );
}
