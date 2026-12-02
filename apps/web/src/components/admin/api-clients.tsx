"use client";
import { useState } from "react";
import * as Dialog from "@radix-ui/react-dialog";
import type { ApiClient, ClientSecretGrant } from "@/lib/contracts/models";
import { useApiClients } from "@/lib/hooks/use-api-clients";
import { useWorkspace } from "@/lib/hooks/use-workspace";
import { Panel, PanelHeader } from "@/components/shared/panel";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { ErrorState } from "@/components/shared/error-state";
import { ClientForm } from "./client-form";
import { OneTimeSecret } from "./one-time-secret";
export function ApiClients() {
  const [grant, setGrant] = useState<ClientSecretGrant>();
  const [editing, setEditing] = useState<ApiClient | "new">();
  const [rotating, setRotating] = useState<ApiClient>();
  const { list, action } = useApiClients(setGrant);
  const { contexts, employees } = useWorkspace();
  return (
    <section aria-label="API clients">
      <Panel className="mb-4 p-4">
        <h2 className="text-sm font-semibold">App and agent clients</h2>
        <p className="mt-2 text-sm text-ink-2">
          Clients exchange their ID and secret at POST /v1/oauth/token using
          HTTP Basic authentication and grant_type=client_credentials for a
          five-minute access token. Every request is restricted to its
          registered domains, Contexts, people and request rate. Pending grants
          become effective only after the runtime acknowledges them.
        </p>
        <Button className="mt-3" onClick={() => setEditing("new")}>
          Register API client
        </Button>
      </Panel>
      {(list.error || action.error) && (
        <ErrorState
          error={list.error ?? action.error}
          retry={list.error ? () => void list.refetch() : undefined}
        />
      )}
      {editing && (
        <ClientForm
          key={editing === "new" ? "new" : editing.id}
          initial={editing === "new" ? undefined : editing}
          pending={action.isPending}
          onCancel={() => setEditing(undefined)}
          onSave={(body) => {
            if (editing === "new")
              action.mutate(
                { type: "create", body },
                { onSuccess: () => setEditing(undefined) },
              );
            else {
              const { kind: _kind, ...patch } = body;
              action.mutate(
                { type: "update", id: editing.id, body: patch },
                { onSuccess: () => setEditing(undefined) },
              );
            }
          }}
        />
      )}
      {list.isPending ? (
        <p role="status" className="p-4 text-sm">
          Loading API clients…
        </p>
      ) : list.data?.length === 0 ? (
        <p className="p-4 text-sm text-ink-2">
          No app or agent clients are registered.
        </p>
      ) : (
        <Panel>
          <PanelHeader title="Registered clients" />
          <div className="overflow-auto">
            <table className="w-full text-left text-sm">
              <thead>
                <tr>
                  <th className="p-3">Client</th>
                  <th className="p-3">Scopes</th>
                  <th className="p-3">Status and rate</th>
                  <th className="p-3">Actions</th>
                </tr>
              </thead>
              <tbody>
                {list.data?.map((client) => (
                  <tr key={client.id} className="border-t border-line">
                    <td className="p-3">
                      {client.name}
                      <p className="mt-1 text-xs text-ink-2">
                        {client.kind} · {client.id}
                      </p>
                      <p className="mt-1 text-xs text-ink-2">
                        Last used: {client.lastUsedAt ?? "Never"}
                      </p>
                    </td>
                    <td className="p-3">
                      <p>{client.domains.join(", ")}</p>
                      <details className="mt-1 text-xs">
                        <summary className="cursor-pointer">
                          {client.contextIds.length} Contexts ·{" "}
                          {client.employeeIds.length} people
                        </summary>
                        <p className="mt-2">
                          {client.contextIds
                            .map(
                              (id) =>
                                contexts.find((context) => context.id === id)
                                  ?.name ?? id,
                            )
                            .join(", ")}
                        </p>
                        <p className="mt-2">
                          {client.employeeIds
                            .map(
                              (id) =>
                                employees.find((person) => person.id === id)
                                  ?.name ?? id,
                            )
                            .join(", ")}
                        </p>
                      </details>
                    </td>
                    <td className="p-3">
                      <Badge tone={client.active ? "brand" : "neutral"}>
                        {client.active ? "Active" : "Disabled"}
                      </Badge>
                      <p className="mt-2 text-xs text-ink-2">
                        {client.syncStatus === "pending"
                          ? "Runtime sync pending"
                          : "Runtime synced"}{" "}
                        · grant {client.grantVersion}
                      </p>
                      <p className="mt-1 text-xs text-ink-2">
                        {client.rateLimitPerSecond} requests/second
                      </p>
                    </td>
                    <td className="p-3">
                      <div className="flex flex-wrap gap-2">
                        <Button
                          size="sm"
                          disabled={action.isPending}
                          onClick={() => setEditing(client)}
                        >
                          Edit scopes
                        </Button>
                        <Button
                          size="sm"
                          disabled={action.isPending}
                          onClick={() => setRotating(client)}
                        >
                          Rotate secret
                        </Button>
                        <Button
                          size="sm"
                          disabled={action.isPending}
                          onClick={() =>
                            action.mutate({
                              type: "update",
                              id: client.id,
                              body: { active: !client.active },
                            })
                          }
                        >
                          {client.active ? "Disable" : "Enable"}
                        </Button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Panel>
      )}
      <OneTimeSecret grant={grant} onClose={() => setGrant(undefined)} />
      <Dialog.Root
        open={Boolean(rotating)}
        onOpenChange={(open) => {
          if (!open) setRotating(undefined);
        }}
      >
        <Dialog.Portal>
          <Dialog.Overlay className="fixed inset-0 z-40 bg-ink/30" />
          <Dialog.Content className="fixed left-1/2 top-1/2 z-50 w-[min(480px,calc(100vw-32px))] -translate-x-1/2 -translate-y-1/2 rounded-lg border border-line bg-raised p-5">
            <Dialog.Title className="text-lg font-semibold">
              Rotate {rotating?.name}&apos;s secret?
            </Dialog.Title>
            <Dialog.Description className="mt-3 text-sm text-ink-2">
              The previous secret and access grants will stop working. Save the
              replacement secret and update the caller before making its next
              request.
            </Dialog.Description>
            <div className="mt-4 flex gap-2">
              <Button
                disabled={action.isPending}
                onClick={() =>
                  action.mutate(
                    { type: "rotate", id: rotating!.id },
                    { onSuccess: () => setRotating(undefined) },
                  )
                }
              >
                Generate replacement
              </Button>
              <Dialog.Close asChild>
                <Button>Cancel</Button>
              </Dialog.Close>
            </div>
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>
    </section>
  );
}
