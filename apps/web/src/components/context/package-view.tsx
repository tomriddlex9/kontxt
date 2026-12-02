import type { ContextPackage } from "@/lib/contracts/models";
import type { PolicyName } from "@/lib/policy-reference";
import { AnswerCard } from "@/components/ask/answer-card";
/** The saved package keeps recorded rules, source facts and trace expanded together. */
export function PackageView({
  pkg,
  knowledgeProducts,
  canOpenKnowledge = false,
}: {
  pkg: ContextPackage;
  knowledgeProducts?: PolicyName[];
  canOpenKnowledge?: boolean;
}) {
  return (
    <AnswerCard
      pkg={pkg}
      expanded
      knowledgeProducts={knowledgeProducts}
      canOpenKnowledge={canOpenKnowledge}
    />
  );
}
