import { AsyncLocalStorage } from "node:async_hooks";
import { mkdirSync } from "node:fs";
import path from "node:path";
import type { PgDatabase, PgQueryResultHKT } from "drizzle-orm/pg-core";
import { readEnv } from "@/lib/env";
import * as schema from "./schema";
import { scopeGuard } from "./scope-guard";

export type Db = PgDatabase<PgQueryResultHKT, typeof schema>;

export const MIGRATIONS_FOLDER = path.join(process.cwd(), "drizzle");

/** A local PGlite database with migrations applied. `memory://` gives a throwaway one. */
export async function createPgliteDb(dataDir: string): Promise<Db> {
  const { PGlite } = await import("@electric-sql/pglite");
  const { drizzle } = await import("drizzle-orm/pglite");
  const { migrate } = await import("drizzle-orm/pglite/migrator");
  const inMemory = dataDir.startsWith("memory://");
  if (!inMemory) mkdirSync(dataDir, { recursive: true });
  const client = new PGlite(inMemory ? undefined : dataDir);
  const db = drizzle(client, { schema, logger: process.env.VITEST ? scopeGuard : false });
  await migrate(db, { migrationsFolder: MIGRATIONS_FOLDER });
  return db as unknown as Db;
}

async function createPostgresDb(url: string): Promise<Db> {
  const { Pool } = (await import("pg")).default;
  const { drizzle } = await import("drizzle-orm/node-postgres");
  const pool = new Pool({ connectionString: url, max: 5 });
  // A hosted database closes idle connections. Unheard, that would end the process; the
  // pool opens a new one for the next query anyway.
  pool.on("error", (error) => console.error("Database connection lost:", error.message));
  return drizzle(pool, { schema }) as unknown as Db;
}

// Kept on globalThis so every Next.js route bundle and hot reload shares one connection.
const globalDb = globalThis as typeof globalThis & { __mealPlannerDb?: Promise<Db> };

// A replacement and all derived writes (meals, history, purchases) must succeed together.
// Scope the transaction to this async request so independent reads never see a half-saved swap.
const active = new AsyncLocalStorage<Db>();

const ATTEMPTS = 4;

/** Postgres calls off one of two transactions that ran at once, and says to try it again. */
const calledOff = (error: unknown): boolean =>
  error instanceof Error && (["40001", "40P01"].includes((error as { code?: string }).code ?? "") || calledOff(error.cause));

/**
 * `work` may run more than once, so it reads what it needs itself. One person's changes already
 * take turns; two people changing their own weeks at the same moment can still collide here.
 */
export async function atomic<T>(work: () => Promise<T>): Promise<T> {
  const db = await getDb();
  for (let attempt = 1; ; attempt++) {
    try {
      return await db.transaction((tx) => active.run(tx, work), { isolationLevel: "serializable" });
    } catch (error) {
      if (attempt === ATTEMPTS || !calledOff(error)) throw error;
      await new Promise((resolve) => setTimeout(resolve, Math.random() * 50 * attempt));
    }
  }
}

/** Postgres when DATABASE_URL is set (run `npm run db:migrate` first), otherwise PGlite. */
export function getDb(): Promise<Db> {
  const tx = active.getStore();
  if (tx) return Promise.resolve(tx);
  if (!globalDb.__mealPlannerDb) {
    const url = readEnv("DATABASE_URL");
    if (!url && readEnv("VERCEL")) {
      return Promise.reject(new Error("DATABASE_URL must be set on Vercel"));
    }
    const created = url
      ? createPostgresDb(url)
      : createPgliteDb(readEnv("PGLITE_DIR") ?? path.join(process.cwd(), ".data", "pglite"));
    globalDb.__mealPlannerDb = created;
    created.catch(() => {
      globalDb.__mealPlannerDb = undefined;
    });
  }
  return globalDb.__mealPlannerDb;
}
