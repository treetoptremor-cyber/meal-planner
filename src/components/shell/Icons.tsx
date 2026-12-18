const PATHS = {
  menu: "M2 6h20M2 12h20M2 18h14",
  book: "M12 6C9 3.7 5 3.7 1.8 4.5v15C5 18.7 9 18.7 12 21c3-2.3 7-2.3 10.2-1.5v-15C19 3.7 15 3.7 12 6Zm0 0v15M17 4.2v7l1.7-1.6 1.5 1.6v-7",
  basket: "M2 10h20l-2.5 10H4.5L2 10ZM6 10l4-7m8 7-4-7m-6.5 11 .6 3M12 14v3m4.5-3-.6 3",
  next: "M9 5l7 7-7 7",
  prev: "M15 5l-7 7 7 7",
  down: "M4 8.5l8 8 8-8",
  arrow: "M3 12h18M14 5l7 7-7 7",
  close: "M5 5l14 14M19 5L5 19",
  check: "M4 12.5l5 5L20 6.5",
} as const;

export type IconName = keyof typeof PATHS;

/** Hand-drawn strokes from the handoff. Decorative: the button or link around one carries the name. */
export function Icon({ name, size = 19, className = "" }: { name: IconName; size?: number; className?: string }) {
  return (
    <svg
      aria-hidden="true"
      focusable="false"
      viewBox="0 0 24 24"
      width={size}
      height={size}
      fill="none"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={`shrink-0 ${className}`}
    >
      <path d={PATHS[name]} />
    </svg>
  );
}
