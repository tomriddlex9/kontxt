"use client";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api, json } from "@/lib/api/client";
import {
  ApiClientSchema,
  ClientSecretGrantSchema,
  CreateApiClientSchema,
  UpdateApiClientSchema,
} from "@/lib/contracts/schemas";
import type {
  ApiClient,
  ClientSecretGrant,
  CreateApiClient,
  UpdateApiClient,
} from "@/lib/contracts/models";
export function useApiClients(
  onCredential: (grant: ClientSecretGrant) => void,
) {
  const client = useQueryClient();
  const list = useQuery({
    queryKey: ["api-clients"],
    queryFn: async () =>
      ApiClientSchema.array().parse(await api("/admin/api-clients")),
    refetchInterval: (query) =>
      query.state.data?.some((item) => item.syncStatus === "pending")
        ? 3000
        : false,
  });
  const action = useMutation({
    mutationFn: async (
      command:
        | { type: "create"; body: CreateApiClient }
        | { type: "update"; id: string; body: UpdateApiClient }
        | { type: "rotate"; id: string },
    ): Promise<ApiClient> => {
      if (command.type === "update")
        return ApiClientSchema.parse(
          await api(`/admin/api-clients/${command.id}`, {
            ...json(UpdateApiClientSchema.parse(command.body)),
            method: "PATCH",
          }),
        );
      const grant = ClientSecretGrantSchema.parse(
        await api(
          command.type === "create"
            ? "/admin/api-clients"
            : `/admin/api-clients/${command.id}:rotate`,
          json(
            command.type === "create"
              ? CreateApiClientSchema.parse(command.body)
              : {},
          ),
        ),
      );
      onCredential(grant);
      // Mutation cache keeps public client metadata, never the one-time secret.
      return grant.client;
    },
    onSuccess: () => client.invalidateQueries({ queryKey: ["api-clients"] }),
  });
  return { list, action };
}
