"use client";
import * as Dialog from "@radix-ui/react-dialog";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";
import { Menu, X } from "lucide-react";
import { Logo } from "@/components/shared/logo";
import { adminNav, platformNav } from "./nav-items";
import { useWorkspace } from "@/lib/hooks/use-workspace";
import { canAccess } from "@/lib/permissions";
import { PreviewAsMenu } from "./preview-as-menu";
import { useUi } from "@/lib/store";
import { useSignOut } from "@/lib/hooks/use-sign-out";
import { ErrorState } from "@/components/shared/error-state";
import { cn } from "@/lib/utils";

export function MobileNav() {
  const { user, employees } = useWorkspace();
  const { previewAs, setPreviewAs } = useUi();
  const signOut = useSignOut();
  const [open, setOpen] = useState(false);
  const path = usePathname();
  return (
    <Dialog.Root open={open} onOpenChange={setOpen}>
      <Dialog.Trigger
        className="grid size-8 place-items-center rounded-md text-ink-2 hover:bg-sunken md:hidden"
        aria-label="Open menu"
      >
        <Menu className="size-4" />
      </Dialog.Trigger>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-40 bg-ink/30" />
        <Dialog.Content className="fixed inset-y-0 left-0 z-50 w-[min(288px,calc(100vw-32px))] overflow-y-auto overscroll-contain bg-nav p-3 text-nav-ink">
          <Dialog.Description className="sr-only">
            Navigate Context Studio and manage your session.
          </Dialog.Description>
          <div className="mb-4 flex items-center justify-between px-1">
            <span className="flex items-center gap-2.5">
              <Logo className="size-7" />
              <Dialog.Title className="text-[13px] font-semibold">
                Context Studio
              </Dialog.Title>
            </span>
            <Dialog.Close
              className="rounded p-1 text-nav-ink-2 hover:text-nav-ink"
              aria-label="Close menu"
            >
              <X className="size-4" />
            </Dialog.Close>
          </div>
          <ul className="space-y-0.5">
            {[...platformNav, ...adminNav]
              .filter((n) => canAccess(user.roles, n.href.slice(1)))
              .map((n) => {
                const active = path === n.href || path.startsWith(n.href + "/");
                return (
                  <li key={n.href}>
                    <Link
                      href={n.href}
                      aria-current={active ? "page" : undefined}
                      onClick={() => setOpen(false)}
                      className={cn(
                        "flex h-9 items-center gap-2.5 rounded-md px-2.5 text-[14px]",
                        active
                          ? "bg-canvas font-medium text-ink"
                          : "text-nav-ink-2 hover:bg-nav-2 hover:text-nav-ink",
                      )}
                    >
                      <n.icon className="size-4" aria-hidden />
                      {n.label}
                    </Link>
                  </li>
                );
              })}
          </ul>
          <div className="mt-6 space-y-3 border-t border-nav-line pt-4">
            {user.roles.some((role) =>
              ["admin", "domain_admin", "context_owner", "reviewer"].includes(
                role,
              ),
            ) && (
              <PreviewAsMenu
                people={employees}
                selectedId={previewAs}
                onSelect={(id) => {
                  setPreviewAs(id);
                  setOpen(false);
                }}
              />
            )}
            <p className="text-xs text-nav-ink-2">{user.name}</p>
            <button
              disabled={signOut.isPending}
              className="w-full rounded border border-nav-line px-3 py-2 text-sm"
              onClick={() => signOut.mutate()}
            >
              Sign out
            </button>
            {signOut.error && (
              <ErrorState
                error={signOut.error}
                retry={() => signOut.mutate()}
              />
            )}
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
