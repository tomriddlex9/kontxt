import type { Metadata } from "next";
import { Suspense } from "react";
import { DataRoute } from "@/components/shared/with-param";

export const metadata: Metadata = { title: "Data & glossary" };

export default function Page() {
  return (
    <Suspense>
      <DataRoute />
    </Suspense>
  );
}
