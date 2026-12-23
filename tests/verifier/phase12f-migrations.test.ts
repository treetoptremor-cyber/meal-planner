// Verifier, phase 12f after the merge: migrations 0017 to 0019 on a new database and on one that
// stopped at 0016. Run with npx vitest run tests/verifier/phase12f-migrations.test.ts.
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { afterEach, expect, it } from "vitest";
import { MIGRATIONS_FOLDER } from "@/lib/db";

const NEW_COLUMNS = [
  { table_name: "library_cards", column_name: "method", data_type: "text", is_nullable: "NO" },
  { table_name: "plan_meals", column_name: "portion", data_type: "jsonb", is_nullable: "YES" },
  { table_name: "settings", column_name: "basics_asked_at", data_type: "timestamp with time zone", is_nullable: "YES" },
];

/** Every migration there is. 0017 to 0019 are the ones this file is about; later ones come after. */
const ALL = (JSON.parse(readFileSync(path.join(MIGRATIONS_FOLDER, "meta/_journal.json"), "utf8")) as { entries: unknown[] }).entries.length;

const open: { client: PGlite; folder?: string }[] = [];
afterEach(async () => {
  for (const { client, folder } of open.splice(0)) {
    await client.close();
    if (folder) rmSync(folder, { recursive: true });
  }
});

const rows = async (client: PGlite, query: string) => (await client.query<Record<string, unknown>>(query)).rows;
const newColumns = (client: PGlite) =>
  rows(client, `select table_name, column_name, data_type, is_nullable from information_schema.columns
    where table_schema = 'public' and (table_name, column_name) in
      (('library_cards', 'method'), ('plan_meals', 'portion'), ('settings', 'basics_asked_at')) order by table_name`);
const allColumns = (client: PGlite) =>
  rows(client, `select table_name, column_name, data_type, is_nullable, column_default from information_schema.columns
    where table_schema = 'public' order by table_name, column_name`);
const applied = async (client: PGlite) => (await rows(client, "select id from drizzle.__drizzle_migrations")).length;

/** The migrations folder as it was when 0016_taste was the newest. */
function upTo0016(): string {
  const folder = mkdtempSync(path.join(tmpdir(), "mp-migrations-"));
  cpSync(MIGRATIONS_FOLDER, folder, { recursive: true });
  const file = path.join(folder, "meta/_journal.json");
  const journal = JSON.parse(readFileSync(file, "utf8")) as { entries: { idx: number; tag: string }[] };
  journal.entries = journal.entries.filter((entry) => entry.idx <= 16);
  expect(journal.entries.at(-1)!.tag).toBe("0016_taste");
  writeFileSync(file, JSON.stringify(journal));
  return folder;
}

it("a new database gets all three columns", async () => {
  const client = new PGlite();
  open.push({ client });
  await migrate(drizzle(client), { migrationsFolder: MIGRATIONS_FOLDER });
  expect(await newColumns(client)).toEqual(NEW_COLUMNS);
  expect(await applied(client)).toBe(ALL);
});

it("a database that stopped at 0016 upgrades, keeps its rows, and ends the same as a new one", async () => {
  const folder = upTo0016();
  const client = new PGlite();
  open.push({ client, folder });
  await migrate(drizzle(client), { migrationsFolder: folder });
  expect(await newColumns(client)).toEqual([]);
  expect(await applied(client)).toBe(17);
  await client.exec(`
    insert into settings (id, equipment) values (1, '["oven"]');
    insert into library_cards (title, source_type, ingredients, tags, meal_types, source_lines) values ('Old soup', 'manual', '[]', '[]', '[]', '[]');
    insert into plans (week_start) values ('2026-12-14');
    insert into plan_meals (plan_id, date, slot, kind, attendees, alternates, seen)
      select id, '2026-12-14', 'dinner', 'idea', '[]', '[]', '[]' from plans;`);

  await migrate(drizzle(client), { migrationsFolder: MIGRATIONS_FOLDER });
  expect(await newColumns(client)).toEqual(NEW_COLUMNS);
  expect(await applied(client)).toBe(ALL);
  expect(await rows(client, "select title, method from library_cards")).toEqual([{ title: "Old soup", method: "" }]);
  expect(await rows(client, "select slot, portion from plan_meals")).toEqual([{ slot: "dinner", portion: null }]);
  expect(await rows(client, "select equipment, basics_asked_at from settings")).toEqual([{ equipment: ["oven"], basics_asked_at: null }]);

  const fresh = new PGlite();
  open.push({ client: fresh });
  await migrate(drizzle(fresh), { migrationsFolder: MIGRATIONS_FOLDER });
  expect(await allColumns(client)).toEqual(await allColumns(fresh));

  // Running them again changes nothing.
  await migrate(drizzle(client), { migrationsFolder: MIGRATIONS_FOLDER });
  expect(await applied(client)).toBe(ALL);
});
