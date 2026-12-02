export function Sparkline({
  values,
  width = 88,
  height = 24,
  label,
}: {
  values: number[];
  width?: number;
  height?: number;
  label?: string;
}) {
  const max = Math.max(...values, 1);
  if (!values.some(Boolean))
    return <span className="text-xs text-ink-2">No answers yet</span>;
  const pts = values
    .map(
      (v, i) =>
        `${((i / (values.length - 1)) * (width - 2) + 1).toFixed(1)},${(height - 2 - (v / max) * (height - 4)).toFixed(1)}`,
    )
    .join(" ");
  return (
    <svg
      width={width}
      height={height}
      viewBox={`0 0 ${width} ${height}`}
      role="img"
      aria-label={label ?? `Answers per day: ${values.join(", ")}`}
    >
      <polyline
        points={pts}
        fill="none"
        stroke="var(--color-brand-strong)"
        strokeWidth="1.5"
        strokeLinejoin="round"
        strokeLinecap="round"
      />
    </svg>
  );
}
