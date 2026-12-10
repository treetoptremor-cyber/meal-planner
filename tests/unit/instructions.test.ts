import { describe, expect, it } from "vitest";
import { ingredientText, isListedIngredient } from "@/lib/adapters/fetcher/ingredient-text";
import { countDirections, stripInstructions } from "@/lib/adapters/fetcher/instructions";
import { sanitizePage } from "@/lib/adapters/fetcher/sanitize";

describe("stripInstructions", () => {
  it("keeps ingredients and details", () => {
    const text = ["Ingredients", "1 lb ground turkey", "1 cup chopped onion", "Cook time: 20 minutes", "Cream cheese"];
    expect(stripInstructions(text.join("\n"))).toBe(text.join("\n"));
  });

  it("removes instruction sections, steps and directions in prose", () => {
    const result = stripInstructions(
      [
        "A cozy soup. Preheat the oven to 400 degrees. It freezes well.",
        "1. Heat the oil.",
        "Step 2: Pour in the stock.",
        "Then simmer for 20 minutes.",
        "You should leave it to cook for about 15 minutes.",
        "Method:",
        "Gently marry the flavours.",
        "Notes",
        "Good with bread.",
      ].join("\n"),
    );
    expect(result).toBe("A cozy soup. It freezes well.\nNotes\nGood with bread.");
  });
});

// Wording that no verb or heading list here knows about.
const STEPS = [
  "Julienne the carrots.",
  "Caramelise the shallots slowly.",
  "You'll want to blanch the beans.",
  "Carefully lower each dumpling in.",
  "Into the oven it goes.",
  "Give everything a good stir.",
  "Deglaze with a glug of wine!",
  "In go the onions",
  "2 hours later, lift the lid.",
  "1 Blanch the beans in salted water",
];
const items = (lines: string[]) => lines.map((line) => `<li>${line}</li>`).join("");
const LIST = `<h2>Ingredients</h2><ul>${items(["2 carrots", "Sea salt"])}</ul>`;
const LAYOUTS: Record<string, string> = {
  paragraphs: LIST + STEPS.map((step) => `<p>${step}</p>`).join(""),
  "the ingredient list itself": `<h2>Ingredients</h2><ul>${items(["2 carrots", ...STEPS])}</ul>`,
  "an unknown heading": `${LIST}<h2>Let's go</h2><ul>${items(STEPS)}</ul>`,
  "no headings": `<ul>${items(STEPS)}</ul><p>2 carrots</p>`,
  "line breaks": `${LIST}<p>${STEPS.join("<br>")}</p>`,
  "one paragraph": `${LIST}<p>${STEPS.join(" ")}</p>`,
};

describe("text from a page without recipe data", () => {
  const read = (body: string) => sanitizePage("https://x.example.com/", "https://x.example.com/", `<body>${body}</body>`);

  it.each(Object.entries(LAYOUTS))("keeps the ingredients and no steps: %s", (_, body) => {
    const { text } = read(body);
    expect(text).toContain("2 carrots");
    for (const step of STEPS) expect(text).not.toContain(step.replace(/^1 /, "").slice(0, 14));
  });

  it("keeps sub-lists and details", () => {
    const page = read(
      `<p>My nan made this.</p><p>Serves 4</p><p>Prep time: 20 min</p><h3>Ingredients</h3><h4>For the broth</h4>
       <ul><li>▢ 2 cups stock</li><li>Salt</li></ul><h4>Garnish</h4><ul><li>Pesto</li><li>Oil for the pan</li></ul>
       <h3>Directions</h3><p>x y z</p>`,
    );
    expect(page.text).toBe("Serves 4\nPrep time: 20 min\nIngredients\n2 cups stock\nSalt\nPesto\nOil for the pan");
    expect(page.partial).toBe(false);
  });

  it("says when the list may not be whole", () => {
    expect(ingredientText("2 eggs\n1 cup oats").partial).toBe(true);
    expect(ingredientText("Ingredients\n2 eggs\nA splash of whatever you like best.").partial).toBe(true);
    expect(ingredientText("Ingredients\n2 eggs\n1 cup oats").partial).toBe(false);
  });
});

describe("lines from a page's own ingredient list", () => {
  it.each([
    "1 (14.5 ounce) can diced tomatoes, undrained",
    "2 Tbsp. Dijon mustard",
    "Salt and pepper to taste.",
    "Juice of the lemon",
    "Olive oil, for frying",
    "Roast beef",
  ])("keeps %s", (line) => expect(isListedIngredient(line)).toBe(true));

  it.each(STEPS)("refuses %s", (step) => expect(isListedIngredient(step)).toBe(false));
});

describe("notes", () => {
  it("everyday notes don't count as directions", () => {
    expect(countDirections("Make again soon. Use less chili. Enjoy!")).toBe(0);
    expect(countDirections("Love this method. Ask mum for directions.")).toBe(0);
  });
});
