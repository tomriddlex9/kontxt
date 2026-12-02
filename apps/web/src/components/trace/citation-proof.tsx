"use client";
import * as Dialog from "@radix-ui/react-dialog";
import type { ContextPackage } from "@/lib/contracts/models";
import { Button } from "@/components/ui/button";
/** Displays only proof already present in an authorized saved package; never fetches a Knowledge Product. */
export function CitationProof({
  label = "View cited rule",
  source,
  rules,
  citations,
}: {
  label?: string;
  source: string;
  rules: ContextPackage["rules"];
  citations: ContextPackage["citations"];
}) {
  return (
    <Dialog.Root>
      <Dialog.Trigger className="underline">{label}</Dialog.Trigger>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-40 bg-ink/30" />
        <Dialog.Content className="fixed left-1/2 top-1/2 z-50 max-h-[85vh] w-[min(620px,calc(100vw-32px))] -translate-x-1/2 -translate-y-1/2 overflow-auto rounded-lg border border-line bg-raised p-5">
          <Dialog.Title className="text-lg font-semibold">
            Recorded citation proof
          </Dialog.Title>
          <Dialog.Description className="mt-2 text-sm text-ink-2">
            {source}. This proof comes from the authorized recorded package. It
            does not fetch or grant access to the full policy.
          </Dialog.Description>
          <ul className="mt-4 divide-y divide-line">
            {rules.map((rule, index) => (
              <li key={index} className="py-3 text-sm">
                <p>{rule.text}</p>
                <p className="mt-2 text-xs text-ink-2">
                  {rule.status.replaceAll("_", " ")} ·{" "}
                  {rule.source_rule_id
                    ? `Source rule ${rule.source_rule_id}`
                    : "Source rule reference not recorded"}{" "}
                  ·{" "}
                  {rule.kp_version
                    ? `v${rule.kp_version}`
                    : "Policy version not recorded on this historical rule"}{" "}
                  · page {rule.page}
                </p>
              </li>
            ))}
          </ul>
          {rules.length === 0 && (
            <p className="mt-3 text-sm text-ink-2">
              No separate rule sentence was recorded for this citation.
            </p>
          )}
          <h3 className="mt-4 text-sm font-semibold">
            Matching package citations
          </h3>
          <ul className="mt-2 space-y-2 text-xs text-ink-2">
            {citations.map((citation, index) => (
              <li key={index}>
                Version {citation.version} · page {citation.page}
              </li>
            ))}
          </ul>
          {citations.length === 0 && (
            <p className="mt-2 text-xs text-ink-2">
              No matching citation record. No source version was inferred.
            </p>
          )}
          <Dialog.Close asChild>
            <Button className="mt-5">Close proof</Button>
          </Dialog.Close>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
