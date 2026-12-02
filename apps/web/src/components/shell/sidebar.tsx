"use client";
import Link from "next/link";
import { useEffect } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import * as Dropdown from "@radix-ui/react-dropdown-menu";
import { Check, ChevronsUpDown } from "lucide-react";
import { Logo } from "@/components/shared/logo";
import { platformNav, adminNav } from "./nav-items";
import { useWorkspace } from "@/lib/hooks/use-workspace";
import { useUi } from "@/lib/store";
import { canAccess } from "@/lib/permissions";
import { useSignOut } from "@/lib/hooks/use-sign-out";
import { ErrorState } from "@/components/shared/error-state";
import { PreviewAsMenu } from "./preview-as-menu";
import { cn } from "@/lib/utils";

export function Sidebar() {
  const { inbox, employees, user } = useWorkspace();
  const path = usePathname();
  const router = useRouter();
  const params = useSearchParams();
  const filtersList = path === "/contexts" || path === "/knowledge";
  const needs = inbox.filter((i) => i.group === "needs").length;
  const { previewAs, setPreviewAs, domain, setDomain } = useUi();
  const allowedDomains = (["HR", "Finance", "IT"] as const).filter((value) =>
    user.domains.includes(value),
  );
  const firstDomain = allowedDomains[0];
  useEffect(() => {
    if (firstDomain && !user.domains.includes(domain)) setDomain(firstDomain);
  }, [domain, firstDomain, user.domains, setDomain]);
  const displayedDomain = filtersList
    ? (params.get("domain") ?? "all")
    : domain;
  const chooseDomain = (value: "HR" | "Finance" | "IT" | "all") => {
    if (value !== "all") setDomain(value);
    if (filtersList) {
      const next = new URLSearchParams(params.toString());
      next.set("domain", value);
      router.replace(`${path}?${next}`);
    }
  };
  const signOut = useSignOut();

  const item = (n: (typeof platformNav)[number]) => {
    const active = path === n.href || path.startsWith(n.href + "/");
    const Icon = n.icon;
    return (
      <li key={n.href}>
        <Link
          href={n.href}
          aria-current={active ? "page" : undefined}
          className={cn(
            "flex h-8 items-center gap-2.5 rounded-md px-2.5 text-[13px] transition-colors",
            active
              ? "bg-canvas font-medium text-ink"
              : "text-nav-ink-2 hover:bg-nav-2 hover:text-nav-ink",
          )}
        >
          <Icon className="size-4" aria-hidden />
          <span className="flex-1">{n.label}</span>
          {"badge" in n && needs > 0 && (
            <span
              className={cn(
                "tabular rounded px-1.5 text-[11px] font-medium",
                active ? "bg-ink text-white" : "bg-brand/20 text-brand",
              )}
            >
              {needs}
            </span>
          )}
        </Link>
      </li>
    );
  };

  return (
    <aside className="sticky top-0 hidden h-dvh w-60 shrink-0 flex-col border-r border-nav-line bg-nav text-nav-ink md:flex">
      <div className="flex h-14 items-center gap-2.5 px-4">
        <Logo className="size-7" />
        <div className="leading-tight">
          <div className="text-[13px] font-semibold">Context Studio</div>
          <div className="text-[11px] text-nav-ink-2">by Helio</div>
        </div>
      </div>

      <nav aria-label="Main" className="flex-1 overflow-y-auto px-2 py-2">
        <p className="px-2.5 pb-1.5 pt-2 text-[11px] font-medium text-nav-ink-2">
          Platform
        </p>
        <ul className="space-y-0.5">
          {platformNav
            .filter((n) => canAccess(user.roles, n.href.slice(1)))
            .map(item)}
        </ul>
        <p className="px-2.5 pb-1.5 pt-5 text-[11px] font-medium text-nav-ink-2">
          Administration
        </p>
        <ul className="space-y-0.5">
          {adminNav
            .filter((n) => canAccess(user.roles, n.href.slice(1)))
            .map(item)}
        </ul>
      </nav>

      <div className="space-y-2 border-t border-nav-line p-3">
        <Dropdown.Root>
          <Dropdown.Trigger className="flex h-8 w-full items-center justify-between rounded-md border border-nav-line px-2.5 text-[13px] text-nav-ink hover:bg-nav-2">
            <span>
              <span className="text-nav-ink-2">
                {filtersList ? "Domain" : "Authoring domain"}
              </span>{" "}
              {displayedDomain === "all" ? "All domains" : displayedDomain}
            </span>
            <ChevronsUpDown className="size-3.5 text-nav-ink-2" />
          </Dropdown.Trigger>
          <Dropdown.Portal>
            <Dropdown.Content
              side="top"
              align="start"
              sideOffset={6}
              className="z-50 w-52 rounded-lg border border-line bg-raised p-1 shadow-[var(--shadow-pop)]"
            >
              {filtersList && (
                <Dropdown.Item
                  onSelect={() => chooseDomain("all")}
                  className="flex h-8 cursor-pointer items-center justify-between rounded-md px-2 text-[13px] outline-none data-[highlighted]:bg-sunken"
                >
                  All domains{" "}
                  {displayedDomain === "all" && <Check className="size-3.5" />}
                </Dropdown.Item>
              )}
              {allowedDomains.map((d) => (
                <Dropdown.Item
                  key={d}
                  onSelect={() => chooseDomain(d)}
                  className="flex h-8 cursor-pointer items-center justify-between rounded-md px-2 text-[13px] outline-none data-[highlighted]:bg-sunken"
                >
                  {d} {d === displayedDomain && <Check className="size-3.5" />}
                </Dropdown.Item>
              ))}
            </Dropdown.Content>
          </Dropdown.Portal>
        </Dropdown.Root>

        {user.roles.some((role) =>
          ["admin", "domain_admin", "context_owner", "reviewer"].includes(role),
        ) && (
          <PreviewAsMenu
            people={employees}
            selectedId={previewAs}
            onSelect={setPreviewAs}
          />
        )}
        <div className="flex items-center gap-2.5 px-1 pt-1">
          <span className="grid size-7 place-items-center rounded-full bg-nav-2 text-[11px] font-semibold">
            {user.name
              .split(" ")
              .map((n) => n[0])
              .slice(0, 2)
              .join("")}
          </span>
          <div className="min-w-0 leading-tight">
            <div className="truncate text-[13px]">{user.name}</div>
            <div className="text-[11px] text-nav-ink-2">
              {user.roles.join(", ").replaceAll("_", " ")}
            </div>
          </div>
        </div>
        <button
          onClick={() => signOut.mutate()}
          disabled={signOut.isPending}
          className="w-full rounded-md border border-nav-line p-2 text-xs text-nav-ink-2"
        >
          Sign out
        </button>
        {signOut.error && (
          <ErrorState error={signOut.error} retry={() => signOut.mutate()} />
        )}
      </div>
    </aside>
  );
}
