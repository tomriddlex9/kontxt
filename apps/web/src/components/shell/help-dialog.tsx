"use client";
import * as Dialog from "@radix-ui/react-dialog";
import { HelpCircle } from "lucide-react";
export function HelpDialog() {
  return (
    <Dialog.Root>
      <Dialog.Trigger
        aria-label="Help"
        className="grid size-8 place-items-center rounded-md text-ink-2 hover:bg-sunken hover:text-ink"
      >
        <HelpCircle className="size-4" />
      </Dialog.Trigger>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-40 bg-ink/30" />
        <Dialog.Content className="fixed left-1/2 top-1/2 z-50 w-[min(480px,calc(100vw-32px))] -translate-x-1/2 -translate-y-1/2 rounded-lg border border-line bg-raised p-5 shadow-[var(--shadow-pop)]">
          <Dialog.Title className="text-lg font-semibold">
            Using Context Studio
          </Dialog.Title>
          <Dialog.Description className="mt-3 text-sm text-ink-2">
            Ask a policy question to receive an approved answer with its rules,
            facts and sources. A missing fact produces “Can’t decide” and names
            its owner.
          </Dialog.Description>
          <p className="mt-3 text-sm text-ink-2">
            Context owners assemble pinned knowledge and data, run examples, and
            request approval. Publication requires the recorded tests, access
            grants and scoped approvals.
          </p>
          <p className="mt-3 text-sm text-ink-2">
            Press ⌘K or Ctrl+K to search. Engineer view reveals technical
            details. The local environment uses synthetic data.
          </p>
          <Dialog.Close className="mt-5 rounded border border-line px-3 py-2 text-sm">
            Close
          </Dialog.Close>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
