import type { DishNumber } from "@/art";

// Until the design agent says how a real recipe is matched to a painting, a meal uses the one the
// handoff's Today page shows for its slot, and an extra uses the bread painting.
const PAINTING_FOR_SLOT = { breakfast: 4, lunch: 3, dinner: 10 } as const satisfies Record<string, DishNumber>;
const PAINTING_FOR_EXTRA: DishNumber = 5;

export type PaintingKind = keyof typeof PAINTING_FOR_SLOT | "extra";

export function paintingFor(kind: PaintingKind): DishNumber {
  return kind === "extra" ? PAINTING_FOR_EXTRA : PAINTING_FOR_SLOT[kind];
}
