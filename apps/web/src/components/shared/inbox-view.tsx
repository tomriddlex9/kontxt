"use client";
import Link from "next/link";
import { useQuery, useMutation } from "@tanstack/react-query";
import { api, json } from "@/lib/api/client";
import { useWorkspace, useRefreshWorkspace } from "@/lib/hooks/use-workspace";
import type { Approval, AccessRequest } from "@/lib/contracts/models";
import { PageHeader } from "./page-header";
import { Button } from "@/components/ui/button";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import { ErrorState } from "./error-state";
import { Empty } from "./empty";
export function InboxView() {
  const { inbox } = useWorkspace();
  const refresh = useRefreshWorkspace();
  const access = useQuery({
    queryKey: ["access-requests"],
    refetchInterval: 5000,
    queryFn: () => api<AccessRequest[]>("/access-requests"),
  });
  const approvals = useQuery({
    queryKey: ["approvals"],
    refetchInterval: 5000,
    queryFn: () => api<Approval[]>("/approvals"),
  });
  const mutation = useMutation({
    mutationFn: ({ path, body = {} }: { path: string; body?: unknown }) =>
      api(path, json(body)),
    onSuccess: () => {
      void refresh();
      void approvals.refetch();
      void access.refetch();
    },
  });
  const pending = (approvals.data ?? []).filter((a) => a.result === "pending");
  return (
    <>
      <PageHeader
        title="Inbox"
        description="Approval requests, access decisions and issues that need a person."
      />
      {mutation.error && <ErrorState error={mutation.error} />}{" "}
      {pending.length > 0 && (
        <section className="mb-6 rounded-lg border border-line bg-raised">
          <h2 className="border-b border-line p-4 text-sm font-semibold">
            Your approvals
          </h2>
          <ul className="divide-y divide-line">
            {pending.map((a) => (
              <li
                key={a.id}
                className="flex flex-wrap items-center justify-between gap-3 p-4"
              >
                <div>
                  <p className="text-sm">
                    {a.contextId} v{a.version}
                  </p>
                  <p className="text-xs text-ink-2">
                    {a.role.replaceAll("_", " ")} · {a.scope.join(", ")}
                  </p>
                </div>
                <div className="flex gap-2">
                  <Button
                    size="sm"
                    disabled={mutation.isPending}
                    onClick={() =>
                      mutation.mutate({
                        path: `/approvals/${a.id}:decide`,
                        body: { result: "changes_requested" },
                      })
                    }
                  >
                    Request changes
                  </Button>
                  <Button
                    size="sm"
                    disabled={mutation.isPending}
                    onClick={() =>
                      mutation.mutate({
                        path: `/approvals/${a.id}:decide`,
                        body: { result: "approved" },
                      })
                    }
                  >
                    Approve
                  </Button>
                </div>
              </li>
            ))}
          </ul>
        </section>
      )}
      {(access.data ?? []).length > 0 && (
        <section className="mb-6 rounded-lg border border-line bg-raised">
          <h2 className="border-b border-line p-4 text-sm font-semibold">
            Data access requests
          </h2>
          <ul className="divide-y divide-line">
            {access.data?.map((request) => (
              <li
                key={`${request.contextId}:${request.version}:${request.productId}:${request.env}`}
                className="p-4"
              >
                <p className="text-sm font-medium">
                  {request.productName} · {request.env} access ·{" "}
                  {request.contextId} v{request.version}
                </p>
                <form
                  className="mt-3 flex flex-wrap gap-2"
                  onSubmit={(e) => {
                    e.preventDefault();
                    const form = new FormData(e.currentTarget);
                    mutation.mutate({
                      path: `/contexts/${request.contextId}/versions/${request.version}/access/${request.productId}:decide`,
                      body: {
                        env: form.get("env"),
                        result: form.get("result"),
                        reason: form.get("reason"),
                      },
                    });
                  }}
                >
                  <label className="text-xs">
                    {request.env === "live"
                      ? "Live data access"
                      : "Test data access"}
                    <input name="env" type="hidden" value={request.env} />
                  </label>
                  <label className="text-xs">
                    Decision
                    <select
                      name="result"
                      className="ml-1 rounded border border-line p-2"
                    >
                      <option value="granted">Grant</option>
                      <option value="declined">Decline</option>
                    </select>
                  </label>
                  <input
                    name="reason"
                    aria-label={`Access reason for ${request.productName}`}
                    required
                    className="min-w-48 flex-1 rounded border border-line p-2 text-xs"
                    placeholder="Why is this access appropriate?"
                  />
                  <Button size="sm" type="submit" disabled={mutation.isPending}>
                    Save access decision
                  </Button>
                </form>
              </li>
            ))}
          </ul>
        </section>
      )}
      <Tabs defaultValue="needs">
        <TabsList>
          {(["needs", "waiting", "done"] as const).map((group, i) => (
            <TabsTrigger
              key={group}
              value={group}
              count={inbox.filter((x) => x.group === group).length}
            >
              {["Needs you", "Waiting on others", "Done"][i]}
            </TabsTrigger>
          ))}
        </TabsList>
        {(["needs", "waiting", "done"] as const).map((group) => (
          <TabsContent key={group} value={group}>
            {inbox.some((i) => i.group === group) ? (
              <ul className="divide-y divide-line rounded-lg border border-line bg-raised">
                {inbox
                  .filter((i) => i.group === group)
                  .map((i) => (
                    <li
                      key={i.id}
                      className="flex flex-wrap items-center justify-between gap-3 p-4"
                    >
                      <div>
                        <p className="text-sm font-medium">{i.title}</p>
                        <p className="text-sm text-ink-2">{i.reason}</p>
                        <p className="mt-1 text-xs text-ink-2">{i.at}</p>
                      </div>
                      <div className="flex flex-wrap gap-2">
                        {i.kind === "feedback" && group !== "done" && (
                          <form
                            className="flex gap-2"
                            onSubmit={(event) => {
                              event.preventDefault();
                              const form = new FormData(event.currentTarget);
                              mutation.mutate({
                                path: `/feedback/${i.id}:resolve`,
                                body: { reason: form.get("reason") },
                              });
                            }}
                          >
                            <input
                              className="rounded border border-line p-2 text-xs"
                              name="reason"
                              aria-label={`Resolution for ${i.title}`}
                              placeholder="What changed or why is the answer correct?"
                              required
                            />
                            <Button
                              size="sm"
                              type="submit"
                              disabled={mutation.isPending}
                            >
                              Resolve feedback
                            </Button>
                          </form>
                        )}

                        {group === "needs" && (
                          <Button
                            size="sm"
                            disabled={mutation.isPending}
                            onClick={() =>
                              mutation.mutate({ path: `/inbox/${i.id}:done` })
                            }
                          >
                            Done
                          </Button>
                        )}
                        <Button asChild size="sm">
                          <Link href={i.href}>{i.action}</Link>
                        </Button>
                      </div>
                    </li>
                  ))}
              </ul>
            ) : (
              <Empty
                title="Nothing needs you"
                body="New KP versions, failed answers and approval requests land here."
              />
            )}
          </TabsContent>
        ))}
      </Tabs>
    </>
  );
}
