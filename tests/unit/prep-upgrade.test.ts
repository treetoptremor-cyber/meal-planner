// A database already on migration 0011 (batch prep without methods) upgrades with its
// templates and batches intact.
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { afterAll, expect, it } from "vitest";

const MIGRATIONS = path.join(process.cwd(), "drizzle");
const old = mkdtempSync(path.join(tmpdir(), "migrations-0011-"));
afterAll(() => rmSync(old, { recursive: true, force: true }));

it("upgrades templates and batches saved before cooking methods", async () => {
  cpSync(MIGRATIONS, old, { recursive: true });
  const journalPath = path.join(old, "meta", "_journal.json");
  const journal = JSON.parse(readFileSync(journalPath, "utf8")) as { entries: { idx: number }[] };
  journal.entries = journal.entries.filter((entry) => entry.idx <= 11);
  writeFileSync(journalPath, JSON.stringify(journal));

  const client = new PGlite();
  const db = drizzle(client);
  await migrate(db, { migrationsFolder: old });
  const recipe = JSON.stringify({ name: "Farro", kind: "grain", mainInput: "farro", inputs: [], yieldGrams: 432 });
  await client.exec(`
    INSERT INTO prep_recipes (name, kind, main_input, inputs, yield_grams, minutes, fridge_days)
      VALUES ('Farro', 'grain', 'farro', '[]', 432, 35, 4), ('House dressing', 'dressing', '', '[]', 100, 10, 4);
    INSERT INTO prep_batches (recipe, scale, status, week_start)
      VALUES ('${recipe}', 1, 'planned', '2026-12-14');
    INSERT INTO plans (week_start) VALUES ('2026-12-14');
  `);

  await migrate(db, { migrationsFolder: MIGRATIONS });
  const rows = async (query: string) => (await client.query<Record<string, unknown>>(query)).rows;
  expect(await rows("SELECT name, method, ready_days FROM prep_recipes ORDER BY id")).toEqual([
    { name: "Farro", method: "stovetop", ready_days: 0 },
    { name: "House dressing", method: "none", ready_days: 0 },
  ]);
  const [batch] = await rows("SELECT recipe, prep_date::text AS day FROM prep_batches");
  expect(batch.day).toBe("2026-12-14");
  expect(batch.recipe).toMatchObject({ name: "Farro", method: "stovetop", readyDays: 0, yieldGrams: 432 });
  expect(await rows("SELECT left_out_preps FROM plans")).toEqual([{ left_out_preps: [] }]);
  await client.close();
});
