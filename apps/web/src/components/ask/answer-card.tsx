"use client";
import Link from "next/link";
import { useState } from "react";
import { api, json } from "@/lib/api/client";
import type { ContextPackage, OutcomeValue } from "@/lib/contracts/models";
import { Button } from "@/components/ui/button";
import { OutcomePill } from "@/components/shared/outcome-pill";
import { TraceTimeline } from "@/components/trace/trace-timeline";
import { EngineerOnly } from "@/components/shared/engineer";
import { ErrorState } from "@/components/shared/error-state";
import { RuleResultList } from "@/components/trace/rule-result-list";
import { CitationProof } from "@/components/trace/citation-proof";
import { policyReference, type PolicyName } from "@/lib/policy-reference";
import { FactsTable } from "@/components/trace/facts-table";
const labels: Record<OutcomeValue, string> = {
  yes: "Yes",
  yes_with_conditions: "Yes, with conditions",
  no: "No",
  cant_decide: "Can't decide",
};
export function AnswerCard({
  pkg,
  expanded = false,
  knowledgeProducts = [],
  canOpenKnowledge = false,
}: {
  pkg: ContextPackage;
  expanded?: boolean;
  knowledgeProducts?: PolicyName[];
  canOpenKnowledge?: boolean;
}) {
  const [reason, setReason] = useState("");
  const [feedback, setFeedback] = useState(false);
  const [sent, setSent] = useState(false);
  const [subscribed, setSubscribed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>();
  const value = pkg.outcome.value;
  const outcome: OutcomeValue | undefined =
    pkg.outcome.status === "cant_decide" ||
    (value === null && pkg.outcome.status !== "not_applicable")
      ? "cant_decide"
      : pkg.outcome.type === "eligibility" &&
          typeof value === "string" &&
          value in labels
        ? (value as OutcomeValue)
        : undefined;
  async function action(path: string, body: unknown, done: () => void) {
    setBusy(true);
    try {
      await api(path, json(body));
      done();
    } catch (e) {
      setError(e);
    } finally {
      setBusy(false);
    }
  }
  return (
    <article className="overflow-hidden rounded-lg border border-line bg-raised">
      <div
        className={`border-l-4 p-5 ${outcome === "no" ? "border-l-bad" : outcome === "cant_decide" ? "border-l-warn" : "border-l-brand-strong"}`}
      >
        <p className="text-xs text-ink-2">
          {pkg.context.name} · v{pkg.context.version}
        </p>
        <h2 className="mt-3 text-xl font-semibold">
          {pkg.wording ??
            (pkg.outcome.status === "not_applicable"
              ? "Not applicable"
              : outcome
                ? labels[outcome]
                : Array.isArray(value)
                  ? value.join(", ")
                  : String(value))}
        </h2>
        {pkg.outcome.type === "value" &&
          value !== null &&
          pkg.outcome.status !== "cant_decide" &&
          pkg.outcome.status !== "not_applicable" &&
          pkg.outcome.unit && (
            <p className="mt-1 text-sm text-ink-2">{pkg.outcome.unit}</p>
          )}
        {outcome && (
          <div className="mt-2">
            <OutcomePill outcome={outcome} />
          </div>
        )}
        {pkg.outcome.type === "checklist" && Array.isArray(value) && (
          <ul className="mt-4 list-disc space-y-2 pl-5 text-sm">
            {value.map((item, index) => (
              <li key={index}>{item}</li>
            ))}
          </ul>
        )}
        {pkg.conditions.length > 0 && (
          <ol className="mt-4 list-decimal space-y-2 pl-5 text-sm">
            {pkg.conditions.map((c, i) => (
              <li key={i}>
                {c.text}
                <span className="ml-2 text-xs text-ink-2">{c.source}</span>
              </li>
            ))}
          </ol>
        )}
        {pkg.missing.length > 0 && (
          <div className="mt-4 rounded-md border border-warn/30 bg-warn-wash p-3">
            <p className="text-sm font-medium">
              Can&apos;t decide until these facts are available
            </p>
            <ul className="mt-2 text-sm">
              {pkg.missing.map((m) => (
                <li key={m.fact}>
                  {m.fact} · Owner: {m.owner}
                </li>
              ))}
            </ul>
            <Button
              className="mt-3"
              size="sm"
              disabled={busy || subscribed}
              onClick={() =>
                void action(`/runs/${pkg.run_id}/subscribe`, {}, () =>
                  setSubscribed(true),
                )
              }
            >
              {subscribed
                ? "Notification requested"
                : "Tell me when it's fixed"}
            </Button>
          </div>
        )}
        <div className="mt-4 flex items-center gap-2 text-xs text-ink-2">
          <span>Was this right?</span>
          <Button
            size="sm"
            variant="ghost"
            onClick={() => setFeedback(!feedback)}
          >
            Report a problem
          </Button>
          {sent && (
            <span role="status">Feedback saved for the Context owner</span>
          )}
        </div>
        {feedback && !sent && (
          <form
            className="mt-2 flex gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              void action(`/runs/${pkg.run_id}/feedback`, { reason }, () =>
                setSent(true),
              );
            }}
          >
            <input
              aria-label="What should be corrected?"
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              className="min-w-0 flex-1 rounded border border-line p-2 text-sm"
              placeholder="What should be corrected?"
              required
            />
            <Button type="submit" disabled={busy}>
              Send feedback
            </Button>
          </form>
        )}
        {error != null && <ErrorState error={error} />}
      </div>
      <details open={expanded} className="border-t border-line p-5">
        <summary className="cursor-pointer text-sm font-medium">
          Why this answer?
        </summary>
        <RuleResultList
          rules={pkg.rules}
          knowledgeProducts={knowledgeProducts}
          citations={pkg.citations}
          canOpenKnowledge={canOpenKnowledge}
        />
        <h3 className="mt-4 text-sm font-semibold">Sources</h3>
        <ul className="mt-2 space-y-1 text-xs text-ink-2">
          {pkg.citations.map((c, i) => {
            const source = policyReference(c.kp, c.version, knowledgeProducts);
            return (
              <li key={i}>
                {source.id && canOpenKnowledge ? (
                  <Link
                    className="underline"
                    href={`/knowledge/${encodeURIComponent(source.id)}?v=${encodeURIComponent(c.version)}&tab=rules`}
                  >
                    {source.name} v{c.version} · page {c.page}
                  </Link>
                ) : (
                  <span>
                    {source.name} v{c.version} · page {c.page}
                  </span>
                )}
                {!canOpenKnowledge && (
                  <div className="mt-1">
                    <CitationProof
                      label="View citation"
                      source={`${source.name} v${c.version} · page ${c.page}`}
                      citations={[c]}
                      rules={pkg.rules.filter((rule) => {
                        const ref = policyReference(
                          rule.kp,
                          rule.kp_version,
                          knowledgeProducts,
                        );
                        return (
                          (ref.id && source.id
                            ? ref.id === source.id
                            : rule.kp === c.kp) &&
                          ref.version === c.version &&
                          rule.page === c.page
                        );
                      })}
                    />
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      </details>
      {expanded && (
        <section className="border-t border-line p-5">
          <h3 className="text-sm font-semibold">Facts used</h3>
          <FactsTable facts={pkg.facts} />
        </section>
      )}
      <details open={expanded} className="border-t border-line p-5">
        <summary className="cursor-pointer text-sm font-medium">
          Technical trace
        </summary>
        <div className="mt-4">
          <TraceTimeline steps={pkg.steps} animate={!expanded} />
        </div>
        <Link
          href={`/contexts/${pkg.context.id}/runs/${pkg.run_id}`}
          className="mt-3 inline-block text-sm underline"
        >
          Open the full run
        </Link>
        <EngineerOnly>
          <pre className="mt-4 max-h-96 overflow-auto text-xs">
            {JSON.stringify(pkg, null, 2)}
          </pre>
        </EngineerOnly>
      </details>
    </article>
  );
}
