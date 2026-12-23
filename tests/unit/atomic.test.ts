// Two people changing their weeks at the same moment: Postgres calls one of them off, and it is
// tried again. PGlite has one connection, so it never does this itself; the errors are made here.
import { describe, expect, it } from "vitest";
import { atomic, getDb } from "@/lib/db";
import { rateLimits } from "@/lib/db/schema";

/** As it arrives from a query: Postgres's error, inside the one Drizzle throws. */
const calledOff = (code: string) => new Error("Failed query", { cause: Object.assign(new Error("called off"), { code }) });

async function failing(times: number, error: Error) {
  let runs = 0;
  const result = await atomic(async () => {
    runs += 1;
    await (await getDb()).insert(rateLimits).values({ bucket: `atomic-${runs}`, windowStart: new Date(), count: 1 });
    if (runs <= times) throw error;
    return "saved";
  }).catch((thrown: unknown) => thrown);
  return { runs, result };
}

const kept = async () => {
  const db = await getDb();
  const keys = (await db.select().from(rateLimits)).map((row) => row.bucket).filter((key) => key.startsWith("atomic-"));
  await db.delete(rateLimits);
  return keys;
};

describe("atomic", () => {
  it.each(["40001", "40P01"])("tries again after %s, keeping only the try that worked", async (code) => {
    expect(await failing(2, calledOff(code))).toEqual({ runs: 3, result: "saved" });
    expect(await kept()).toEqual(["atomic-3"]);
  });

  it("gives up after four tries, saving nothing", async () => {
    const error = calledOff("40001");
    expect(await failing(10, error)).toEqual({ runs: 4, result: error });
    expect(await kept()).toEqual([]);
  });

  it("doesn't repeat anything else that goes wrong", async () => {
    for (const error of [calledOff("23505"), new Error("not a database error")]) {
      expect(await failing(1, error)).toEqual({ runs: 1, result: error });
    }
    expect(await kept()).toEqual([]);
  });
});
