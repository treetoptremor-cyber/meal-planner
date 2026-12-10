// Verifier (phase 4, recheck after fix round 1). The fix keeps only ingredient-shaped lines
// from page text and video descriptions. These tests use realistic layouts written for this
// test (not copied from any site) to check that (a) the Done-when cards still come out right
// and (b) no step text is stored.
import { sql } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { mockAi } from "@/lib/adapters/ai";
import { callCounters, resetCallCounters } from "@/lib/adapters/counter";
import { PAGE_FIXTURES } from "@/lib/adapters/fetcher/fixtures";
import { ingredientText } from "@/lib/adapters/fetcher/ingredient-text";
import { sanitizePage } from "@/lib/adapters/fetcher/sanitize";
import { liveDataApiTransport } from "@/lib/adapters/youtube/live";
import { getDb } from "@/lib/db";
import { aiCalls, apiCache, ingredientFoods, libraryCards } from "@/lib/db/schema";
import { addLinks, getLibraryState } from "@/lib/library/store";

beforeEach(async () => {
  vi.unstubAllEnvs();
  resetCallCounters();
  mockAi.reset();
  const db = await getDb();
  for (const table of [apiCache, aiCalls, ingredientFoods, libraryCards]) await db.delete(table);
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

async function wholeDatabase(): Promise<string> {
  const db = await getDb();
  const tables = (await db.execute(
    sql`select table_name from information_schema.tables where table_schema = 'public'`,
  )) as unknown as { rows: { table_name: string }[] };
  const dump: unknown[] = [];
  for (const { table_name } of tables.rows) dump.push(table_name, await db.execute(sql.raw(`select * from "${table_name}"`)));
  return JSON.stringify(dump);
}

const V = "https://verifier-fix1.example.com";
const read = (body: string) => sanitizePage(`${V}/x`, `${V}/x`, `<!doctype html><html><body>${body}</body></html>`);

// ---------- A typical food blog without recipe data ----------
const BLOG_INGREDIENTS = [
  "1 tbsp olive oil",
  "1 onion, finely chopped",
  "2 cloves garlic, minced",
  "1 lb ground beef",
  "1 can (14 oz) crushed tomatoes",
  "½ cup beef broth (low sodium is best)",
  "1 tsp dried oregano",
  "Pinch of red pepper flakes",
  "Salt and freshly ground black pepper, to taste",
  "Fresh basil, to serve",
];
const BLOG_STEPS = [
  "Heat the oil in a large skillet over medium heat.",
  "Soften the onion for 5 minutes, then stir in the garlic.",
  "Brown the beef, breaking it up with a spoon.",
  "Pour in the tomatoes and broth and simmer for 20 minutes.",
  "Season to taste and scatter over the basil.",
];
const li = (lines: string[]) => lines.map((line) => `<li>${line}</li>`).join("");
const BLOG = `<header><nav><a href="/">Home</a></nav></header><article>
<h1>Easy Weeknight Beef Ragu</h1>
<p>Posted on March 3 · 12 comments</p>
<p>This is the ragu I make when the week gets away from me. It is rich, quick and kid approved.</p>
<h2>Why you'll love it</h2><ul>${li(["Ready in 30 minutes", "Uses pantry staples", "Freezes beautifully"])}</ul>
<h2>Good to know</h2><p>Ground beef: an 85/15 blend gives the best flavor. Crushed tomatoes: any brand works.</p>
<h2>How to make beef ragu</h2>${BLOG_STEPS.map((s) => `<p>${s}</p>`).join("")}
<div class="recipe-card"><h2>Easy Weeknight Beef Ragu</h2>
<div><span>Prep Time</span> <span>10 mins</span></div><div><span>Cook Time</span> <span>25 mins</span></div>
<div><span>Servings</span> <span>4</span></div><div><span>Cuisine:</span> <span>Italian</span></div>
<h3>Ingredients</h3><ul>${li(BLOG_INGREDIENTS)}</ul>
<h3>Instructions</h3><ol>${li(BLOG_STEPS)}</ol>
<h3>Notes</h3><p>Store leftovers in the fridge for up to 3 days. ${BLOG_STEPS[4]}</p>
<h3>Nutrition</h3><p>Calories: 420kcal | Protein: 28g</p></div>
<section class="comments"><p>Made this twice, so good!</p><p>2 cups spinach stirred in at the end worked great</p></section>
</article><footer>© Fixture Blog</footer>`;

describe("realistic blog page without recipe data", () => {
  it("keeps every ingredient line (incl. an 8-word 'Salt and ... to taste' line and the line after it) and no step", () => {
    const { text } = read(BLOG);
    for (const line of BLOG_INGREDIENTS) expect(text, line).toContain(line);
    for (const step of BLOG_STEPS) expect(text, step).not.toContain(step.slice(0, 18));
  });

  it("becomes a card through 1 AI call; no step text in the database or the prompt", async () => {
    const url = `${V}/beef-ragu`;
    PAGE_FIXTURES[url] = () => `<!doctype html><html><head><title>Easy Weeknight Beef Ragu</title></head><body>${BLOG}</body></html>`;
    await addLinks(url);
    expect(callCounters.ai.count()).toBe(1);
    const card = (await getLibraryState()).cards.find((c) => c.sourceUrl === url)!;
    expect(card.readProblem).toBeNull();
    expect(card.ingredients.map((i) => i.name)).toContain("ground beef");
    const stored = await wholeDatabase();
    const prompt = mockAi.prompts.at(-1)!.input;
    for (const step of BLOG_STEPS) {
      expect(stored, step).not.toContain(step.slice(0, 18));
      expect(prompt, step).not.toContain(step.slice(0, 18));
    }
  });
});

// ---------- Other common layouts ----------
const LAYOUT_STEPS = ["Toss the cauliflower with the oil and spices.", "Roast for 25 minutes until golden.", "Drizzle with the yogurt sauce."];
const LAYOUT_INGREDIENTS = ["1 head cauliflower", "2 tbsp olive oil", "1 tsp smoked paprika", "½ cup plain yogurt"];
const LAYOUTS: Record<string, string> = {
  "strong labels and <br> lines": `<p><strong>Ingredients</strong><br>${LAYOUT_INGREDIENTS.join("<br>")}</p><p><strong>Method</strong><br>${LAYOUT_STEPS.join("<br>")}</p>`,
  "plugin card with spans": `<div class="tasty-recipes"><h3>Ingredients</h3><ul>${LAYOUT_INGREDIENTS.map((l) => {
    const [qty, ...rest] = l.split(" ");
    return `<li><span class="amount">${qty}</span> <span class="name">${rest.join(" ")}</span></li>`;
  }).join("")}</ul><div class="tasty-recipes-instructions"><h3>Instructions</h3><ol>${li(LAYOUT_STEPS)}</ol></div></div>`,
  "table of ingredients": `<h2>Ingredients</h2><table>${LAYOUT_INGREDIENTS.map((l) => `<tr><td>${l.split(" ").slice(0, 2).join(" ")}</td><td>${l.split(" ").slice(2).join(" ")}</td></tr>`).join("")}</table><h2>Directions</h2>${LAYOUT_STEPS.map((s) => `<p>${s}</p>`).join("")}`,
  "unrecognised step heading": `<h2>Ingredients</h2><ul>${li(LAYOUT_INGREDIENTS)}</ul><h2>Let's cook!</h2><ul>${li(LAYOUT_STEPS)}</ul>`,
};
describe("other common blog layouts", () => {
  it.each(Object.entries(LAYOUTS))("%s: ingredients kept, steps dropped", (_, body) => {
    const { text } = read(body);
    for (const line of LAYOUT_INGREDIENTS) expect(text.replace(/\s+/g, " "), line).toContain(line);
    for (const step of LAYOUT_STEPS) expect(text, step).not.toContain(step.slice(0, 16));
  });
});

// ---------- YouTube descriptions (what the Data API transports cache) ----------
const VIDEO_INGREDIENTS = ["200g wheat noodles", "3 cloves garlic", "2 spring onions", "1 tbsp chili flakes", "3 tbsp neutral oil", "2 tbsp soy sauce"];
const DESCRIPTIONS: Record<string, { text: string; steps: string[] }> = {
  "ingredients, METHOD, socials": {
    text: `Crispy chili oil noodles in 15 minutes!\n\nSubscribe: https://youtube.com/@fixture\nInstagram: @fixturekitchen\n\nINGREDIENTS\n${VIDEO_INGREDIENTS.join("\n")}\n\nMETHOD\n1. Boil noodles 3-4 mins, drain\n2. Pile garlic, scallion and chili on top\n3. Heat oil till smoking, pour over\n4. Add soy, toss and serve\n\n#noodles #chilioil`,
    steps: ["Boil noodles", "Pile garlic", "Heat oil till", "Add soy, toss"],
  },
  "ingredients then chapter timestamps": {
    text: `INGREDIENTS\n${VIDEO_INGREDIENTS.join("\n")}\n\n0:00 Intro\n0:20 Pile aromatics on noodles\n1:05 Pour hot oil over aromatics\n2:10 Toss noodles with soy\n3:00 Taste test`,
    steps: ["Pile aromatics on noodles", "Pour hot oil over aromatics", "Toss noodles with soy"],
  },
  "chapters listed first": {
    text: `Chapters:\n00:00 Intro\n00:45 Smash garlic and slice onions\n02:30 Fry aromatics in oil\n04:15 Toss noodles with sauce\n\nYou'll need:\n${VIDEO_INGREDIENTS.join("\n")}`,
    steps: ["Smash garlic and slice onions", "Fry aromatics in oil", "Toss noodles with sauce"],
  },
  "terse unnumbered steps right after the list": {
    text: `Ingredients:\n${VIDEO_INGREDIENTS.join("\n")}\n\nSizzle garlic in oil\nPour over noodles\nToss with soy\n\nFollow for more!`,
    steps: ["Sizzle garlic in oil", "Pour over noodles", "Toss with soy"],
  },
};
describe("realistic YouTube descriptions", () => {
  it.each(Object.entries(DESCRIPTIONS))("%s: ingredients kept, no step text", (_, { text: description, steps }) => {
    const { text } = ingredientText(description);
    for (const line of VIDEO_INGREDIENTS) expect(text, line).toContain(line);
    const leaked = steps.filter((step) => text.includes(step));
    expect(leaked).toEqual([]);
  });

  it("the live Data API transport caches only the filtered lines (fetch stubbed, no network)", async () => {
    const { text: description } = DESCRIPTIONS["ingredients then chapter timestamps"];
    vi.stubGlobal("fetch", async () =>
      new Response(JSON.stringify({ items: [{ id: "vidFix1abc", snippet: { title: "Chili Oil Noodles", channelTitle: "Fixture", description } }] })),
    );
    const [video] = await liveDataApiTransport("not-a-key")(["vidFix1abc"]);
    expect(video!.description).toContain("200g wheat noodles");
    expect(video!.description).not.toContain("Pour hot oil over aromatics");
  });
});
