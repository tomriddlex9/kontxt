"use client";
import { Check, Sparkles } from "lucide-react";
import { Tip } from "@/components/ui/tooltip";
import { Button } from "@/components/ui/button";

/** Marker for anything an agent filled in. Disappears once a person accepts it. */
export function Suggested({
  agent,
  reason,
  accepted,
  onAccept,
}: {
  agent: string;
  reason: string;
  accepted: boolean;
  onAccept?: () => void;
}) {
  if (accepted)
    return (
      <span className="inline-flex items-center gap-1 text-xs text-brand-ink">
        <Check className="size-3.5" />
        Reviewed
      </span>
    );
  return (
    <span className="inline-flex items-center gap-2">
      <Tip
        content={
          <>
            <span className="font-medium">{agent}:</span> {reason}
          </>
        }
      >
        <button className="inline-flex h-6 items-center gap-1 rounded-full border border-info/30 bg-info-wash px-2 text-xs font-medium text-info">
          <Sparkles className="size-3" />
          Suggested
        </button>
      </Tip>
      {onAccept && (
        <Button
          size="sm"
          variant="secondary"
          onMouseDown={(e) => e.preventDefault()}
          onClick={onAccept}
        >
          Accept
        </Button>
      )}
    </span>
  );
}
