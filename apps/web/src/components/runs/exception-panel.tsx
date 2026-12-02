"use client";
import Link from "next/link";
import type { ExceptionCase, AppUser, Run } from "@/lib/contracts/models";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
export function ExceptionPanel({
  cases,
  owners,
  runs,
  selected,
  pending,
  onAssign,
  onResolve,
}: {
  cases: ExceptionCase[];
  owners: AppUser[];
  runs: Run[];
  selected?: string | null;
  pending: boolean;
  onAssign: (id: string, ownerId: string, reason: string) => void;
  onResolve: (id: string, runId: string, reason: string) => void;
}) {
  return (
    <section className="mb-6 rounded-lg border border-line bg-raised">
      <h2 className="border-b border-line p-4 text-sm font-semibold">
        Missing facts and follow-up
      </h2>
      {cases.length === 0 ? (
        <p className="p-4 text-sm text-ink-2">
          No missing-fact cases in your scope.
        </p>
      ) : (
        <div className="divide-y divide-line">
          {cases.map((item) => (
            <details key={item.id} open={selected === item.id} className="p-4">
              <summary className="cursor-pointer text-sm font-medium">
                {item.fact} · {item.owner}{" "}
                <Badge tone={item.status === "fixed" ? "brand" : "warn"}>
                  {item.status}
                </Badge>
              </summary>
              <div className="mt-3 space-y-4">
                <p className="text-xs text-ink-2">
                  Seen {item.count} times. Last seen {item.lastSeen}.
                </p>
                <Link
                  className="text-sm underline"
                  href={`/contexts/${item.contextId}/runs/${item.lastRunId}`}
                >
                  Inspect the affected run
                </Link>
                {item.status !== "fixed" && (
                  <>
                    <form
                      className="flex flex-wrap gap-2"
                      onSubmit={(event) => {
                        event.preventDefault();
                        const form = new FormData(event.currentTarget);
                        onAssign(
                          item.id,
                          String(form.get("owner")),
                          String(form.get("reason")),
                        );
                      }}
                    >
                      <label className="text-xs">
                        Responsible data owner
                        <select
                          name="owner"
                          className="ml-2 rounded border border-line bg-raised p-2"
                          defaultValue={item.ownerId ?? ""}
                          required
                        >
                          <option value="">Choose a data owner</option>
                          {owners.map((owner) => (
                            <option key={owner.id} value={owner.id}>
                              {owner.name}
                            </option>
                          ))}
                        </select>
                      </label>
                      <input
                        name="reason"
                        aria-label={`Assignment reason for ${item.fact}`}
                        className="min-w-48 flex-1 rounded border border-line p-2 text-xs"
                        placeholder="Why should this owner handle the missing fact?"
                        required
                      />
                      <Button type="submit" size="sm" disabled={pending}>
                        Assign owner
                      </Button>
                    </form>
                    <form
                      className="space-y-2"
                      onSubmit={(event) => {
                        event.preventDefault();
                        const form = new FormData(event.currentTarget);
                        onResolve(
                          item.id,
                          String(form.get("run")),
                          String(form.get("reason")),
                        );
                      }}
                    >
                      <label className="block text-xs">
                        Evidence run
                        <select
                          name="run"
                          className="mt-1 block w-full rounded border border-line bg-raised p-2"
                          required
                        >
                          <option value="">
                            Choose a newer run for the same person and data
                            environment
                          </option>
                          {runs
                            .filter(
                              (run) =>
                                run.contextId === item.contextId &&
                                run.id !== item.lastRunId,
                            )
                            .map((run) => (
                              <option key={run.id} value={run.id}>
                                {run.at} · {run.mode} · {run.question}
                              </option>
                            ))}
                        </select>
                      </label>
                      <input
                        name="reason"
                        aria-label={`Resolution reason for ${item.fact}`}
                        className="w-full rounded border border-line p-2 text-xs"
                        placeholder="Describe how the fact was fixed"
                        required
                      />
                      <p className="text-xs text-ink-2">
                        Resolution requires a recorded value for this exact
                        fact. Subscribers receive an Inbox notification after
                        verification.
                      </p>
                      <Button type="submit" size="sm" disabled={pending}>
                        Verify and resolve
                      </Button>
                    </form>
                  </>
                )}
                {item.status === "fixed" && (
                  <p className="text-sm">{item.resolution}</p>
                )}
              </div>
            </details>
          ))}
        </div>
      )}
    </section>
  );
}
