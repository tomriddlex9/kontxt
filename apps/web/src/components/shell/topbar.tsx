"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { KpSyncBadge } from "./kp-sync-badge";
import { HelpDialog } from "./help-dialog";
import { Switch } from "@/components/ui/switch";
import { useUi } from "@/lib/store";
import { useWorkspace } from "@/lib/hooks/use-workspace";
import { CommandMenu } from "./command-menu";
import { MobileNav } from "./mobile-nav";

const LABELS: Record<string, string> = {
  ask: "Ask",
  contexts: "Contexts",
  inbox: "Inbox",
  knowledge: "Knowledge",
  data: "Data & glossary",
  runs: "Run history",
  settings: "Configuration",
  admin: "Admin",
  audit: "Access & audit",
  assemble: "Assembly",
};

function crumbs(
  path: string,
  contexts: ReturnType<typeof useWorkspace>["contexts"],
  kps: ReturnType<typeof useWorkspace>["kps"],
) {
  const parts = path.split("/").filter(Boolean);
  return parts.map((p, i) => {
    // Nested "runs" has no index page of its own; send it to Run history.
    const href =
      p === "runs" && i > 0 ? "/runs" : "/" + parts.slice(0, i + 1).join("/");
    const label =
      LABELS[p] ??
      contexts.find((d) => d.id === p)?.name ??
      kps.find((k) => k.id === p)?.name ??
      p;
    return { href, label };
  });
}

export function Topbar() {
  const { contexts, kps, dataProducts, employees, user } = useWorkspace();
  const path = usePathname();
  const { engineerView, setEngineerView, previewAs, setPreviewAs } = useUi();
  const c = crumbs(path, contexts, kps)
    .map((crumb) => ({
      ...crumb,
      label:
        dataProducts.find((product) => crumb.href.endsWith(`/${product.id}`))
          ?.name ??
        (crumb.href.match(/\/runs\/[^/]+$/) ? "Saved run" : crumb.label),
    }))
    .filter((crumb) => !crumb.href.endsWith("/products"));
  return (
    <div className="sticky top-0 z-20">
      <div className="flex h-14 items-center justify-between gap-2 border-b border-line bg-canvas/90 px-4 backdrop-blur sm:gap-4 sm:px-6">
        <div className="flex min-w-0 flex-1 items-center gap-2">
          <MobileNav />
          <nav aria-label="Breadcrumb" className="min-w-0">
            <ol className="flex items-center gap-1.5 text-[13px]">
              {c.map((x, i) => (
                <li
                  key={x.href}
                  className={`min-w-0 items-center gap-1.5 ${i < c.length - 1 ? "hidden sm:flex" : "flex"}`}
                >
                  {i > 0 && (
                    <span className="hidden text-ink-2 sm:inline" aria-hidden>
                      /
                    </span>
                  )}
                  {i === c.length - 1 ? (
                    <span
                      className="truncate font-medium text-ink"
                      aria-current="page"
                      title={x.label}
                    >
                      {x.label}
                    </span>
                  ) : (
                    <Link
                      href={x.href}
                      className="truncate text-ink-2 hover:text-ink"
                    >
                      {x.label}
                    </Link>
                  )}
                </li>
              ))}
            </ol>
          </nav>
        </div>
        <div className="flex shrink-0 items-center gap-2 sm:gap-3">
          <CommandMenu />
          <KpSyncBadge enabled={user.roles.includes("admin")} />
          <span className="hidden items-center gap-1.5 whitespace-nowrap rounded-md border border-line bg-surface px-2 py-1 text-xs text-ink-2 sm:inline-flex">
            <span className="size-1.5 rounded-full bg-ink-2" aria-hidden />
            {process.env.NEXT_PUBLIC_MOCKS === "on"
              ? "Mock fixture mode"
              : "Local synthetic data"}
          </span>
          <label className="flex items-center gap-2 text-[13px] text-ink-2">
            <Switch
              checked={engineerView}
              onCheckedChange={setEngineerView}
              label="Engineer view"
            />
            <span className="hidden sm:inline">Engineer view</span>
          </label>
          <HelpDialog />
        </div>
      </div>
      {previewAs && (
        <div
          role="status"
          className="flex items-center justify-between bg-warn-wash px-4 py-2 text-sm"
        >
          <span>
            Previewing as{" "}
            {employees.find((person) => person.id === previewAs)?.name ??
              "the selected person"}
            . Server permissions apply.
          </span>
          <button className="underline" onClick={() => setPreviewAs(null)}>
            Stop previewing
          </button>
        </div>
      )}
    </div>
  );
}
