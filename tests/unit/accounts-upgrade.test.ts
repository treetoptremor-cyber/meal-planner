// A database in use, on migration 0019 (where production is), gets accounts: nothing is lost, and
// everything in it belongs to the owner.
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { MIGRATIONS_FOLDER } from "@/lib/db";

interface Entry {
  idx: number;
  when: number;
  tag: string;
}
const journal = JSON.parse(readFileSync(path.join(MIGRATIONS_FOLDER, "meta/_journal.json"), "utf8")) as { entries: Entry[] };
const accounts = journal.entries.find((entry) => entry.tag.endsWith("_accounts"))!;

const OWNED = [
  "ai_calls", "cook_events", "imports", "intake_logs", "pantry_items", "people", "plan_extras", "plan_meals",
  "plans", "prep_batches", "prep_recipes", "prep_seed", "shopping_items",
];

const client = new PGlite();
const before = mkdtempSync(path.join(tmpdir(), "migrations-0019-"));
// Up to and including the accounts migration. Later ones have tests of their own.
const through = mkdtempSync(path.join(tmpdir(), "migrations-accounts-"));
const rows = async (query: string) => (await client.query<Record<string, unknown>>(query)).rows;
const tables = async () =>
  (await rows("select table_name as name from information_schema.tables where table_schema = 'public' order by 1")).map((row) => String(row.name));
/** Every row of every table, without the columns named. */
async function everything(names: string[]) {
  const found: Record<string, unknown[]> = {};
  for (const name of names) found[name] = (await rows(`select to_jsonb(x) - 'user_id' as row from "${name}" x order by to_jsonb(x)::text`)).map((row) => row.row);
  return found;
}

let old: { tables: string[]; rows: Record<string, unknown[]> };

beforeAll(async () => {
  cpSync(MIGRATIONS_FOLDER, before, { recursive: true });
  const entries = journal.entries.filter((entry) => entry.idx < accounts.idx);
  writeFileSync(path.join(before, "meta/_journal.json"), JSON.stringify({ ...journal, entries }));
  cpSync(MIGRATIONS_FOLDER, through, { recursive: true });
  writeFileSync(path.join(through, "meta/_journal.json"), JSON.stringify({ ...journal, entries: journal.entries.filter((entry) => entry.idx <= accounts.idx) }));
  await migrate(drizzle(client), { migrationsFolder: before });
  await client.exec(`
    insert into settings (id, equipment, week_start, my_breakfasts, save_key, basics_asked_at, onboarded_at)
      values (1, '["oven"]', 'sunday', '[1]', 'the-save-key', '2026-12-20T10:00:00Z', '2026-12-01T10:00:00Z');
    insert into people (name, is_primary, hard_rules, preferences) values
      ('Basil', true, '[{"key":"peanut","kind":"allergy","label":"Peanut","terms":["peanut"]}]', '{}'), ('Rosemary', false, '[]', '{}');
    insert into pantry_items (name, normalized_name, category, kind, source, qty, unit, grams) values
      ('Rice', 'rice', 'grains', 'measured', 'manual', 500, 'g', 500), ('Salt', 'salt', 'spices', 'staple', 'manual', null, null, null);
    insert into library_cards (title, source_type, ingredients, tags, meal_types, source_lines, method)
      values ('Bean chili', 'blog', '[]', '[]', '["dinner"]', '[]', 'Simmer.');
    insert into deleted_links (normalized_link) values ('example.test/gone');
    insert into ingredient_foods (normalized_name, name, query, source, matched_at) values ('rice', 'rice', 'rice', 'live', now());
    insert into imports (file_name, counts, skipped) values ('recipes.jsonl', '{}', '[]');
    insert into plans (week_start) values ('2026-12-14'), ('2026-12-21');
    insert into plan_meals (plan_id, date, slot, kind, alternates, seen, rating, portion) values
      (1, '2026-12-14', 'dinner', 'idea', '[]', '[]', 'loved', '{"planned":{"grams":200,"baseGrams":400,"amount":200,"unit":"g"}}'),
      (2, '2026-12-21', 'lunch', 'leftover', '[]', '[]', null, null);
    insert into meal_swaps (plan_meal_id, dish) values (1, '{"title":"Turned down"}');
    insert into shopping_items (plan_id, key, name, section, checked) values (1, 'beans', 'Beans', 'other', true), (1, 'beans', 'Beans', 'other', false);
    insert into cook_events (plan_meal_id, deductions) values (1, '{"items":[],"staples":[]}');
    insert into plan_extras (plan_id, card_id, dish) values (1, 1, '{"title":"Bread"}');
    insert into intake_logs (person_id, date, plan_meal_id, text, servings, macros) values (1, '2026-12-14', 1, 'Bean chili', 1, '{}'), (2, '2026-12-14', null, 'Apple', 1, '{}');
    insert into prep_recipes (name, kind, inputs, yield_grams, minutes, fridge_days) values ('Farro', 'grain', '[]', 432, 35, 4);
    insert into prep_seed (id) values (1), (2);
    insert into prep_batches (recipe, scale, week_start) values ('{"name":"Farro"}', 1, '2026-12-14');
    insert into ai_calls (purpose, model, success) values ('plan', 'some-model', true);
    insert into api_cache (key, service, purpose, response, created_at) values ('k', 'ai', 'plan', '{"v":1}', now());
    insert into rate_limits (bucket, window_start, count) values ('ai:day', now(), 7);
  `);
  const names = await tables();
  old = { tables: names, rows: await everything(names) };
  await migrate(drizzle(client), { migrationsFolder: through });
});
afterAll(async () => {
  await client.close();
  rmSync(before, { recursive: true, force: true });
  rmSync(through, { recursive: true, force: true });
});

describe("the accounts migration", () => {
  it("comes after everything production has run, by number and by time", () => {
    // Drizzle runs only what is newer than the last one it ran, and skips anything older silently.
    for (const entry of journal.entries.filter((other) => other.idx < accounts.idx)) {
      expect(entry.when, entry.tag).toBeLessThan(accounts.when);
    }
    // What comes after it is newer by time as well, or Drizzle would skip it.
    for (const entry of journal.entries.filter((other) => other.idx > accounts.idx)) {
      expect(entry.when, entry.tag).toBeGreaterThan(accounts.when);
    }
    expect(journal.entries.map((entry) => entry.idx)).toEqual(journal.entries.map((_, index) => index));
    expect(journal.entries.map((entry) => entry.tag).slice(17, 20)).toEqual(["0017_meal_method", "0018_basics_asked", "0019_meal_portion"]);
  });

  it("was tried on a database with something in every table", () => {
    for (const name of old.tables) expect(old.rows[name].length, name).toBeGreaterThan(0);
  });

  it("loses and changes nothing", async () => {
    expect(await everything(old.tables)).toEqual(old.rows);
    expect(await tables()).toEqual([...old.tables, "identities", "users"].sort());
  });

  it("gives it all to the owner, and makes nobody else", async () => {
    expect(await rows("select id, is_admin, email from users")).toEqual([{ id: 1, is_admin: true, email: null }]);
    expect(await rows("select * from identities")).toEqual([]);
    for (const name of OWNED) {
      expect(await rows(`select distinct user_id from "${name}"`), name).toEqual([{ user_id: 1 }]);
    }
    const withOwner = await rows("select table_name as name from information_schema.columns where table_schema = 'public' and column_name = 'user_id' order by 1");
    expect(withOwner.map((row) => row.name)).toEqual([...OWNED, "identities"].sort());
  });

  it("lets the app from before accounts keep saving until the new one is live", async () => {
    // What that version sends: no owner anywhere, and conflicts it expects the database to settle.
    await client.exec("begin");
    try {
      await client.exec(`
        insert into plans (week_start) values ('2026-12-21') on conflict do nothing;
        insert into plans (week_start) values ('2026-12-28') on conflict do nothing;
        insert into prep_seed (id) values (1) on conflict do nothing;
        insert into settings (id, equipment) values (1, '[]') on conflict do nothing;
        insert into people (name, hard_rules, preferences) values ('Thyme', '[]', '{}');
        insert into ai_calls (purpose, model, success) values ('plan', 'some-model', true);`);
      expect(await rows("select week_start::text as week, user_id from plans order by 1")).toEqual(
        ["2026-12-14", "2026-12-21", "2026-12-28"].map((week) => ({ week, user_id: 1 })),
      );
      expect(await rows("select count(*)::int as n from prep_seed")).toEqual([{ n: 2 }]);
      for (const name of ["people", "ai_calls"]) expect(await rows(`select distinct user_id from "${name}"`), name).toEqual([{ user_id: 1 }]);
    } finally {
      await client.exec("rollback");
    }
  });

  it("lets a second person sign up, plan the same week and be their own first person", async () => {
    await client.exec(`
      insert into users (email) values ('sam@example.test');
      insert into settings (id, equipment) values (2, '[]');
      insert into plans (user_id, week_start) values (2, '2026-12-14');
      insert into people (user_id, name, is_primary, hard_rules, preferences) values (2, 'Sam', true, '[]', '{}');
      insert into prep_seed (user_id, id) values (2, 1);`);
    expect(await rows("select id from users order by id")).toEqual([{ id: 1 }, { id: 2 }]);
    expect(await rows("select basics_asked_at from settings where id = 2")).toEqual([{ basics_asked_at: null }]);
    // Still one of each for the owner.
    await expect(client.exec("insert into plans (user_id, week_start) values (1, '2026-12-14')")).rejects.toThrow();
    await expect(client.exec("insert into people (user_id, name, is_primary, hard_rules, preferences) values (1, 'Two', true, '[]', '{}')")).rejects.toThrow();
    await client.exec("delete from users where id = 2");
    expect(await everything(old.tables)).toEqual(old.rows);
  });

  it("has a step for after the launch that refuses a row without an owner", async () => {
    const defaults = "select table_name as name from information_schema.columns where table_schema = 'public' and column_name = 'user_id' and column_default is not null order by 1";
    expect((await rows(defaults)).map((row) => row.name)).toEqual(OWNED);
    await client.exec(readFileSync(path.join(MIGRATIONS_FOLDER, "after-launch/drop_owner_defaults.sql"), "utf8"));
    expect(await rows(defaults)).toEqual([]);
    await expect(client.exec("insert into people (name, hard_rules, preferences) values ('Nobody', '[]', '{}')")).rejects.toThrow(/user_id/);
    expect(await everything(old.tables)).toEqual(old.rows);
  });
});
