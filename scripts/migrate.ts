// Applies database migrations: `npm run db:migrate`.
import nextEnv from "@next/env";
import { createPgliteDb, MIGRATIONS_FOLDER } from "../src/lib/db";
import { readEnv } from "../src/lib/env";

nextEnv.loadEnvConfig(process.cwd());

async function main() {
  const url = readEnv("DATABASE_URL");
  if (!url) {
    await createPgliteDb(readEnv("PGLITE_DIR") ?? ".data/pglite");
    console.log("Migrations applied to the local PGlite database.");
    return;
  }
  const { Pool } = (await import("pg")).default;
  const { drizzle } = await import("drizzle-orm/node-postgres");
  const { migrate } = await import("drizzle-orm/node-postgres/migrator");
  const pool = new Pool({ connectionString: url, max: 1 });
  try {
    await migrate(drizzle(pool), { migrationsFolder: MIGRATIONS_FOLDER });
    console.log("Migrations applied to DATABASE_URL.");
  } finally {
    await pool.end();
  }
}

main().catch((error) => {
  console.error("Migration failed:", error instanceof Error ? error.message : error);
  process.exit(1);
});
