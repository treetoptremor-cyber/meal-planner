// `npm run smoke:live`: makes one small real call to each service that has a key,
// and lists the ones skipped. It uses a throwaway cache, so calls are really made.
// SMOKE_FDC_DEMO=1 checks FoodData Central with api.data.gov's public DEMO_KEY.
import nextEnv from "@next/env";
import { z } from "zod";
import { getAi } from "../src/lib/adapters/ai";
import { getFetcher } from "../src/lib/adapters/fetcher";
import { mocksForced } from "../src/lib/adapters/mode";
import { getNutrition } from "../src/lib/adapters/nutrition";
import { getStorage } from "../src/lib/adapters/storage";
import { getYouTube } from "../src/lib/adapters/youtube";
import { Cache } from "../src/lib/cache";
import { createPgliteDb, type Db } from "../src/lib/db";
import { localToday } from "../src/lib/pantry/amounts";
import { chooseFood } from "../src/lib/nutrition/choose";
import { SEARCH_OPTIONS } from "../src/lib/nutrition/engine";
import { estimateIngredients } from "../src/lib/nutrition/estimate";
import { per100gOf } from "../src/lib/nutrition/macros";
import { parsePantry } from "../src/lib/pantry/parse";
import { askQuickLog } from "../src/lib/intake/quick";
import { extractRecipes } from "../src/lib/library/extract";
import { askForIdeas } from "../src/lib/plan/ideas";
import { emptyBook } from "../src/lib/prep/book";
import { readEnv } from "../src/lib/env";

nextEnv.loadEnvConfig(process.cwd(), true, { info: () => {}, error: console.error });

interface Check {
  name: string;
  /** Why it is skipped, or null to run it. */
  skip: string | null;
  run: (cache: Cache, db: () => Promise<Db>) => Promise<string>;
}

const need = (...names: string[]) => (names.some((name) => readEnv(name)) ? null : `${names.join(" / ")} not set`);

const demoFdc = readEnv("SMOKE_FDC_DEMO") === "1" && !readEnv("FDC_API_KEY");
const anyKey = ["OPENAI_API_KEY", "FDC_API_KEY", "YOUTUBE_API_KEY", "BLOB_READ_WRITE_TOKEN", "BLOB_STORE_ID", "DATABASE_URL"].some(
  (name) => readEnv(name),
);

// 1x1 transparent PNG.
const PIXEL = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==",
  "base64",
);

const checks: Check[] = [
  {
    name: "database",
    skip: need("DATABASE_URL"),
    async run() {
      const { Client } = (await import("pg")).default;
      const client = new Client({ connectionString: readEnv("DATABASE_URL") });
      await client.connect();
      try {
        // The newest column, so a missed `npm run db:migrate` shows here.
        await client.query("select left_out_preps from plans limit 1");
        return "connected, tables present";
      } finally {
        await client.end();
      }
    },
  },
  {
    name: "ai",
    skip: need("OPENAI_API_KEY"),
    async run(cache, db) {
      const ai = getAi({ cache, db });
      await ai.generate({
        purpose: "smoke",
        promptVersion: "1",
        schema: z.object({ ok: z.boolean() }),
        instructions: "Reply with ok set to true.",
        input: "Connection check.",
      });
      // Also checks that OpenAI accepts the pantry, ingredient, library, planner and quick log schemas.
      const pantry = await parsePantry({ text: "2 carrots, cumin" }, localToday(), ai);
      const [estimate] = await estimateIngredients([{ name: "carrots", qty: 2, unit: "item" }], ai);
      const [card] = await extractRecipes(
        [{ kind: "page-text", title: "Tomato soup", text: "Ingredients\n4 tomatoes\n1 onion" }],
        ai,
      );
      const slot = { day: "Monday", meal: "dinner" as const, servings: 2, max_minutes: 30 };
      const [ideas] = await askForIdeas(
        {
          week_start: "2026-01-05",
          pantry: [{ name: "rice", amount: null, use_by: null, staple: false }],
          use_first: [],
          planned: [],
          avoid: [],
          slots: [{ ...slot, rules: [], likes: [], dislikes: [], eating_style: [], rejected: [] }],
          round: 1,
        },
        [],
        [[]],
        emptyBook(),
        ai,
      );
      const eaten = await askQuickLog("2 eggs and toast", ai);
      return `model ${ai.model} answered, read ${pantry.items.length} pantry items, suggested "${estimate.query}", listed ${card.ingredients.length} recipe ingredients, offered ${ideas.safe.length} meal ideas and split a quick log into ${eaten.length} foods`;
    },
  },
  {
    name: "nutrition",
    skip: demoFdc ? null : need("FDC_API_KEY"),
    async run(cache) {
      const nutrition = getNutrition({ cache, apiKey: demoFdc ? "DEMO_KEY" : undefined });
      const hit = chooseFood("carrots raw", await nutrition.search("carrots raw", SEARCH_OPTIONS));
      if (!hit) throw new Error("search found no usable food");
      const [food] = await nutrition.getFoods([hit.fdcId]);
      const kcal = food && per100gOf(food.nutrients).kcal;
      if (!food || kcal === null || kcal === undefined) throw new Error("food details had no energy value");
      return `found "${food.description}", ${Math.round(kcal)} kcal per 100 g${demoFdc ? " using DEMO_KEY" : ""}`;
    },
  },
  {
    name: "storage",
    skip: need("BLOB_READ_WRITE_TOKEN", "BLOB_STORE_ID"),
    async run() {
      const storage = getStorage();
      const { key } = await storage.put(PIXEL, "image/png");
      const stored = await storage.get(key);
      await storage.delete(key);
      if (stored?.bytes.length !== PIXEL.length) throw new Error("read back a different file");
      return "wrote, read and deleted a test photo";
    },
  },
  {
    name: "youtube",
    skip: need("YOUTUBE_API_KEY"),
    async run(cache) {
      const [video] = await getYouTube({ cache }).getVideos(["jNQXAC9IVRw"]);
      if (!video) throw new Error("video not returned");
      return "Data API returned a video";
    },
  },
  {
    // Needs no key, so it runs once any real service is configured.
    name: "fetcher",
    skip: anyKey || demoFdc ? null : "no service keys set",
    async run(cache) {
      const page = await getFetcher({ cache }).fetchPage("https://example.com/");
      return `fetched "${page.title}"`;
    },
  },
];

async function main() {
  const skipped: string[] = [];
  let failed = 0;
  let database: Promise<Db> | undefined;
  const db = () => (database ??= createPgliteDb("memory://"));
  const cache = new Cache(db);

  for (const check of checks) {
    const reason = mocksForced() ? "MOCK_EXTERNAL=1" : check.skip;
    if (reason) {
      skipped.push(check.name);
      console.log(`SKIP  ${check.name}: ${reason}`);
      continue;
    }
    try {
      console.log(`PASS  ${check.name}: ${await check.run(cache, db)}`);
    } catch (error) {
      failed++;
      console.log(`FAIL  ${check.name}: ${error instanceof Error ? error.message : String(error)}`);
    }
  }

  console.log(`\nSkipped: ${skipped.join(", ") || "none"}`);
  console.log(`Ran: ${checks.length - skipped.length}, failed: ${failed}`);
  process.exit(failed ? 1 : 0);
}

main();
