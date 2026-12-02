"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { AgentRunSchema, ProposalSchema } from "@/lib/contracts/schemas";
import { api } from "@/lib/api/client";
import type { Proposal } from "@/lib/contracts/models";
export type AgentStreamStatus =
  "idle" | "queued" | "running" | "done" | "failed" | "reconnecting";
export function useAgentRun(runId: string | undefined, onComplete: () => void) {
  const [proposals, setProposals] = useState<Proposal[]>([]);
  const [status, setStatus] = useState<AgentStreamStatus>("idle");
  const finished = useRef<string | undefined>(undefined);
  const finish = useCallback(
    (value: "done" | "failed") => {
      if (!runId || finished.current === runId) return;
      finished.current = runId;
      setStatus(value);
      onComplete();
    },
    [runId, onComplete],
  );
  const record = useQuery({
    queryKey: ["agent-run", runId],
    queryFn: async () =>
      AgentRunSchema.parse(
        await api(`/agent-runs/${encodeURIComponent(runId!)}`),
      ),
    enabled: Boolean(runId),
    retry: false,
    refetchInterval: (query) =>
      query.state.data && ["done", "failed"].includes(query.state.data.status)
        ? false
        : 2000,
  });
  useEffect(() => {
    if (!runId || !record.data || finished.current === runId) return;
    if (record.data.status === "done" || record.data.status === "failed")
      finish(record.data.status);
    else setStatus(record.data.status);
  }, [runId, record.data, finish]);
  useEffect(() => {
    if (!runId || finished.current === runId) return;
    finished.current = undefined;
    setProposals([]);
    setStatus("queued");
    const source = new EventSource(
      `/api/agent-runs/${encodeURIComponent(runId)}/events`,
    );
    const terminal = (event: MessageEvent) => {
      let outcome: "done" | "failed" =
        event.type === "failed" ? "failed" : "done";
      try {
        if (JSON.parse(event.data).status === "failed") outcome = "failed";
      } catch {
        /* Polling remains authoritative when metadata is absent. */
      }
      finish(outcome);
      source.close();
    };
    source.addEventListener("proposal", (event) => {
      try {
        const value = ProposalSchema.parse(
          JSON.parse((event as MessageEvent).data),
        );
        setProposals((items) =>
          items.some((item) => item.id === value.id)
            ? items
            : [...items, value],
        );
      } catch {
        setStatus("reconnecting");
      }
    });
    source.addEventListener("started", () => setStatus("running"));
    source.addEventListener("progress", () => setStatus("running"));
    source.addEventListener("done", terminal);
    source.addEventListener("failed", terminal);
    source.onerror = () => {
      if (finished.current !== runId) setStatus("reconnecting");
    };
    return () => source.close();
  }, [runId, finish]);
  return { proposals, status };
}
