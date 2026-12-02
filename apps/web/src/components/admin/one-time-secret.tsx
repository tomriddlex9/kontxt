"use client";
import { useState } from "react";
import * as Dialog from "@radix-ui/react-dialog";
import type { ClientSecretGrant } from "@/lib/contracts/models";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
export function OneTimeSecret({
  grant,
  onClose,
}: {
  grant: ClientSecretGrant | undefined;
  onClose: () => void;
}) {
  const [revealed, setRevealed] = useState(false);
  const [copied, setCopied] = useState(false);
  const [copyError, setCopyError] = useState(false);
  return (
    <Dialog.Root
      open={Boolean(grant)}
      onOpenChange={(open) => {
        if (!open) {
          setRevealed(false);
          setCopied(false);
          setCopyError(false);
          onClose();
        }
      }}
    >
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-40 bg-ink/30" />
        <Dialog.Content className="fixed left-1/2 top-1/2 z-50 w-[min(520px,calc(100vw-32px))] -translate-x-1/2 -translate-y-1/2 rounded-lg border border-line bg-raised p-5 shadow-[var(--shadow-pop)]">
          <Dialog.Title className="text-lg font-semibold">
            Save this client secret
          </Dialog.Title>
          <Dialog.Description className="mt-2 text-sm text-ink-2">
            This secret is shown only once. Store it in your application&apos;s
            secret manager before closing. It will not appear in the client
            list.
          </Dialog.Description>
          <label className="mt-4 block text-sm">
            Client ID
            <Input readOnly value={grant?.client.id ?? ""} />
          </label>
          <label className="mt-3 block text-sm">
            Client secret
            <Input
              readOnly
              type={revealed ? "text" : "password"}
              autoComplete="off"
              value={grant?.clientSecret ?? ""}
            />
          </label>
          <div className="mt-4 flex flex-wrap gap-2">
            <Button onClick={() => setRevealed((value) => !value)}>
              {revealed ? "Hide secret" : "Show secret"}
            </Button>
            <Button
              onClick={async () => {
                try {
                  await navigator.clipboard.writeText(grant!.clientSecret);
                  setCopied(true);
                  setCopyError(false);
                } catch {
                  setCopyError(true);
                }
              }}
            >
              {copied ? "Copied" : "Copy secret"}
            </Button>
            <Dialog.Close asChild>
              <Button>I&apos;ve saved it</Button>
            </Dialog.Close>
          </div>
          {copyError && (
            <p className="mt-2 text-sm text-bad">
              Clipboard access is unavailable. Reveal and copy the secret
              manually.
            </p>
          )}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
