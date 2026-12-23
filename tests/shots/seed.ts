// Fixtures of our own for the screenshots: a small recipe library, a pantry, and a planned week.
import { expect, type APIRequestContext } from "@playwright/test";

export interface Recipe {
  title: string;
  url: string;
  ingredients: string[];
  keywords: string;
  category?: string;
  total_time: string;
  yield?: string;
  cuisine?: string;
}

const page = (slug: string) => `https://recipes.example.com/${slug}`;

export const MAIN_RECIPES: Recipe[] = [
  { title: "Pear & honey toast", url: page("pear-honey-toast"), keywords: "Breakfast", total_time: "10 minutes", yield: "2", ingredients: ["2 slices bread", "1 apple", "20 g honey"] },
  { title: "Eggs and toast", url: page("eggs-and-toast"), keywords: "Breakfast", total_time: "10 minutes", yield: "2", ingredients: ["4 eggs", "2 slices bread", "1 tbsp butter"] },
  { title: "Oatmeal with banana", url: page("oatmeal-banana"), keywords: "Breakfast", total_time: "15 minutes", yield: "2", ingredients: ["1 cup oats", "2 bananas", "2 cups milk"] },
  { title: "Radish & herb salad", url: page("radish-herb-salad"), keywords: "Lunch, Salad", total_time: "15 minutes", yield: "2", ingredients: ["160 g radishes", "260 g chickpeas", "20 g spinach", "60 g olive oil"] },
  { title: "Lentil & radish bowl", url: page("lentil-radish-bowl"), keywords: "Lunch", total_time: "15 minutes", yield: "2", ingredients: ["150 g lentils", "100 g carrots", "1 tbsp olive oil"] },
  { title: "Trout en papillote", url: page("trout-en-papillote"), keywords: "Dinner, Main", total_time: "35 minutes", yield: "3", ingredients: ["720 g trout", "2 lemons", "30 g parsley"] },
  { title: "Leek & potato soup", url: page("leek-potato-soup"), keywords: "Dinner, Main", total_time: "40 minutes", yield: "4", ingredients: ["3 onions", "500 g potatoes", "2 tbsp butter"] },
  { title: "Lemon roast chicken", url: page("lemon-roast-chicken"), keywords: "Dinner, Main", total_time: "50 minutes", yield: "4", ingredients: ["600 g chicken thighs", "2 onions", "6 cloves garlic"] },
  { title: "Lentils with chard", url: page("lentils-with-chard"), keywords: "Dinner, Main", total_time: "30 minutes", yield: "3", ingredients: ["300 g lentils", "1 bunch kale", "2 cloves garlic"] },
  { title: "Farro & roasted roots", url: page("farro-roasted-roots"), keywords: "Dinner, Main", total_time: "45 minutes", yield: "3", ingredients: ["200 g rice", "400 g carrots", "300 g potatoes"] },
  { title: "Herb roast with jus", url: page("herb-roast-jus"), keywords: "Dinner, Main", total_time: "25 minutes", yield: "4", ingredients: ["1 kg beef roast", "20 g thyme", "2 cups stock"] },
  { title: "Vegetable stew", url: page("vegetable-stew"), keywords: "Dinner, Main", total_time: "35 minutes", yield: "4", ingredients: ["2 carrots", "2 potatoes", "1 can tomatoes", "1 l stock"] },
];

export const EXTRA_RECIPES: Recipe[] = [
  { title: "Lemony greens", url: page("lemony-greens"), keywords: "Side", total_time: "10 minutes", yield: "2", ingredients: ["120 g baby spinach", "20 g lemon", "1 tbsp olive oil"] },
  { title: "Lemon dressing", url: page("lemon-dressing"), keywords: "Dressing", total_time: "5 minutes", yield: "4", ingredients: ["60 g olive oil", "2 lemons", "1 tsp mustard"] },
  { title: "Seeded focaccia", url: page("seeded-focaccia"), keywords: "Bread", total_time: "120 minutes", yield: "8", ingredients: ["500 g flour", "10 g salt", "3 g yeast"] },
];

export const PANTRY = [
  { name: "Radishes", category: "produce", qty: 140, unit: "g", grams: 140, useBy: null },
  { name: "Chickpeas", category: "canned_jarred", qty: 400, unit: "g", grams: 400, useBy: null },
  { name: "Parsley", category: "produce", qty: 1, unit: "bunch", grams: 40, useBy: null },
  { name: "Lemons", category: "produce", qty: 4, unit: "item", grams: 400, useBy: null },
  { name: "Eggs", category: "dairy_eggs", qty: 6, unit: "item", grams: 300, useBy: null },
  { name: "Sourdough", category: "bakery", qty: 1, unit: "item", grams: 500, useBy: null },
  { name: "Farro", category: "grains_pasta", qty: 500, unit: "g", grams: 500, useBy: null },
  { name: "Lentils", category: "grains_pasta", qty: 500, unit: "g", grams: 500, useBy: null },
  { name: "Carrots", category: "produce", qty: 6, unit: "item", grams: 600, useBy: null },
] as const;

export const STAPLES = [
  { name: "Olive oil", category: "oils_condiments", qty: null, unit: null, grams: null, kind: "staple", status: "low", useBy: null },
  { name: "Cumin", category: "spices", qty: null, unit: null, grams: null, kind: "staple", status: "in", useBy: null },
] as const;

export async function ensureLibrary(request: APIRequestContext) {
  const have = new Set(((await (await request.get("/api/library")).json()).cards as { sourceUrl: string | null }[]).map((card) => card.sourceUrl));
  for (const recipe of [...MAIN_RECIPES, ...EXTRA_RECIPES]) {
    if (have.has(recipe.url)) continue;
    const response = await request.post("/api/save", { data: { d: recipe, confirmed: true } });
    expect(response.ok(), `${recipe.title}: ${await response.text()}`).toBe(true);
  }
}

export async function ensurePantry(request: APIRequestContext) {
  const state = await (await request.get("/api/pantry")).json();
  if (state.items.length) return;
  const items = [
    ...PANTRY.map((item) => ({ ...item, kind: "tracked" as const, status: "in" as const })),
    ...STAPLES,
  ];
  const response = await request.post("/api/pantry", { data: { source: "manual", items } });
  expect(response.ok(), await response.text()).toBe(true);
}

/** The Monday of this week, from the machine's date. */
export function thisMonday(now = new Date()): string {
  const date = new Date(Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()));
  date.setUTCDate(date.getUTCDate() - ((date.getUTCDay() + 6) % 7));
  return date.toISOString().slice(0, 10);
}

export const todayDate = (now = new Date()) => {
  const month = String(now.getMonth() + 1).padStart(2, "0");
  return `${now.getFullYear()}-${month}-${String(now.getDate()).padStart(2, "0")}`;
};

export async function ensurePlan(request: APIRequestContext) {
  const week = thisMonday();
  const state = await (await request.get(`/api/plan?week=${week}`)).json();
  if (state.planned) return state;
  const response = await request.post("/api/plan", { data: { week, today: todayDate() } });
  expect(response.ok(), await response.text()).toBe(true);
  return (await (await request.get(`/api/plan?week=${week}`)).json());
}

/** Plans a batch of the first starter template whose name matches, for the day. Returns its id. */
export async function planBatch(request: APIRequestContext, name: RegExp, week: string, day: string): Promise<number | null> {
  const state = await (await request.get(`/api/prep?week=${week}`)).json();
  const template = state.templates.find((entry: { name: string }) => name.test(entry.name));
  if (!template) return null;
  const existing = state.batches.find((entry: { recipe: { name: string }; status: string }) => entry.recipe.name === template.name && entry.status === "planned");
  if (existing) return existing.id;
  const response = await request.post(`/api/prep/batches?week=${week}`, { data: { recipeId: template.id, scale: 1, day } });
  expect(response.ok(), await response.text()).toBe(true);
  const after = await (await request.get(`/api/prep?week=${week}`)).json();
  return after.batches.find((entry: { recipe: { name: string }; status: string }) => entry.recipe.name === template.name && entry.status === "planned")?.id ?? null;
}

export const addDays = (date: string, days: number) => {
  const next = new Date(`${date}T00:00:00Z`);
  next.setUTCDate(next.getUTCDate() + days);
  return next.toISOString().slice(0, 10);
};
