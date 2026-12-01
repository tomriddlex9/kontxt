import type { Metadata } from "next";
import { Suspense } from "react";
import { AdminRoute } from "@/components/shared/with-param";

export const metadata: Metadata = { title: "Admin" };

export default function Page() {
  return (
    <Suspense>
      <AdminRoute />
    </Suspense>
  );
}
