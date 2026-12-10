// External text can carry characters the database refuses in JSON (NUL, half of a
// surrogate pair), plus other control characters with no use here. Tabs and line breaks stay.
const UNSTORABLE = /(?![\t\n\r])[\p{Cc}\p{Cs}]/gu;

/** A copy of parsed JSON with those characters removed from every string. */
export function storable(value: unknown): unknown {
  if (typeof value === "string") return value.replace(UNSTORABLE, "");
  if (Array.isArray(value)) return value.map(storable);
  if (value === null || typeof value !== "object") return value;
  return Object.fromEntries(Object.entries(value).map(([key, item]) => [storable(key), storable(item)]));
}
