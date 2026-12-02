export function ScreenSkeleton({
  kind = "catalog",
  label = "page",
}: {
  kind?: "catalog" | "detail" | "assembly" | "run" | "table";
  label?: string;
}) {
  return (
    <section
      role="status"
      aria-label={`Loading ${label}`}
      className="space-y-5 animate-pulse"
    >
      <span className="sr-only">Loading {label}</span>
      <div className="h-8 w-48 rounded bg-sunken" />
      <div className="h-4 w-2/3 rounded bg-sunken" />
      {kind === "assembly" && (
        <div className="grid grid-cols-3 gap-1 sm:grid-cols-6">
          {Array.from({ length: 6 }, (_, index) => (
            <div key={index} className="h-14 rounded bg-sunken" />
          ))}
        </div>
      )}
      {kind === "catalog" ? (
        <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
          {Array.from({ length: 4 }, (_, index) => (
            <div key={index} className="h-24 rounded-lg bg-sunken" />
          ))}
        </div>
      ) : kind === "table" ? (
        <div className="space-y-2 rounded-lg border border-line p-4">
          {Array.from({ length: 6 }, (_, index) => (
            <div key={index} className="h-10 rounded bg-sunken" />
          ))}
        </div>
      ) : (
        <div
          className={
            kind === "run"
              ? "space-y-5"
              : "grid grid-cols-1 gap-5 xl:grid-cols-[minmax(0,1fr)_300px]"
          }
        >
          <div className="h-80 rounded-lg bg-sunken" />
          <div className="h-52 rounded-lg bg-sunken" />
        </div>
      )}
    </section>
  );
}
