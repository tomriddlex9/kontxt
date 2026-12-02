/** Context Studio mark: a four-point star in Helio green over a small grid of
 *  connected nodes, standing for KPs being wired to data. */
export function Logo({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 28 28" className={className} aria-hidden>
      <rect width="28" height="28" rx="7" fill="#1b1d26" />
      <path
        d="M14 4.5c.7 4.6 2.4 6.8 9.5 9.5-7.1 2.7-8.8 4.9-9.5 9.5-.7-4.6-2.4-6.8-9.5-9.5 7.1-2.7 8.8-4.9 9.5-9.5Z"
        fill="#34c76f"
      />
    </svg>
  );
}
