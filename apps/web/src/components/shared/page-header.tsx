import { cn } from "@/lib/utils";

export function PageHeader({
  title,
  description,
  actions,
  meta,
  className,
}: {
  title: React.ReactNode;
  description?: React.ReactNode;
  actions?: React.ReactNode;
  meta?: React.ReactNode;
  className?: string;
}) {
  return (
    <header
      className={cn(
        "flex flex-wrap items-start justify-between gap-4 pb-6",
        className,
      )}
    >
      <div className="min-w-0 max-w-2xl">
        <h1 className="break-words text-2xl leading-8 font-semibold text-ink">
          {title}
        </h1>
        {description && (
          <p className="mt-1 max-w-[72ch] text-sm leading-[21px] text-ink-2">
            {description}
          </p>
        )}
        {meta && (
          <div className="mt-3 flex flex-wrap items-center gap-2">{meta}</div>
        )}
      </div>
      {actions && (
        <div className="flex max-w-full flex-wrap items-center gap-2 sm:pt-1">
          {actions}
        </div>
      )}
    </header>
  );
}
