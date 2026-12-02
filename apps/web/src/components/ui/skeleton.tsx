/** Adapted from the official shadcn/ui Radix registry (MIT). See README.md for source and API notes. */
import { cn } from "@/lib/utils";

function Skeleton({
  className,
  ...props
}: React.HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      className={cn(
        "animate-pulse motion-reduce:animate-none rounded-md bg-ink/10",
        className,
      )}
      {...props}
    />
  );
}

export { Skeleton };
