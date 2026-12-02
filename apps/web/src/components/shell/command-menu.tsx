"use client";
import * as Dialog from "@radix-ui/react-dialog";
import Link from "next/link";
import { useEffect, useState } from "react";
import { Search } from "lucide-react";
import { useWorkspace } from "@/lib/hooks/use-workspace";
import { canAccess } from "@/lib/permissions";
import { platformNav, adminNav } from "./nav-items";
export function CommandMenu() {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const { contexts, kps, glossary, user } = useWorkspace();
  useEffect(() => {
    const listener = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        setOpen((value) => !value);
      }
    };
    window.addEventListener("keydown", listener);
    return () => window.removeEventListener("keydown", listener);
  }, []);
  const links = [
    ...[...platformNav, ...adminNav]
      .filter((p) => canAccess(user.roles, p.href.slice(1)))
      .map((p) => ({ label: p.label, href: p.href, kind: "Page" })),
    ...(canAccess(user.roles, "contexts")
      ? contexts.map((c) => ({
          label: c.name,
          href: `/contexts/${c.id}`,
          kind: "Context",
        }))
      : []),
    ...(canAccess(user.roles, "knowledge")
      ? kps.map((k) => ({
          label: k.name,
          href: `/knowledge/${k.id}`,
          kind: "Knowledge Product",
        }))
      : []),
    ...(canAccess(user.roles, "data")
      ? glossary.map((t) => ({
          label: t.name,
          href: `/data?tab=glossary&term=${t.id}`,
          kind: "Glossary term",
        }))
      : []),
  ]
    .filter((item) => item.label.toLowerCase().includes(query.toLowerCase()))
    .slice(0, 20);
  return (
    <Dialog.Root open={open} onOpenChange={setOpen}>
      <Dialog.Trigger
        className="flex h-8 items-center gap-2 rounded-md border border-line bg-raised px-2 text-xs text-ink-2 hover:border-line-strong hover:text-ink"
        aria-label="Search Context Studio"
      >
        <Search className="size-3.5" aria-hidden />
        <span className="hidden sm:inline">Search</span>
        <kbd className="hidden rounded border border-line bg-surface px-1 text-[11px] sm:inline">
          ⌘K
        </kbd>
      </Dialog.Trigger>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-40 bg-ink/30" />
        <Dialog.Content className="fixed left-1/2 top-[12vh] z-50 w-[min(560px,calc(100vw-32px))] -translate-x-1/2 rounded-lg border border-line bg-raised shadow-[var(--shadow-pop)]">
          <Dialog.Title className="px-4 pt-4 text-sm font-semibold">
            Search Context Studio
          </Dialog.Title>
          <Dialog.Description className="px-4 pt-1 text-xs text-ink-2">
            Find a Context, Knowledge Product, business term or page.
          </Dialog.Description>
          <input
            aria-label="Search pages and knowledge"
            className="my-3 w-full border-y border-line bg-raised p-4 text-sm"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search by name"
          />
          <ul className="max-h-80 overflow-auto p-2">
            {links.map((item) => (
              <li key={item.href}>
                <Link
                  className="flex items-center justify-between rounded px-3 py-2 text-sm hover:bg-surface"
                  href={item.href}
                  onClick={() => setOpen(false)}
                >
                  <span>{item.label}</span>
                  <span className="ml-4 text-xs text-ink-2">{item.kind}</span>
                </Link>
              </li>
            ))}
          </ul>
          {links.length === 0 && (
            <p className="p-4 text-sm text-ink-2">
              No matching pages or knowledge. Try another term.
            </p>
          )}
          <Dialog.Close className="m-3 rounded border border-line px-3 py-1 text-xs">
            Close
          </Dialog.Close>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
