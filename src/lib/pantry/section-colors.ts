import { CATEGORY_LABELS, type Category } from "./types";

/**
 * The 12 shopping-section colours from the design guide, keyed by the section's name and never by
 * its position, so a list missing the early sections still colours the rest correctly. The same
 * values are CSS variables in globals.css (--section-*).
 */
export const SECTION_COLORS: Record<(typeof CATEGORY_LABELS)[Category], string> = {
  Produce: "#336139",
  "Meat & seafood": "#9b3b2c",
  "Dairy & eggs": "#395574",
  Bakery: "#825e04",
  "Grains & pasta": "#79522d",
  "Cans & jars": "#80414c",
  Frozen: "#2e6275",
  "Spices & seasonings": "#93481e",
  "Oils & condiments": "#596321",
  "Snacks & sweets": "#75486a",
  Drinks: "#236356",
  Other: "#54544c",
};

export const sectionColor = (category: Category): string => SECTION_COLORS[CATEGORY_LABELS[category]];
