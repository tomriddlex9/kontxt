import Link from "next/link";
import { CitationProof } from "./citation-proof";
import { policyReference, type PolicyName } from "@/lib/policy-reference";
import type { ContextPackage } from "@/lib/contracts/models";
export function RuleResultList({
  rules,
  knowledgeProducts = [],
  citations = [],
  canOpenKnowledge = false,
}: {
  rules: ContextPackage["rules"];
  knowledgeProducts?: PolicyName[];
  citations?: ContextPackage["citations"];
  canOpenKnowledge?: boolean;
}) {
  return rules.length ? (
    <ul className="mt-4 divide-y divide-line">
      {rules.map((r, index) => {
        const source = policyReference(r.kp, r.kp_version, knowledgeProducts);
        return (
          <li
            key={`${r.kp}:${source.version ?? "historical"}:${r.id}:${index}`}
            className="py-3 text-sm"
          >
            <p>
              {r.kind === "exception" && (
                <span className="mr-2 font-medium">Exception</span>
              )}
              {r.text}
            </p>
            {r.effect && (
              <p className="mt-1 text-xs text-ink-2">
                Effect:{" "}
                {r.effect === "allow"
                  ? "Allows the request"
                  : "Denies the request"}
              </p>
            )}
            {!!r.overridden_by?.length && (
              <p className="mt-1 text-xs text-ink-2">
                An applied exception overrides this rule.
              </p>
            )}
            <p className="mt-1 text-xs text-ink-2">
              {r.status.replaceAll("_", " ")} ·{" "}
              {source.id && source.version && canOpenKnowledge ? (
                <Link
                  className="underline"
                  href={`/knowledge/${encodeURIComponent(source.id)}?v=${encodeURIComponent(source.version)}&tab=rules${r.source_rule_id ? `#rule-${encodeURIComponent(r.source_rule_id)}` : ""}`}
                >
                  {source.name} v{source.version} · page {r.page}
                </Link>
              ) : (
                <span>
                  {source.name} ·{" "}
                  {source.version
                    ? `v${source.version}`
                    : "Version not recorded in historical rule"}{" "}
                  · page {r.page}
                </span>
              )}
            </p>
            {!canOpenKnowledge && (
              <div className="mt-2 text-xs">
                <CitationProof
                  source={`${source.name}${source.version ? ` v${source.version}` : " · version unavailable"} · page ${r.page}`}
                  rules={[r]}
                  citations={citations.filter((citation) => {
                    const ref = policyReference(
                      citation.kp,
                      citation.version,
                      knowledgeProducts,
                    );
                    return (
                      (ref.id && source.id
                        ? ref.id === source.id
                        : citation.kp === r.kp) &&
                      (!source.version ||
                        citation.version === source.version) &&
                      citation.page === r.page
                    );
                  })}
                />
              </div>
            )}
          </li>
        );
      })}
    </ul>
  ) : (
    <p className="mt-4 text-sm text-ink-2">
      No rule results were recorded in this package.
    </p>
  );
}
