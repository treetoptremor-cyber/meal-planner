// Phase 12a: the design tokens and the table-scene rotation.
import { readdirSync, readFileSync, statSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { DISH_PAINTINGS, SCENES } from "@/art";
import { paintingPair, paintingsFor } from "@/lib/art";
import { SECTION_COLORS, sectionColor } from "@/lib/pantry/section-colors";
import { CATEGORIES, CATEGORY_LABELS } from "@/lib/pantry/types";
import { nextRandom } from "@/components/shell/scene";

const css = readFileSync("src/app/globals.css", "utf8");

function luminance(hex: string) {
  const [r, g, b] = [1, 3, 5].map((at) => parseInt(hex.slice(at, at + 2), 16) / 255).map((value) => (value <= 0.03928 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
const contrast = (a: string, b: string) => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
};

const PAPER = "#e6e1d6";
const SHEET = "#efece4";

describe("shopping section colours", () => {
  it("are the guide's twelve, one for each section, keyed by name", () => {
    expect(Object.keys(SECTION_COLORS).sort()).toEqual(Object.values(CATEGORY_LABELS).sort());
    expect(SECTION_COLORS).toEqual({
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
    });
  });

  it("follow the section, whatever order the list comes in", () => {
    const shuffled = [...CATEGORIES].reverse();
    for (const category of shuffled) expect(sectionColor(category)).toBe(SECTION_COLORS[CATEGORY_LABELS[category]]);
    expect(sectionColor("other")).toBe("#54544c");
  });

  it("are also CSS variables, and every one is readable on paper (WCAG AA)", () => {
    for (const [name, hex] of Object.entries(SECTION_COLORS)) {
      const variable = `--section-${name.toLowerCase().replace(/&/g, "").replace(/\s+/g, "-").replace(/-+/g, "-")}`;
      expect(css, variable).toContain(`${variable}: ${hex};`);
      expect(contrast(hex, PAPER), `${name} on paper`).toBeGreaterThanOrEqual(4.5);
      expect(contrast(hex, SHEET), `${name} on a sheet`).toBeGreaterThanOrEqual(4.5);
    }
  });
});

describe("text colours", () => {
  const pairs: [string, string, string][] = [
    ["ink", "#292d26", PAPER],
    ["muted", "#53564c", PAPER],
    ["muted on a sheet", "#53564c", SHEET],
    ["viridian headings", "#234d3e", PAPER],
    ["iris kicker", "#395574", PAPER],
    ["ochre warning text", "#714d06", "#e3dac7"],
    ["madder error text", "#8e3022", PAPER],
    ["primary button text", "#fcf9ed", "#335b49"],
    ["pressed chip text", "#fffdf5", "#335b49"],
    ["placeholder", "#5c6054", "#f6f3eb"],
  ];
  it.each(pairs)("%s meets WCAG AA", (_name, foreground, background) => {
    expect(contrast(foreground, background)).toBeGreaterThanOrEqual(4.5);
  });
});

describe("paintings", () => {
  it("are WebP and under 3 MB in all", () => {
    const files = readdirSync("src/art").filter((name) => name.endsWith(".webp"));
    expect(files.length).toBeGreaterThanOrEqual(15);
    expect(files.reduce((total, name) => total + statSync(`src/art/${name}`).size, 0)).toBeLessThan(3 * 1024 * 1024);
  });

  it("use the design agent's table, unchanged", () => {
    const text = (path: string) => JSON.parse(readFileSync(path, "utf8"));
    expect(text("src/lib/paintings.json")).toEqual(text("design/dejeuner/phase-12/paintings.json"));
  });

  // The examples in design/dejeuner/phase-12/match.cjs.
  it.each([
    [{ title: "Warm farro salad" }, 9],
    [{ title: "Fish stew" }, 8],
    [{ title: "House special", ingredients: [{ name: "Water", grams: 450 }, { name: "pork", grams: 160 }, { name: "rice", grams: 90 }] }, 6],
    [{ title: "Pear & honey toast" }, 4],
    [{ title: "Radish & herb salad", course: "main" }, 3],
    [{ course: "bread", title: "Apple loaf" }, 5],
    [{ title: "Eggplant", slot: "lunch" }, 9],
    [{ title: "BéEf stir-fry" }, 8],
    [{ title: "Hamlet", tags: ["fresh SALMON"] }, 10],
    [{ title: "Apple cider", course: "drink" }, 7],
    [{ course: "other", mealTypes: ["dinner", "lunch"] }, 9],
    [{ course: "snack", slot: "dinner" }, 4],
    [{ slot: "dinner", mealTypes: ["breakfast"] }, 8],
    [{ course: "dressing", title: "Salad with pear" }, 2],
    [{}, 9],
  ])("%o gets painting %i, and a different one beside it", (dish, id) => {
    const pair = paintingPair(dish);
    expect(pair[0]).toBe(id);
    expect(pair[1]).not.toBe(id);
    expect(DISH_PAINTINGS[pair[1]]).toBeTruthy();
  });

  it("never repeat side by side", () => {
    expect(paintingsFor(["Cod", "Trout", "Tuna", "Farro", ""].map((title) => paintingPair({ title })))).toEqual([10, 9, 10, 9, 8]);
  });
});

describe("Random table scene", () => {
  const ids = SCENES.map((scene) => scene.id);

  it("shows all four within four openings and never the same one twice running", () => {
    for (let seed = 0; seed < 200; seed++) {
      let state: Parameters<typeof nextRandom>[0] = {};
      const shown: number[] = [];
      let n = seed + 1;
      const pick = () => ((n = (n * 16807) % 2147483647) - 1) / 2147483646;
      for (let opening = 0; opening < 24; opening++) {
        const next = nextRandom(state, pick);
        shown.push(next.last!);
        state = next;
      }
      for (let at = 1; at < shown.length; at++) expect(shown[at], `seed ${seed}`).not.toBe(shown[at - 1]);
      // Every round of four openings is all four scenes.
      for (let round = 0; round < 6; round++) expect(new Set(shown.slice(round * 4, round * 4 + 4)).size, `seed ${seed} round ${round}`).toBe(4);
    }
  });

  it("starts again from all four when it has gone through them", () => {
    const again = nextRandom({ last: 11, remaining: [] }, () => 0);
    expect(again.last).not.toBe(11);
    expect(again.remaining).toHaveLength(3);
    const fresh = nextRandom({}, () => 0.99);
    expect(ids).toContain(fresh.last);
    expect(fresh.remaining).toHaveLength(3);
  });

  it("ignores damaged storage", () => {
    const next = nextRandom({ last: 99, remaining: ["x"] as unknown as number[] }, () => 0);
    expect(ids).toContain(next.last);
  });
});
