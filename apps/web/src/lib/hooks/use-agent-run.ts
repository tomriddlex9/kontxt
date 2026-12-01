"use client";
import { useEffect, useState } from "react";
import { ProposalSchema } from "@/lib/contracts/schemas";
import type { Proposal } from "@/lib/contracts/models";
export function useAgentRun(runId: string | undefined, onComplete: () => void) {
  const [proposals, setProposals] = useState<Proposal[]>([]);
  const [status, setStatus] = useState<
    "idle" | "running" | "done" | "reconnecting"
  >("idle");
  useEffect(() => {
    if (!runId) return;
    setProposals([]);
    setStatus("running");
    const source = new EventSource(
      `/api/agent-runs/${encodeURIComponent(runId)}/events`,
    );
    const proposal = (event: MessageEvent) => {
      try {
        const value = ProposalSchema.parse(JSON.parse(event.data));
        setProposals((items) =>
          items.some((p) => p.id === value.id) ? items : [...items, value],
        );
      } catch {
        setStatus("reconnecting");
      }
    };
    source.addEventListener("proposal", proposal);
    source.addEventListener("done", () => {
      setStatus("done");
      source.close();
      onComplete();
    });
    source.onerror = () => setStatus("reconnecting");
    return () => source.close();
  }, [runId, onComplete]);
  return { proposals, status };
}
