// Search and filters for the library list. Runs in the browser, so no calls are made.
import { isExtraCourse, type Course, type LibraryCard, type MealType, type SourceType } from "./types";

export interface CardFilter {
  search: string;
  meal: MealType | "";
  cuisine: string;
  source: SourceType | "";
  maxMinutes: number | null;
  /** Meals, all the extras, or one kind of extra. */
  kind: Course | "extras" | "";
  /** Only the cards on the Check these list. */
  check: boolean;
}

export const NO_FILTER: CardFilter = { search: "", meal: "", cuisine: "", source: "", maxMinutes: null, kind: "", check: false };

const plain = (text: string) => text.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

/** Every search word must appear somewhere on the card. */
export function filterCards(cards: readonly LibraryCard[], filter: CardFilter): LibraryCard[] {
  const words = plain(filter.search).split(/\s+/).filter(Boolean);
  const cuisine = plain(filter.cuisine);
  return cards.filter((card) => {
    if (filter.check && !card.check) return false;
    if (filter.kind === "extras" ? !isExtraCourse(card.course) : filter.kind && card.course !== filter.kind) return false;
    if (filter.meal && !card.mealTypes.includes(filter.meal)) return false;
    if (cuisine && plain(card.cuisine ?? "") !== cuisine) return false;
    if (filter.source && card.sourceType !== filter.source) return false;
    // A card with no time can't be said to fit.
    if (filter.maxMinutes && !(card.cookMinutes && card.cookMinutes <= filter.maxMinutes)) return false;
    const text = plain(
      [card.title, card.summary, card.creator, card.cuisine, card.note, card.terms, ...card.tags, ...card.lines]
        .concat(card.ingredients.map((item) => item.name))
        .join("\n"),
    );
    return words.every((word) => text.includes(word));
  });
}
