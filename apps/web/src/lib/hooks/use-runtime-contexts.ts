"use client";
import { useQuery } from "@tanstack/react-query";
import { api } from "@/lib/api/client";
import { RuntimeContextSchema } from "@/lib/contracts/schemas";
export function useRuntimeContexts() {
  return useQuery({
    queryKey: ["runtime-contexts"],
    queryFn: async () =>
      RuntimeContextSchema.array().parse(await api("/runtime/contexts")),
    staleTime: 0,
  });
}
