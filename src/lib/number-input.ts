/**
 * Reading a number a person typed, after the design guide's "Validation": trim it, accept a decimal
 * point or one decimal comma, and refuse mixed separators, negatives and anything that is not a
 * finite number. "1,000" is refused too: it could mean a thousand or one. The text is never changed;
 * only the answer says what was meant.
 */
export type NumberRead = { value: number } | { error: string };

export interface NumberRules {
  /** What is being asked for, for the message: "an amount", "the weight in grams". */
  what: string;
  min?: number;
  max?: number;
  /** Whether zero is a good answer. Left out, it is not. */
  allowZero?: boolean;
  /** A whole number only. */
  whole?: boolean;
}

/** One decimal separator, either `.` or `,`, with digits either side of it (a leading `.5` is fine). */
const PLAIN = /^(\d+([.,]\d*)?|[.,]\d+)$/;

/** One comma with exactly three digits after it, as thousands are written. Nobody starts those with 0. */
const GROUPED = /^[1-9]\d{0,2},\d{3}$/;

export function readNumber(text: string, rules: NumberRules): NumberRead {
  const typed = text.trim();
  if (!typed) return { error: `Enter ${rules.what}.` };
  if (typed.startsWith("-") || typed.startsWith("−")) return { error: `${capital(rules.what)} can't be negative.` };
  if (GROUPED.test(typed)) return { error: grouped(typed, rules.whole) };
  const notANumber = rules.whole
    ? `Enter ${rules.what} as a whole number, such as 2 or 30.`
    : `Enter ${rules.what} as a number, such as 2 or 1.5.`;
  if (/[.,].*[.,]/.test(typed)) {
    return { error: rules.whole ? notANumber : `Use one decimal point or one comma in ${rules.what}, such as 1.5 or 1,5.` };
  }
  if (!PLAIN.test(typed)) return { error: notANumber };
  const value = Number(typed.replace(",", "."));
  if (!Number.isFinite(value)) return { error: notANumber };
  if (rules.whole && !Number.isInteger(value)) return { error: `Enter ${rules.what} as a whole number.` };
  if (value === 0 && !rules.allowZero) return { error: `${capital(rules.what)} must be above zero.` };
  if (rules.min !== undefined && value < rules.min) return { error: `${capital(rules.what)} must be at least ${rules.min}.` };
  if (rules.max !== undefined && value > rules.max) return { error: `${capital(rules.what)} can be at most ${rules.max}.` };
  return { value };
}

/** Says how to write it either way round: without the comma, or with a point. */
function grouped(typed: string, whole?: boolean): string {
  const plain = `Write ${typed.replace(",", "")} without the comma`;
  if (whole) return `${plain}.`;
  const decimal = Number(typed.replace(",", "."));
  return `${plain}, or ${Number.isInteger(decimal) ? 1.5 : decimal} with a point.`;
}

const capital = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);
