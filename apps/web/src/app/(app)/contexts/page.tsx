import type { Metadata } from "next";
import { Suspense } from "react";
import { ContextsRoute } from "@/components/shared/with-param";

export const metadata: Metadata = { title: "Contexts" };

export default function Page() {
  return (
    <Suspense>
      <ContextsRoute />
    </Suspense>
  );
}
