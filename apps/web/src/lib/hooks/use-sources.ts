"use client";
import {
  useInfiniteQuery,
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import { api, ApiError, json } from "@/lib/api/client";
import type { Domain, SourceConnectionCreateV2 } from "@/lib/contracts/models";
import {
  SourceConnectionCreateV2Schema,
  SourceConnectionV2Schema,
  SourceListV2Schema,
  SourceScopeOptionsV2Schema,
} from "@/lib/contracts/schemas";
import type { ZodType } from "zod";

const retrySourceRead = (count: number, error: Error) =>
  !(error instanceof ApiError && [401, 403].includes(error.status)) &&
  count < 1;

async function readDocument<T>(
  schema: ZodType<T>,
  path: string,
  init?: RequestInit,
): Promise<T> {
  const result = schema.safeParse(await api(path, init));
  if (!result.success)
    throw new ApiError(
      "invalid_response",
      "Source metadata could not be read. Please retry.",
      undefined,
      502,
    );
  return result.data;
}

export function useSources(
  viewerKey: string,
  domain: Domain,
  selectedId?: string,
) {
  const client = useQueryClient();
  const key = ["sources-v2", viewerKey] as const;
  const scopes = useQuery({
    queryKey: ["source-scopes-v2", viewerKey],
    staleTime: 0,
    refetchOnWindowFocus: true,
    retry: retrySourceRead,
    queryFn: () =>
      readDocument(SourceScopeOptionsV2Schema, "/v2/source-scopes"),
  });
  const list = useInfiniteQuery({
    queryKey: [...key, "list", domain],
    staleTime: 0,
    refetchOnWindowFocus: true,
    retry: retrySourceRead,
    initialPageParam: undefined as string | undefined,
    queryFn: ({ pageParam }) => {
      const params = new URLSearchParams({ domain, limit: "25" });
      if (pageParam) params.set("cursor", pageParam);
      return readDocument(SourceListV2Schema, `/v2/sources?${params}`);
    },
    getNextPageParam: (last) => last.nextCursor,
  });
  const detail = useQuery({
    queryKey: [...key, "detail", selectedId],
    staleTime: 0,
    refetchOnWindowFocus: true,
    retry: retrySourceRead,
    queryFn: () =>
      readDocument(
        SourceConnectionV2Schema,
        `/v2/sources/${encodeURIComponent(selectedId!)}`,
      ),
    enabled: Boolean(selectedId),
  });
  const action = useMutation({
    mutationFn: async (
      command:
        | { type: "create"; body: SourceConnectionCreateV2 }
        | { type: "disable"; id: string },
    ) => {
      if (command.type === "disable")
        return readDocument(
          SourceConnectionV2Schema,
          `/v2/sources/${encodeURIComponent(command.id)}:disable`,
          json({}),
        );
      const body = SourceConnectionCreateV2Schema.parse(command.body);
      // This milestone registers metadata. Credential setup is a separate,
      // server-controlled operation and must never enter browser state.
      if (body.secretReference || Object.keys(body.configuration).length)
        throw new ApiError(
          "unsupported_configuration",
          "Register source metadata without connection settings or credentials.",
          undefined,
          400,
        );
      return readDocument(SourceConnectionV2Schema, "/v2/sources", json(body));
    },
    onSuccess: (source) => {
      // Details are fetched with current authority, never fabricated from a list.
      void client.invalidateQueries({ queryKey: key });
      void client.invalidateQueries({
        queryKey: ["source-scopes-v2", viewerKey],
      });
      client.setQueryData([...key, "detail", source.id], source);
    },
  });
  return { scopes, list, detail, action };
}
