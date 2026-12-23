// `npm run db:backup`: saves a copy of the database, then tries every waiting migration on that
// copy, here on this computer, to see that nothing is lost and who owns what afterwards.
// It only reads the real database, inside a read-only session, and changes nothing there. It prints
// table names and row counts, never the database's address or anything in a row.
import { spawnSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import path from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { MIGRATIONS_FOLDER } from "../src/lib/db";
import { readEnv } from "../src/lib/env";

// Outside every git folder, so it can't be committed.
const FOLDER = path.join(homedir(), "dejeuner-backups");
const HOMEBREW = "/opt/homebrew/opt/libpq/bin/pg_dump";

function dump(address: string): string {
  const url = new URL(address);
  const env = {
    PATH: process.env.PATH,
    PGHOST: url.hostname,
    PGPORT: url.port || "5432",
    PGUSER: decodeURIComponent(url.username),
    PGPASSWORD: decodeURIComponent(url.password),
    PGDATABASE: decodeURIComponent(url.pathname.slice(1)),
    PGSSLMODE: url.searchParams.get("sslmode") ?? "prefer",
    PGOPTIONS: "-c default_transaction_read_only=on",
  };
  process.umask(0o077);
  mkdirSync(FOLDER, { recursive: true });
  chmodSync(FOLDER, 0o700);
  const file = path.join(FOLDER, `${new Date().toISOString().slice(0, 19).replace(/:/g, "-")}Z.sql`);
  const options = ["--no-owner", "--no-privileges", "--rows-per-insert=100", "-n", "public", "-n", "drizzle", "-f", file];
  const result = spawnSync(existsSync(HOMEBREW) ? HOMEBREW : "pg_dump", options, { env: env as unknown as NodeJS.ProcessEnv, encoding: "utf8" });
  if (result.error || result.status !== 0) {
    rmSync(file, { force: true });
    const said = [env.PGHOST, env.PGUSER, env.PGPASSWORD, env.PGDATABASE].reduce(
      (text, secret) => (secret ? text.split(secret).join("…") : text),
      result.error?.message ?? result.stderr,
    );
    throw new Error(`pg_dump couldn't make the backup: ${said}`);
  }
  console.log(`Backup saved: ${file} (${Math.ceil(statSync(file).size / 1024)} KB)`);
  return file;
}

async function rehearse(file: string) {
  const scratch = mkdtempSync(path.join(tmpdir(), "dejeuner-rehearsal-"));
  const client = new PGlite(scratch);
  const rows = async (query: string) => (await client.query<Record<string, string>>(query)).rows;
  /** How many rows each table has, and a fingerprint of them without the owner column. */
  const look = async () => {
    const tables = await rows("select table_name as name from information_schema.tables where table_schema = 'public' and table_type = 'BASE TABLE' order by 1");
    const found = new Map<string, { count: string; print: string }>();
    for (const { name } of tables) {
      const [row] = await rows(
        `select count(*)::text as count, coalesce(md5(string_agg(row, '' order by row)), '') as print
           from (select md5((to_jsonb(x) - 'user_id')::text) as row from "${name}" x) y`,
      );
      found.set(name, { count: row.count, print: row.print });
    }
    return found;
  };
  try {
    await client.exec("drop schema public cascade");
    // pg_dump's lines for psql itself aren't SQL.
    const sql = readFileSync(file, "utf8").replace(/^\\(un)?restrict .*$/gm, "");
    await client.exec(/^CREATE SCHEMA public;$/m.test(sql) ? sql : `create schema public;\n${sql}`);
    await client.exec("reset all");
    const ran = async () => Number((await rows("select count(*)::text as n from drizzle.__drizzle_migrations"))[0].n);
    const before = await look();
    const old = await ran();
    await migrate(drizzle(client), { migrationsFolder: MIGRATIONS_FOLDER });
    const after = await look();
    console.log(`Migrations on the copy: ${old} before, ${await ran()} after\n`);

    let fine = true;
    const owned = new Set((await rows("select table_name as name from information_schema.columns where table_schema = 'public' and column_name = 'user_id'")).map((row) => row.name));
    for (const [name, now] of after) {
      const was = before.get(name);
      const others = owned.has(name) ? (await rows(`select count(*)::text as n from "${name}" where user_id is distinct from 1`))[0].n : "0";
      const owner = !owned.has(name) ? "" : others === "0" ? ", all the owner's" : `, ${others} NOT the owner's`;
      // A migration that adds a column with a value changes the rows without losing any.
      const change = !was ? "new table" : was.count !== now.count ? `CHANGED from ${was.count}` : was.print === now.print ? "same" : "same number, with new columns";
      console.log(`${name}: ${now.count} rows, ${change}${owner}`);
      if (was && was.count !== now.count) fine = false;
      if (!before.has("users") && others !== "0") fine = false;
    }
    for (const name of before.keys()) if (!after.has(name)) fine = false;
    console.log(fine ? "\nThe rehearsal worked. The real database is unchanged." : "\nSTOP: the copy lost or misplaced something. Don't migrate the real database.");
    if (!fine) process.exitCode = 1;
  } finally {
    await client.close();
    rmSync(scratch, { recursive: true, force: true });
  }
}

async function main() {
  // A backup's path tries that one again, without going near the real database.
  const given = process.argv[2];
  // The direct address: pg_dump shouldn't go through a connection pooler.
  const address = readEnv("DATABASE_URL_UNPOOLED") ?? readEnv("DATABASE_URL");
  if (!given && !address) throw new Error("DATABASE_URL is empty, so there is nothing to back up.");
  await rehearse(given ?? dump(address!));
}

main().catch((error) => {
  console.error("Stopped:", error instanceof Error ? error.message : error);
  process.exit(1);
});
