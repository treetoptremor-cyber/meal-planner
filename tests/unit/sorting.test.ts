// Phase 11: meal types and courses from keywords and categories, and hard rules on unread cards.
import { beforeEach, describe, expect, it } from "vitest";
import { mockAi } from "@/lib/adapters/ai";
import { PAGE_FIXTURES } from "@/lib/adapters/fetcher/fixtures";
import { resetCallCounters, callCounters } from "@/lib/adapters/counter";
import { getDb } from "@/lib/db";
import { apiCache, deletedLinks, libraryCards } from "@/lib/db/schema";
import { newRule, parseRuleInput } from "@/lib/household/rules";
import { sourceFromFields } from "@/lib/library/fields";
import { filterCards, NO_FILTER } from "@/lib/library/filter";
import { cuisineByKeywords, reconcile, saysQuick, sortByKeywords } from "@/lib/library/keywords";
import { normalizeLink } from "@/lib/library/links";
import { minutesOf, timeOf, unreadFields } from "@/lib/library/recipe";
import { saveScript } from "@/lib/library/save-script";
import { addLinks, findCard, getLibraryState, readCardAgain, resolveCheck, updateCard } from "@/lib/library/store";
import { dishFromCard, isSafe } from "@/lib/plan/dish";
import { emptyBook } from "./support/phase11";

const sorted = (...values: string[]) => sortByKeywords(values);
const rulesFor = (text: string) => parseRuleInput(text).map(newRule);

describe("the keyword table", () => {
  it.each([
    [["Main", "Dinner"], ["dinner"], "main"],
    [["Side", "Dinner"], ["dinner"], "side"],
    [["Dinner", "Side", "Main"], ["dinner"], "main"],
    [["Lunch"], ["lunch"], "main"],
    [["Brunch"], ["breakfast"], "main"],
    [["Breakfast"], ["breakfast"], "main"],
    [["Sandwiches"], ["lunch"], "main"],
    [["Salad"], ["lunch", "dinner"], "main"],
    [["Weeknight Meals"], ["dinner"], "main"],
    [["Sheet-Pan Dinners"], ["dinner"], "main"],
    [["One-Pot Meals"], ["dinner"], "main"],
    [["Main Course"], ["dinner"], "main"],
    [["Sauce"], [], "sauce"],
    [["DRESSING"], [], "dressing"],
    [["Salad", "Dressing"], ["lunch", "dinner"], "dressing"],
    [["Starter"], [], "side"],
    [["Appetizers"], [], "side"],
    [["Condiments"], [], "condiment"],
    [["Bread", "Baking"], [], "bread"],
    [["Baking"], [], "baked"],
    [["Dessert"], [], "dessert"],
    [["Snacks"], [], "snack"],
    [["Cocktails"], [], "drink"],
    [["Drink"], [], "drink"],
    [["Lunch / Dinner"], ["lunch", "dinner"], "main"],
    [["healthy", "spring"], [], null],
    [[], [], null],
  ])("%j", (values, mealTypes, course) => {
    expect(sorted(...(values as string[]))).toEqual({ mealTypes, course });
  });

  it("reads hints", () => {
    expect(saysQuick(["30 Minutes or Less"])).toBe(true);
    expect(saysQuick(["Quick"])).toBe(true);
    expect(saysQuick(["Slow"])).toBe(false);
    expect(cuisineByKeywords(["Weeknight", "italian"])).toBe("Italian");
    expect(cuisineByKeywords(["Tex Mex"])).toBe("Tex-Mex");
    expect(cuisineByKeywords(["Weeknight"])).toBeNull();
  });

  it("reads times as files and pages give them", () => {
    expect(["PT45M", "45 minutes", "45", "1 hr 15 min", "1 hour", "2 hours and 5 minutes", "soon"].map(timeOf)).toEqual([
      45, 45, 45, 75, 60, 125, null,
    ]);
    expect(minutesOf("45 minutes")).toBeNull();
  });
});

describe("keywords first, the AI fills the gaps", () => {
  const nothing = { mealTypes: [], course: null };
  it("keeps the keywords where they speak", () => {
    expect(reconcile(sorted("Main", "Dinner"), { mealTypes: ["dinner"], course: "main" }, { unsorted: false })).toEqual({
      mealTypes: ["dinner"],
      course: "main",
      check: null,
    });
  });
  it("lists a disagreement with both answers and changes nothing", () => {
    const result = reconcile(sorted("Main"), { mealTypes: ["dinner"], course: "side" }, { unsorted: false });
    expect(result).toMatchObject({ course: "main", mealTypes: ["dinner"] });
    expect(result.check).toEqual({
      reason: "disagree",
      keywords: { mealTypes: ["dinner"], course: "main" },
      ai: { mealTypes: ["dinner"], course: "side" },
    });
  });
  it("lists meal types that have nothing in common", () => {
    expect(reconcile(sorted("Breakfast"), { mealTypes: ["dinner"], course: "main" }, { unsorted: false }).check?.reason).toBe("disagree");
    expect(reconcile(sorted("Lunch"), { mealTypes: ["lunch", "dinner"], course: null }, { unsorted: false }).check).toBeNull();
  });
  it("lets the AI fill in what was left open", () => {
    expect(reconcile(nothing, { mealTypes: ["lunch"], course: "main" }, { unsorted: false })).toEqual({
      mealTypes: ["lunch"],
      course: "main",
      check: null,
    });
    expect(reconcile(sorted("Side"), { mealTypes: ["dinner"], course: "side" }, { unsorted: false })).toEqual({
      mealTypes: ["dinner"],
      course: "side",
      check: null,
    });
  });
  it("lists a recipe with neither keywords nor a category, and a main with no meal", () => {
    expect(reconcile(nothing, { mealTypes: ["dinner"], course: "main" }, { unsorted: true }).check?.reason).toBe("unsorted");
    expect(reconcile(nothing, nothing, { unsorted: false }).check?.reason).toBe("no-meal-type");
    expect(reconcile(sorted("Dessert"), nothing, { unsorted: false }).check).toBeNull();
  });
});

describe("keywords on their way in", () => {
  const through = (keywords: unknown) => sourceFromFields({ title: "A dish", ingredients: ["1 lemon"], keywords });

  it.each([
    "30 Minutes or Less", "Under 30 Minutes", "30-Minute Meals", "Quick", "One-Pot Meals", "Sheet-Pan Dinners",
    "Weeknight Meals", "Middle Eastern", "Vegetarian", "Vegan", "Gluten-Free", "Dairy-Free", "Nut-Free",
  ])("keeps %s, as a keyword and as a tag", (keyword) => {
    const source = through(keyword);
    expect(source.keywords).toEqual([keyword]);
    expect(unreadFields(source).tags).toContain(keyword.toLowerCase());
  });

  it("sorts by a keyword however far down the list it comes", () => {
    const labels = Array.from({ length: 35 }, (_, index) => `label${index}`);
    const card = unreadFields(through([...labels, "Dessert"].join(", ")));
    expect(card.course).toBe("dessert");
    expect(card.tags).toContain("dessert");
  });

  it("gives 30 minutes for a keyword that says so, when the recipe has no time", () => {
    expect(unreadFields(through("Dinner, Under 30 Minutes")).cookMinutes).toBe(30);
    expect(unreadFields(through("Dinner")).cookMinutes).toBeNull();
  });

  it("still drops directions planted among them", () => {
    expect(through("Dinner, Preheat the oven until golden, Simmer for 10 minutes, Bake the dough for 20 minutes").keywords).toEqual(["Dinner"]);
  });

  it("are sent by the save button, time keywords included and directions left out", () => {
    let opened = "";
    const recipe = {
      "@type": "Recipe",
      name: "Soup",
      recipeIngredient: ["1 lemon"],
      keywords:
        "Dinner, 30 Minutes or Less, Under 30 Minutes, 30-Minute Meals, Stir-Fry, Cook 10 minutes, Bake at 375, " +
        "Preheat the oven, Stir in the herbs, Heat to 400 degrees, Simmer until thick, Then serve",
    };
    const page = {
      title: "Soup",
      querySelector: () => null,
      querySelectorAll: () => [{ textContent: JSON.stringify(recipe) }],
    };
    new Function("document", "location", "getSelection", "open", saveScript("https://app.example.com", "key"))(
      page,
      { href: "https://recipes.example.test/soup" },
      () => "",
      (address: string) => {
        opened = address;
      },
    );
    const sent = JSON.parse(decodeURIComponent(opened.split("#")[1])) as { d: { keywords: string[] } };
    expect(sent.d.keywords).toEqual(["Dinner", "30 Minutes or Less", "Under 30 Minutes", "30-Minute Meals", "Stir-Fry"]);
  });

  it("are all searchable, in a library big enough that older cards are listed short", async () => {
    const db = await getDb();
    await db.delete(libraryCards);
    const tags = [...Array.from({ length: 20 }, (_, index) => `label${index}`), "zanzibar"];
    const [old] = await db
      .insert(libraryCards)
      .values({
        title: "The oldest card", summary: "", sourceType: "import", tags, ingredients: [], mealTypes: [], sourceLines: [], partial: false,
        createdAt: new Date("2020-01-01T00:00:00Z"),
      })
      .returning({ id: libraryCards.id });
    await db.insert(libraryCards).values(
      Array.from({ length: 300 }, (_, index) => ({
        title: `Card ${index}`, summary: "", sourceType: "import" as const, tags: [], ingredients: [], mealTypes: [], sourceLines: [], partial: false,
      })),
    );
    const { cards } = await getLibraryState();
    expect(cards.find((card) => card.id === old.id)).toMatchObject({ slim: true });
    expect(filterCards(cards, { ...NO_FILTER, search: "zanzibar" }).map((card) => card.id)).toEqual([old.id]);
    await db.delete(libraryCards);
  });
});

describe("links", () => {
  it.each([
    ["https://Example.COM/recipes/soup/?utm=1#top", "https://example.com/recipes/soup"],
    ["http://example.com/recipes/soup", "https://example.com/recipes/soup"],
    ["https://example.com/recipes/soup?servings=4", "https://example.com/recipes/soup"],
    ["https://example.com/", "https://example.com"],
    ["https://example.com/?p=123#x", "https://example.com/?p=123"],
    ["https://youtu.be/abcdefgh123?t=4", "https://www.youtube.com/watch?v=abcdefgh123"],
  ])("%s", (link, key) => {
    expect(normalizeLink(link)).toBe(key);
  });
});

const page = (recipe: Record<string, unknown>) => () =>
  `<!doctype html><html><head><title>Test</title><script type="application/ld+json">${JSON.stringify({
    "@context": "https://schema.org",
    "@type": "Recipe",
    ...recipe,
  })}</script></head><body></body></html>`;

describe("cards from pages", () => {
  beforeEach(async () => {
    const db = await getDb();
    await db.delete(libraryCards);
    await db.delete(deletedLinks);
    await db.delete(apiCache);
    mockAi.reset();
    resetCallCounters();
  });
  const add = async (slug: string, recipe: Record<string, unknown>) => {
    const url = `https://sorting.example.com/${slug}`;
    PAGE_FIXTURES[url] = page({ name: slug, recipeYield: "2", recipeIngredient: ["2 cans chickpeas", "1 lemon"], ...recipe });
    await addLinks(url);
    return (await getLibraryState()).cards.find((card) => card.sourceUrl === url)!;
  };

  it("puts a recipe with neither keywords nor a category on Check these", async () => {
    const card = await add("bare", {});
    expect(card.check?.reason).toBe("unsorted");
  });

  it("gives a quick recipe with no time 30 minutes", async () => {
    const card = await add("quick", { keywords: "Quick, Dinner" });
    expect(card).toMatchObject({ cookMinutes: 30, mealTypes: ["dinner"], course: "main", check: null });
  });

  it("makes a side of Side + Dinner and keeps every keyword as a tag", async () => {
    const card = await add("slaw", { keywords: "Side, Dinner, Vegetarian" });
    expect(card).toMatchObject({ course: "side", mealTypes: ["dinner"] });
    expect(card.tags).toEqual(expect.arrayContaining(["side", "dinner", "vegetarian"]));
  });

  it("fills a blank cuisine from a keyword", async () => {
    expect((await add("pasta", { keywords: "Dinner, Italian" })).cuisine).toBe("Italian");
  });

  it("waits for the user when the AI disagrees, then takes their pick", async () => {
    mockAi.queueResponses("library-extract", {
      links: [
        {
          index: 0, is_recipe: true, title: "x", summary: "", servings: 2, complete_list: true, cuisine: null,
          ingredients: [{ name: "chickpeas", qty: 2, unit: "can", grams: 480, query: "chickpeas" }],
          meal_types: ["dinner"], course: "side", tags: [], cook_minutes: null,
        },
      ],
    });
    const card = await add("clash", { keywords: "Main, Dinner" });
    expect(card).toMatchObject({ course: "main", check: { reason: "disagree" } });
    await resolveCheck(card.id, "ai");
    const after = (await getLibraryState()).cards.find((other) => other.id === card.id)!;
    expect(after).toMatchObject({ course: "side", check: null, mealTypes: ["dinner"] });
  });

  it("stores the AI's doesn't keep and packs well verdicts as tags", async () => {
    mockAi.queueResponses("library-extract", {
      links: [
        {
          index: 0, is_recipe: true, title: "x", summary: "", servings: 2, complete_list: true, cuisine: null,
          ingredients: [{ name: "chickpeas", qty: 2, unit: "can", grams: 480, query: "chickpeas" }],
          meal_types: ["dinner"], course: "main", keeps_well: false, packs_well: true, tags: [], cook_minutes: null,
        },
      ],
    });
    const card = await add("fritters", { keywords: "Dinner" });
    expect(card.tags).toEqual(expect.arrayContaining(["doesn't keep", "packs well"]));
  });

  it("says when a site blocks the app", async () => {
    const url = "https://blocked.example.com/miso-noodles";
    expect(await addLinks(url)).toEqual([
      { link: url, status: "unread", message: "This site blocks the app. Open it and use the save button." },
    ]);
  });

  it("recognizes the same recipe under another spelling of its link", async () => {
    const card = await add("lentils", { keywords: "Dinner" });
    expect(await addLinks(`${card.sourceUrl}/?ref=friend#top`)).toEqual([
      { link: `${card.sourceUrl}/?ref=friend#top`, status: "already" },
    ]);
  });

  it("keeps the ingredient lines when the AI fails, and reads them again without fetching", async () => {
    mockAi.queueResponses("library-extract", {}, {});
    const card = await add("unread", { keywords: "Dinner" });
    expect(card).toMatchObject({ state: "unread", lines: ["2 cans chickpeas", "1 lemon"], ingredients: [] });
    resetCallCounters();
    await readCardAgain(card.id);
    expect(callCounters.fetcher.count()).toBe(0);
    expect(callCounters.ai.count()).toBe(1);
    expect((await getLibraryState()).cards.find((other) => other.id === card.id)).toMatchObject({
      state: "read",
      readProblem: null,
      mealTypes: ["dinner"],
    });
  });

  it("keeps the user's edits when an unread card is read", async () => {
    mockAi.queueResponses("library-extract", {}, {});
    const card = await add("edited", { keywords: "Dinner" });
    await updateCard(card.id, {
      title: "Grandma's chickpeas", summary: "", creator: null, cuisine: null, tags: ["family"], cookMinutes: null,
      mealTypes: ["lunch"], note: "", ingredients: [],
    });
    await readCardAgain(card.id);
    expect((await getLibraryState()).cards.find((other) => other.id === card.id)).toMatchObject({
      state: "read",
      title: "Grandma's chickpeas",
      tags: ["family"],
      mealTypes: ["lunch"],
    });
  });
});

describe("hard rules", () => {
  const row = async (sourceLines: string[]) => {
    const db = await getDb();
    const [inserted] = await db
      .insert(libraryCards)
      .values({ title: "A dish", sourceType: "import", ingredients: [], tags: [], mealTypes: ["dinner"], sourceLines, aiRead: false })
      .returning();
    return findCard(inserted.id);
  };

  it("match the whole lines of an unread card", async () => {
    const chicken = dishFromCard(await row(["1½ lb. skinless, boneless chicken thighs", "1 large bunch kale"]));
    expect(isSafe(chicken, rulesFor("vegetarian"), emptyBook)).toBe(false);
    const tahini = dishFromCard(await row(["2 Tbsp. tahini", "1 lemon"]));
    expect(isSafe(tahini, rulesFor("sesame"), emptyBook)).toBe(false);
    const plain = dishFromCard(await row(["1 large bunch kale", "1 lemon"]));
    expect(isSafe(plain, rulesFor("sesame"), emptyBook)).toBe(true);
  });

  it.each([
    ["Nut-Free", "tree nut", "walnuts"],
    ["Vegetarian", "vegetarian", "chicken thighs"],
  ])("are not loosened by a %s keyword", async (keyword, rule, food) => {
    const db = await getDb();
    const [inserted] = await db
      .insert(libraryCards)
      .values({
        title: "A dish", sourceType: "import", tags: [keyword.toLowerCase()], keywords: [keyword], mealTypes: ["dinner"],
        sourceLines: [], ingredients: [{ name: food, qty: 1, unit: "item", grams: 100, query: food }],
      })
      .returning();
    expect(isSafe(dishFromCard(await findCard(inserted.id)), rulesFor(rule), emptyBook)).toBe(false);
  });
});
