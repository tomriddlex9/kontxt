export default function Loading() {
  return (
    <div aria-label="Loading page" className="space-y-4 animate-pulse">
      <div className="h-8 w-48 rounded bg-sunken" />
      <div className="grid grid-cols-2 gap-4">
        {[1, 2, 3, 4].map((i) => (
          <div key={i} className="h-32 rounded-lg bg-sunken" />
        ))}
      </div>
    </div>
  );
}
