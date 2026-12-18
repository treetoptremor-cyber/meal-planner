import { INTAKE_LIMITS } from "@/lib/intake/types";

const STEP = 0.5;

/** Half a serving at a time. From none, one tap is a whole serving. */
export function Servings({
  value,
  whose,
  allowNone,
  disabled,
  onChange,
}: {
  value: number;
  /** Whose servings, or of what, for the button labels. */
  whose: string;
  /** Whether it can go down to none. */
  allowNone: boolean;
  disabled: boolean;
  onChange: (next: number) => void;
}) {
  const fewer = Math.max(0, Math.round((value - STEP) * 100) / 100);
  const more = value ? Math.min(INTAKE_LIMITS.maxServings, Math.round((value + STEP) * 100) / 100) : 1;
  return (
    <div className="counter shrink-0">
      <button
        type="button"
        aria-label={`Fewer servings for ${whose}`}
        disabled={disabled || value === 0 || (!allowNone && fewer < INTAKE_LIMITS.minServings)}
        onClick={() => onChange(fewer)}
      >
        −
      </button>
      <span className="min-w-10 text-center" data-testid="servings">
        {value}
      </span>
      <button
        type="button"
        aria-label={`More servings for ${whose}`}
        disabled={disabled || value >= INTAKE_LIMITS.maxServings}
        onClick={() => onChange(more)}
      >
        +
      </button>
    </div>
  );
}
