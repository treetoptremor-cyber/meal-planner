import { sql } from "drizzle-orm";
import { adapterMode, type AdapterName } from "@/lib/adapters/mode";
import { hasSession, unauthorized } from "@/lib/auth/server";
import { getDb } from "@/lib/db";

export const dynamic = "force-dynamic";

/** Which services are live or mocked, and whether the database answers. Never returns settings. */
export async function GET() {
  if (!(await hasSession())) return unauthorized();
  const names: AdapterName[] = ["ai", "nutrition", "storage", "fetcher", "youtube"];
  let database: "ok" | "error" = "ok";
  try {
    await (await getDb()).execute(sql`select 1 from api_cache limit 1`);
  } catch (error) {
    database = "error";
    console.error("Database check failed:", error instanceof Error ? error.message : error);
  }
  return Response.json(
    { database, adapters: Object.fromEntries(names.map((name) => [name, adapterMode(name)])) },
    { status: database === "ok" ? 200 : 503 },
  );
}
