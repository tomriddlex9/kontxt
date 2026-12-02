"use client";
import * as Dialog from "@radix-ui/react-dialog";
import { useState } from "react";
import { Button } from "@/components/ui/button";
export function LifecycleActions({
  name,
  retired,
  pending,
  onClone,
  onRetire,
}: {
  name: string;
  retired: boolean;
  pending: boolean;
  onClone: () => void;
  onRetire: (reason: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("");
  return (
    <>
      <Button disabled={pending} onClick={onClone}>
        Clone Context
      </Button>
      {!retired && (
        <Dialog.Root open={open} onOpenChange={setOpen}>
          <Dialog.Trigger asChild>
            <Button variant="danger">Retire</Button>
          </Dialog.Trigger>
          <Dialog.Portal>
            <Dialog.Overlay className="fixed inset-0 z-40 bg-ink/30" />
            <Dialog.Content className="fixed left-1/2 top-1/4 z-50 w-[min(480px,calc(100vw-32px))] -translate-x-1/2 rounded-lg border border-line bg-raised p-5 shadow-[var(--shadow-pop)]">
              <Dialog.Title className="text-base font-semibold">
                Retire {name}?
              </Dialog.Title>
              <Dialog.Description className="mt-2 text-sm text-ink-2">
                New live calls will stop. Saved runs and approval history remain
                available.
              </Dialog.Description>
              <form
                className="mt-4 space-y-3"
                onSubmit={(event) => {
                  event.preventDefault();
                  onRetire(reason);
                  setOpen(false);
                }}
              >
                <label className="block text-sm">
                  Reason for retirement
                  <textarea
                    className="mt-1 w-full rounded border border-line p-2"
                    rows={3}
                    value={reason}
                    onChange={(event) => setReason(event.target.value)}
                    required
                  />
                </label>
                <div className="flex justify-end gap-2">
                  <Dialog.Close asChild>
                    <Button variant="ghost">Cancel</Button>
                  </Dialog.Close>
                  <Button
                    variant="danger"
                    type="submit"
                    disabled={pending || !reason.trim()}
                  >
                    Retire Context
                  </Button>
                </div>
              </form>
            </Dialog.Content>
          </Dialog.Portal>
        </Dialog.Root>
      )}
    </>
  );
}
