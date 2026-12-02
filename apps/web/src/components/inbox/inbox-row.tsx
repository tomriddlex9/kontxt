"use client";
import Link from "next/link";
import type { InboxItem } from "@/lib/contracts/models";
import { Button } from "@/components/ui/button";
export function InboxRow({
  item: i,
  pending = false,
  onDone,
  onResolve,
}: {
  item: InboxItem;
  pending?: boolean;
  onDone?: () => void;
  onResolve?: (reason: string) => void;
}) {
  const group = i.group;
  return (
    <li className="flex flex-wrap items-center justify-between gap-3 p-4">
      <div>
        <p className="text-sm font-medium">{i.title}</p>
        <p className="text-sm text-ink-2">{i.reason}</p>
        <p className="mt-1 text-xs text-ink-2">{i.at}</p>
      </div>
      <div className="flex flex-wrap gap-2">
        {i.kind === "feedback" && group !== "done" && (
          <form
            className="flex gap-2"
            onSubmit={(event) => {
              event.preventDefault();
              const form = new FormData(event.currentTarget);
              onResolve?.(String(form.get("reason")));
            }}
          >
            <input
              className="rounded border border-line p-2 text-xs"
              name="reason"
              aria-label={`Resolution for ${i.title}`}
              placeholder="What changed or why is the answer correct?"
              required
            />
            <Button size="sm" type="submit" disabled={pending}>
              Resolve feedback
            </Button>
          </form>
        )}

        {group === "needs" && (
          <Button size="sm" disabled={pending} onClick={() => onDone?.()}>
            Done
          </Button>
        )}
        <Button asChild size="sm">
          <Link href={i.href}>{i.action}</Link>
        </Button>
      </div>
    </li>
  );
}
