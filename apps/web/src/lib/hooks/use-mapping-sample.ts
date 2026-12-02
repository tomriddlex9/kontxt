"use client";
import { useMutation } from "@tanstack/react-query";
import { api, json } from "@/lib/api/client";
import {
  MappingSampleRequestSchema,
  MappingSampleResultSchema,
} from "@/lib/contracts/schemas";
import type { MappingSampleRequest } from "@/lib/contracts/models";
export function useMappingSample(
  contextId: string | undefined,
  version: string | undefined,
  termId: string,
) {
  return useMutation({
    mutationFn: async (request: MappingSampleRequest) => {
      if (!contextId || !version)
        throw new Error("Select a Context for its scoped test access.");
      return MappingSampleResultSchema.parse(
        await api(
          `/contexts/${encodeURIComponent(contextId)}/versions/${encodeURIComponent(version)}/bindings/${encodeURIComponent(termId)}:sample`,
          json(MappingSampleRequestSchema.parse(request)),
        ),
      );
    },
  });
}
