export function DomainTag({ children }: { children: React.ReactNode }) {
  return (
    <span className="inline-flex h-5 items-center rounded border border-line bg-surface px-1.5 text-[11px] font-medium text-ink-2">
      {children}
    </span>
  );
}
