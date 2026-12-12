// Verifier (phase 10): a database written by phase-9 code (commit 5ac0dfe, 14-slot week) opened by
// phase-10 code. Needs LEGACY_DIR made by the phase-9 one-off script (see verification/phase-10/REPORT.md);
// skipped otherwise. The copy is used, so the original stays at migration 0012.
import { cpSync, existsSync, mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";

const DIR = process.env.LEGACY_DIR;
const ready = !!DIR && existsSync(path.join(DIR, "dump.json"));

describe.skipIf(!ready)("phase-9 database opened by phase 10", () => {
  it("migration loses nothing; the 14-slot week opens; re-plan adds 7 breakfasts without touching locked, cooked or skipped meals", async () => {
    const copy = mkdtempSync(path.join(tmpdir(), "p10-legacy-"));
    cpSync(path.join(DIR!, "db"), copy, { recursive: true });
    process.env.PGLITE_DIR = copy;
    (globalThis as { __mealPlannerDb?: unknown }).__mealPlannerDb = undefined;
    const { dump } = JSON.parse(readFileSync(path.join(DIR!, "dump.json"), "utf8")) as { dump: Record<string, Record<string, unknown>[]> };
    const { getDb } = await import("@/lib/db");
    const schema = (await import("@/lib/db/schema")) as unknown as Record<string, never>;
    const { getPlanState, replanWeek } = await import("@/lib/plan/store");
    const db = await getDb();
    // Every old row is still there with every old column unchanged.
    for (const [name, rows] of Object.entries(dump)) {
      const now = JSON.parse(JSON.stringify(await db.select().from(schema[name]))) as Record<string, unknown>[];
      expect(now.length, name).toBe(rows.length);
      for (const row of rows) {
        const match = now.find((other) => ("id" in row ? other.id === row.id : "key" in row ? other.key === row.key : JSON.stringify(other) === JSON.stringify(row)))!;
        expect(match, `${name} row kept`).toBeTruthy();
        for (const [key, value] of Object.entries(row)) expect(match[key], `${name}.${key}`).toEqual(value);
      }
    }
    const settingsRow = (await db.select().from(schema.settings))[0] as { myBreakfasts: unknown };
    expect(settingsRow.myBreakfasts).toEqual([]);

    const week = "2027-03-01";
    const opened = await getPlanState(week);
    const all = opened.days.flatMap((day) => day.meals);
    expect(all).toHaveLength(14);
    expect(opened.noBreakfasts).toBe(true);
    const keep = all.filter((meal) => meal.locked || meal.status !== "planned");
    expect(keep.map((meal) => meal.status).sort()).toEqual(expect.arrayContaining(["cooked", "skipped"]));
    const pantryBefore = JSON.stringify(await db.select().from(schema.pantryItems));

    const replanned = await replanWeek(week);
    const after = replanned.days.flatMap((day) => day.meals);
    expect(after).toHaveLength(21);
    expect(replanned.noBreakfasts).toBe(false);
    expect(after.filter((meal) => meal.slot === "breakfast").every((meal) => meal.state === "ready" && meal.kind === "idea")).toBe(true);
    for (const meal of keep) {
      const now = after.find((other) => other.id === meal.id)!;
      expect({ title: now.title, status: now.status, locked: now.locked, servings: now.servings }, `${meal.date} ${meal.slot}`).toEqual({
        title: meal.title,
        status: meal.status,
        locked: meal.locked,
        servings: meal.servings,
      });
    }
    expect(JSON.stringify(await db.select().from(schema.pantryItems))).toBe(pantryBefore);
  });
});
