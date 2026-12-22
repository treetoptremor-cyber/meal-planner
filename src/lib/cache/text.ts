// Plain text normalization for names. Shared by server and browser code, so this file must not
// import anything server-only. `normalize.ts` passes these on to the cache keys.

const IRREGULAR: Record<string, string> = {
  leaves: "leaf",
  loaves: "loaf",
  halves: "half",
  cookies: "cookie",
  brownies: "brownie",
  smoothies: "smoothie",
  veggies: "veggie",
  pies: "pie",
  chilies: "chili",
  chillies: "chilli",
  quiches: "quiche",
  brioches: "brioche",
  ganaches: "ganache",
  mousses: "mousse",
  roes: "roe",
};

// Words ending in "s" that are not plurals.
const UNCHANGED = new Set(["molasses", "swiss", "gas", "hummus", "couscous", "asparagus", "schnapps", "watercress"]);

export function singularize(word: string): string {
  if (word.length <= 2 || UNCHANGED.has(word)) return word;
  if (Object.hasOwn(IRREGULAR, word)) return IRREGULAR[word];
  if (/(ss|us|is)$/.test(word)) return word;
  if (word.length > 4 && word.endsWith("ies")) return `${word.slice(0, -3)}y`;
  if (/(oes|ches|shes|xes|sses|zzes)$/.test(word)) return word.slice(0, -2);
  if (word.endsWith("s")) return word.slice(0, -1);
  return word;
}

export function normalizeText(text: string): string {
  return text.normalize("NFKC").toLowerCase().replace(/\s+/g, " ").trim();
}

/** "  Cherry  Tomatoes " -> "cherry tomato". Also usable for `normalized_name` columns. */
export function normalizeIngredientName(name: string): string {
  return normalizeText(name).replace(/\p{L}+/gu, singularize);
}
