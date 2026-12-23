// The handoff's paintings as web-sized WebP (see scripts/make-art.mjs). Static imports give each
// image its width and height, so nothing shifts as it loads, and put the files under /_next/static,
// which the login page can reach before anyone is signed in.
import dish1 from "./dish-1.webp";
import dish2 from "./dish-2.webp";
import dish3 from "./dish-3.webp";
import dish4 from "./dish-4.webp";
import dish5 from "./dish-5.webp";
import dish6 from "./dish-6.webp";
import dish7 from "./dish-7.webp";
import dish8 from "./dish-8.webp";
import dish9 from "./dish-9.webp";
import dish10 from "./dish-10.webp";
import scene11 from "./scene-11.webp";
import scene12 from "./scene-12.webp";
import scene13 from "./scene-13.webp";
import scene14 from "./scene-14.webp";
import shoppingBasket from "./shopping-basket.webp";

/** Dish paintings by the handoff's number. */
export const DISH_PAINTINGS = {
  1: dish1,
  2: dish2,
  3: dish3,
  4: dish4,
  5: dish5,
  6: dish6,
  7: dish7,
  8: dish8,
  9: dish9,
  10: dish10,
} as const;
export type DishNumber = keyof typeof DISH_PAINTINGS;

export const SCENE_PAINTINGS = { 11: scene11, 12: scene12, 13: scene13, 14: scene14 } as const;
export type SceneId = keyof typeof SCENE_PAINTINGS;

/** The basket at the top of the Shopping List. */
export const BASKET_PAINTING = shoppingBasket;

/** The four table scenes, in the order the handoff lists them. */
export const SCENES: readonly { id: SceneId; name: string }[] = [
  { id: 11, name: "Candlelight" },
  { id: 12, name: "Blue china" },
  { id: 13, name: "Garden flowers" },
  { id: 14, name: "Striped linen" },
];
