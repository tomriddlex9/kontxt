import type { Context } from "@/lib/contracts/models";
import { Badge } from "@/components/ui/badge";
import { formatDate } from "@/lib/format";
export function TrustChips({ context }: { context: Context }) {
  const answers = context.answers7d.reduce((a, b) => a + b, 0);
  return (
    <div className="mt-4 flex flex-wrap gap-2">
      <Badge>
        {context.examples.total
          ? `${context.examples.pass}/${context.examples.total} examples pass`
          : "Examples not run"}
      </Badge>
      <Badge>{context.pins.length} KPs pinned</Badge>
      <Badge>Review by {formatDate(context.reviewBy)}</Badge>
      {answers > 0 && (
        <Badge>
          Can&apos;t decide: {context.cantDecideRate}% of recorded answers
        </Badge>
      )}
    </div>
  );
}
