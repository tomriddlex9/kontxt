"use client";
import Link from "next/link";
import type { InboxItem } from "@/lib/contracts/models";
import { Button } from "@/components/ui/button";
import {
  Bell,
  BookOpen,
  CircleHelp,
  Clock,
  KeyRound,
  MessageSquare,
  ShieldCheck,
  Sparkles,
} from "lucide-react";
import { formatDateTime } from "@/lib/format";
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
  const Icon =
    {
      review: ShieldCheck,
      policy_changed: BookOpen,
      cant_decide: CircleHelp,
      access: KeyRound,
      approval: ShieldCheck,
      expiring: Clock,
      feedback: MessageSquare,
      suggested: Sparkles,
    }[i.kind] ?? Bell;
  return (
    <li className="flex flex-wrap items-start justify-between gap-4 p-4 hover:bg-surface">
      <div className="flex min-w-0 flex-1 basis-80 gap-3">
        <span className="mt-0.5 grid size-8 shrink-0 place-items-center rounded-md border border-line bg-surface text-ink-2">
          <Icon className="size-4" aria-hidden />
        </span>
        <div className="min-w-0">
          <p className="text-sm font-medium">{i.title}</p>
          <p className="mt-1 break-words text-[13px] leading-5 text-ink-2">
            {i.reason}
          </p>
          <time
            dateTime={i.at}
            title={i.at}
            className="mt-2 block text-xs text-ink-2"
          >
            {formatDateTime(i.at)}
          </time>
        </div>
      </div>
      <div className="flex max-w-full flex-wrap items-center gap-2 sm:pt-1">
        {i.kind === "feedback" && group !== "done" && (
          <form
            className="flex min-w-0 max-w-full flex-wrap gap-2"
            onSubmit={(event) => {
              event.preventDefault();
              const form = new FormData(event.currentTarget);
              onResolve?.(String(form.get("reason")));
            }}
          >
            <input
              className="min-w-0 flex-1 rounded-md border border-line bg-raised p-2 text-xs"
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
          <Button
            size="sm"
            variant="ghost"
            disabled={pending}
            onClick={() => onDone?.()}
          >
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
