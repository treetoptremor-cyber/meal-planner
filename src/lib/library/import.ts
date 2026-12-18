import { mine } from "@/lib/auth/current-user";
// Importing a recipe file. The browser sends the file's lines in chunks, and each line becomes a
// card or a skipped line with its reason. When the upload is done, the AI reads every recipe it
// hasn't read before: as one batch job where the provider has batch mode, otherwise as ordinary
// calls while the import screen is open. Nothing is fetched.
import { createHash } from "node:crypto";
import { and, desc, eq, inArray, isNull, lt, or } from "drizzle-orm";
import { z } from "zod";
import { AiAllowanceError, AiError, AiRateLimitError, getAi, type AiAdapter, type AiBatch, type AiBatchAnswer } from "@/lib/adapters/ai";
import { FetchError } from "@/lib/adapters/fetcher";
import { getDb } from "@/lib/db";
import { deletedLinks, imports, libraryCards } from "@/lib/db/schema";
import { UserError } from "@/lib/errors";
import {
  extractRecipes,
  inputOf,
  LIBRARY_EXTRACT_PURPOSE,
  PROMPT_VERSION,
  promptFor,
  resultsOf,
  schemaFor,
  type Extraction,
  type LinkContent,
} from "./extract";
import { MAX_RECIPE_BYTES, recipeFields, sourceFromFields } from "./fields";
import { normalizeLink, readLink, type Link } from "./links";
import { recipeContent, storedContent, unreadFields, type RecipeSource } from "./recipe";
import { keyOfLink, readUpdate, stateOfCard, type CardRow } from "./store";
import type { ImportCounts, ImportRead, ImportView, ReadRequest, SkippedLine } from "./types";

export const IMPORT_LIMITS = {
  linesPerChunk: 500,
  /** Kept under the hosting's 4.5 MB request limit. */
  chunkBytes: 4 * 1024 * 1024,
  /** Recipes in one AI request. One answer has to hold them all, at about 550 tokens each. */
  perRequest: 10,
  /** And fewer if their lines are long. */
  requestChars: 40_000,
  /** Ordinary calls made by one "run" request, unless it asks for another number. */
  callsAtOnce: 2,
  /** Requests of a finished batch job taken in by one look at it, so a huge job doesn't outlast a request. */
  collectAtOnce: 60,
  skippedKept: 10_000,
} as const;

/** Why a line didn't become a card. */
export const SKIP_REASONS = {
  json: "Bad JSON",
  incomplete: "No link or title",
  unsafe: "Unsafe link",
  big: "Too big (over 16 KB)",
  deleted: "You deleted this recipe before",
} as const;

export const NO_INGREDIENTS = "No ingredients yet";

/** A running request older than this is taken to have died with its server. */
const STALE_MS = 5 * 60_000;

// ---------------------------------------------------------------------------- the lines

export const startBody = z.strictObject({
  fileName: z.string().trim().min(1).max(300),
  /** Recipes deleted earlier may come back. */
  bringBack: z.boolean().optional(),
});

export const chunkBody = z.strictObject({
  /** Counted from 0, so a chunk that is sent again is recognized. */
  chunk: z.number().int().min(0).max(1_000_000),
  lines: z
    .array(
      z.strictObject({
        /** 1-based, in the file. */
        line: z.number().int().min(1).max(100_000_000),
        text: z.string().optional(),
        /** The browser found the line too long to be worth sending. */
        tooBig: z.boolean().optional(),
      }),
    )
    .max(IMPORT_LIMITS.linesPerChunk),
});
type ChunkLine = z.infer<typeof chunkBody>["lines"][number];

type Parsed =
  | { line: number; skip: string; label?: string }
  | { line: number; link: Link; key: string; source: RecipeSource; hash: string };

const hashOf = (content: LinkContent) => createHash("sha256").update(JSON.stringify(content)).digest("hex");

const short = (text: unknown) => (typeof text === "string" && text.trim() ? text.trim().slice(0, 120) : undefined);

function parseLine(entry: ChunkLine): Parsed {
  const { line } = entry;
  const text = entry.text ?? "";
  if (entry.tooBig || Buffer.byteLength(text, "utf8") > MAX_RECIPE_BYTES) return { line, skip: SKIP_REASONS.big };
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    return { line, skip: SKIP_REASONS.json };
  }
  if (typeof value !== "object" || value === null || Array.isArray(value)) return { line, skip: SKIP_REASONS.incomplete };
  const raw = value as Record<string, unknown>;
  // Ingredients written as one string are still a list of lines; anything else is no list.
  const ingredients = typeof raw.ingredients === "string" ? raw.ingredients.split(/\r?\n/) : Array.isArray(raw.ingredients) ? raw.ingredients : null;
  const parsed = recipeFields.safeParse({ ...raw, ingredients });
  const url = parsed.success ? parsed.data.url?.trim() : undefined;
  const title = parsed.success ? parsed.data.title?.trim() : undefined;
  if (!parsed.success || !url || !title) return { line, skip: SKIP_REASONS.incomplete, label: short(raw.title) ?? short(raw.url) };
  if (/^[a-z][a-z0-9+.-]*:/i.test(url) && !/^https?:/i.test(url)) return { line, skip: SKIP_REASONS.unsafe, label: short(title) };
  let link: Link;
  let key: string;
  try {
    link = readLink(url);
    key = normalizeLink(link.url);
  } catch (error) {
    if (!(error instanceof FetchError) && !(error instanceof TypeError)) throw error;
    return { line, skip: SKIP_REASONS.unsafe, label: short(title) };
  }
  const source = sourceFromFields(parsed.data);
  // A "title" that is really cooking steps is no title.
  if (!source.title) return { line, skip: SKIP_REASONS.incomplete, label: short(url) };
  return { line, link, key, source, hash: hashOf(recipeContent(source)) };
}

const cardValues = (entry: Extract<Parsed, { key: string }>) => ({
  ...unreadFields(entry.source),
  sourceUrl: entry.link.url,
  normalizedLink: entry.key,
  sourceType: "import" as const,
  importHash: entry.hash,
  readProblem: entry.source.lines.length ? null : NO_INGREDIENTS,
});

// ---------------------------------------------------------------------------- the import itself

type ImportRow = typeof imports.$inferSelect;

const emptyRead = (): ImportRead => ({ mode: null, requests: [], pending: [], chunks: [] });
const noCounts = (): ImportCounts => ({ lines: 0, new: 0, already: 0, filled: 0, skipped: 0 });

type RequestStatus = ReadRequest["status"];
/** A request that hasn't come to an end: its recipes are with the AI, or due to go to it. */
const UNSETTLED: readonly RequestStatus[] = ["pending", "running", "invalid"];

function viewOf(row: ImportRow): ImportView {
  const read = row.read ?? emptyRead();
  const counted = read.requests.filter((request) => request.status !== "replaced");
  const cards = (statuses: readonly RequestStatus[]) =>
    counted.filter((request) => statuses.includes(request.status)).reduce((sum, request) => sum + request.cards.length, 0);
  // Recipes of a closed upload whose read hasn't been asked for yet.
  const unasked = read.mode === null ? read.pending.length : 0;
  return {
    id: row.id,
    fileName: row.fileName,
    startedAt: row.startedAt.toISOString(),
    finished: row.finishedAt !== null,
    counts: row.counts,
    read: row.finishedAt
      ? {
          mode: read.mode,
          total: cards([...UNSETTLED, "done", "failed"]) + unasked,
          done: cards(["done"]),
          failed: cards(["failed"]),
          waiting: cards(UNSETTLED) + unasked,
          problem: counted.find((request) => request.status === "failed")?.problem ?? null,
        }
      : null,
  };
}

async function find(id: number): Promise<ImportRow> {
  const [row] = await (await getDb()).select().from(imports).where(mine(imports, eq(imports.id, id)));
  if (!row) throw new UserError("That import is no longer here.", 404);
  return row;
}

export async function startImport(body: z.infer<typeof startBody>): Promise<ImportView> {
  const [row] = await (await getDb())
    .insert(imports)
    .values({ fileName: body.fileName, bringBack: body.bringBack ?? false, counts: noCounts(), skipped: [], read: emptyRead() })
    .returning();
  return viewOf(row);
}

export async function getImport(id: number): Promise<ImportView> {
  return viewOf(await find(id));
}

/** The latest imports, newest first. */
export async function listImports(): Promise<ImportView[]> {
  const rows = await (await getDb()).select().from(imports).where(mine(imports)).orderBy(desc(imports.id)).limit(10);
  return rows.map(viewOf);
}

/** The skipped lines of an import, as a text file to download. */
export async function skippedReport(id: number): Promise<{ fileName: string; text: string }> {
  const row = await find(id);
  const lines = row.skipped.map((entry) => `Line ${entry.line}: ${entry.reason}${entry.label ? ` - ${entry.label}` : ""}`);
  return { fileName: `${row.fileName.replace(/\.[^.]*$/, "") || "import"}-skipped.txt`, text: `${lines.join("\n")}\n` };
}

/** Takes in one chunk of lines: every line becomes a new card, fills one in, is already there, or is skipped. */
export async function addLines(id: number, body: z.infer<typeof chunkBody>): Promise<ImportView> {
  const parsed = body.lines.map(parseLine);
  const good = parsed.filter((entry): entry is Extract<Parsed, { key: string }> => "key" in entry);
  const db = await getDb();
  return db.transaction(async (tx) => {
    const [row] = await tx.select().from(imports).where(mine(imports, eq(imports.id, id))).for("update");
    if (!row) throw new UserError("That import is no longer here.", 404);
    const read = row.read ?? emptyRead();
    if (read.chunks.includes(body.chunk)) return viewOf(row);
    if (row.finishedAt) throw new UserError("That import has already finished.");

    const keys = [...new Set(good.map((entry) => entry.key))];
    const urls = [...new Set(good.map((entry) => entry.link.url))];
    const existing = keys.length
      ? await tx
          .select()
          .from(libraryCards)
          .where(or(inArray(libraryCards.normalizedLink, keys), inArray(libraryCards.sourceUrl, urls)))
      : [];
    const byKey = new Map<string, CardRow>();
    for (const card of existing) {
      const key = card.normalizedLink ?? (card.sourceUrl ? keyOfLink(card.sourceUrl) : null);
      if (key) byKey.set(key, card);
    }
    const deleted = new Set(
      keys.length
        ? (await tx.select().from(deletedLinks).where(inArray(deletedLinks.normalizedLink, keys))).map((entry) => entry.normalizedLink)
        : [],
    );

    const counts: ImportCounts = { ...row.counts };
    const skipped: SkippedLine[] = [...row.skipped];
    const pending = [...read.pending];
    const inserts = new Map<string, ReturnType<typeof cardValues>>();
    const skip = (line: number, reason: string, label?: string) => {
      counts.skipped++;
      if (skipped.length < IMPORT_LIMITS.skippedKept) skipped.push({ line, reason, ...(label ? { label } : {}) });
    };

    for (const entry of parsed) {
      counts.lines++;
      if ("skip" in entry) {
        skip(entry.line, entry.skip, entry.label);
        continue;
      }
      const waiting = inserts.get(entry.key);
      if (waiting) {
        // The same recipe twice in one file: a line with ingredients beats one without.
        if (!waiting.sourceLines.length && entry.source.lines.length) inserts.set(entry.key, cardValues(entry));
        counts.already++;
        continue;
      }
      const card = byKey.get(entry.key);
      if (card) {
        const state = stateOfCard(card);
        // Only a card with no ingredients yet is filled in, never one the user has edited.
        const fill =
          !card.edited && entry.source.lines.length > 0 && (state === "blank" || (state === "unread" && card.importHash !== entry.hash));
        if (!fill) {
          counts.already++;
          continue;
        }
        const values = unreadFields(entry.source);
        const [filled] = await tx
          .update(libraryCards)
          .set({ ...values, importHash: entry.hash, readProblem: null, macrosPerServing: null })
          .where(and(eq(libraryCards.id, card.id), eq(libraryCards.aiRead, false), eq(libraryCards.edited, false)))
          .returning();
        if (filled) {
          counts.filled++;
          pending.push(filled.id);
          byKey.set(entry.key, filled);
        } else {
          counts.already++;
        }
        continue;
      }
      if (deleted.has(entry.key) && !row.bringBack) {
        skip(entry.line, SKIP_REASONS.deleted, short(entry.source.title));
        continue;
      }
      inserts.set(entry.key, cardValues(entry));
      counts.new++;
    }

    if (inserts.size) {
      const created = await tx
        .insert(libraryCards)
        .values([...inserts.values()])
        .onConflictDoNothing()
        .returning({ id: libraryCards.id, lines: libraryCards.sourceLines, key: libraryCards.normalizedLink });
      // Saved by something else in the meantime.
      counts.new -= inserts.size - created.length;
      counts.already += inserts.size - created.length;
      pending.push(...created.filter((card) => card.lines.length).map((card) => card.id));
      const back = created.flatMap((card) => (card.key && deleted.has(card.key) ? [card.key] : []));
      if (back.length) await tx.delete(deletedLinks).where(inArray(deletedLinks.normalizedLink, back));
    }

    const [updated] = await tx
      .update(imports)
      .set({ counts, skipped, read: { ...read, pending, chunks: [...read.chunks, body.chunk] } })
      .where(mine(imports, eq(imports.id, id)))
      .returning();
    return viewOf(updated);
  });
}

// ---------------------------------------------------------------------------- the AI read

async function cardsOf(ids: readonly number[]): Promise<Map<number, CardRow>> {
  if (!ids.length) return new Map();
  const rows = await (await getDb()).select().from(libraryCards).where(inArray(libraryCards.id, [...ids]));
  return new Map(rows.map((row) => [row.id, row]));
}

/** Gives one card its answer, if it is still waiting for one. */
async function give(card: CardRow, found: Extraction): Promise<void> {
  await (await getDb())
    .update(libraryCards)
    .set(readUpdate(card, found))
    .where(and(eq(libraryCards.id, card.id), eq(libraryCards.aiRead, false)));
}

/** Gives the cards any answers already stored, and groups the rest into requests of up to 10. */
async function requestsFor(ids: readonly number[], ai: AiAdapter): Promise<ReadRequest[]> {
  const cards = [...(await cardsOf(ids)).values()].filter((card) => stateOfCard(card) === "unread");
  cards.sort((a, b) => a.id - b.id);
  const contents = cards.map(storedContent);
  const stored = await ai.stored<Extraction>(LIBRARY_EXTRACT_PURPOSE, PROMPT_VERSION, contents.map(inputOf));
  const requests: ReadRequest[] = [];
  let chars = 0;
  for (const [index, card] of cards.entries()) {
    const found = stored[index];
    if (found) {
      await give(card, found);
      continue;
    }
    const size = JSON.stringify(contents[index]).length;
    let last = requests.at(-1);
    if (!last || last.cards.length >= IMPORT_LIMITS.perRequest || chars + size > IMPORT_LIMITS.requestChars) {
      last = { cards: [], sent: [], status: "pending" };
      requests.push(last);
      chars = 0;
    }
    last.cards.push(card.id);
    last.sent.push(hashOf(contents[index]));
    chars += size;
  }
  return requests;
}

const requestId = (index: number) => `request-${index + 1}`;

/**
 * Hands requests over as one batch job, and returns the job's id. `from` is the first one's place
 * among the import's requests, which is how each answer is found again.
 */
async function submitJob(batch: AiBatch, requests: readonly ReadRequest[], from: number): Promise<string> {
  const cards = await cardsOf(requests.flatMap((request) => request.cards));
  const items = requests.map((request, index) => {
    const contents = request.cards.map((card) => storedContent(cards.get(card)!));
    const { instructions, input, schema } = promptFor(contents);
    return { id: requestId(from + index), prompt: { instructions, input }, schema };
  });
  return batch.submit(LIBRARY_EXTRACT_PURPOSE, items);
}

/** Sends new requests off: as one batch job where there is batch mode, otherwise to wait for "run". */
async function begin(id: number, before: ReadRequest[], fresh: ReadRequest[], ai: AiAdapter): Promise<ImportView> {
  const db = await getDb();
  const requests = [...before, ...fresh];
  let batchId: string | null = null;
  let mode: ImportRead["mode"] = null;
  if (fresh.length && ai.batch) {
    mode = "batch";
    try {
      batchId = await submitJob(ai.batch, fresh, before.length);
    } catch (error) {
      if (!(error instanceof AiError)) throw error;
      for (const request of fresh) Object.assign(request, { status: "failed", problem: error.message });
    }
  } else if (fresh.length) {
    mode = "calls";
  }
  const [row] = await db
    .update(imports)
    .set({
      read: { mode, requests, pending: [], chunks: (await find(id)).read?.chunks ?? [] },
      batchId,
      batchStatus: batchId ? "running" : null,
    })
    .where(mine(imports, eq(imports.id, id)))
    .returning();
  return viewOf(row);
}

/** The upload is over: every recipe in it that the AI hasn't read is sent, in one job. */
export async function finishImport(id: number, ai: AiAdapter = getAi()): Promise<ImportView> {
  const db = await getDb();
  const [row] = await db
    .update(imports)
    .set({ finishedAt: new Date() })
    .where(mine(imports, and(eq(imports.id, id), isNull(imports.finishedAt))))
    .returning();
  // Finished already, by an earlier try at this same request.
  if (!row) return viewOf(await find(id));
  // An upload that was cut off never asked for its recipes to be read, and importing the file
  // again finds them already here. They go with this one.
  const left = await db.transaction(async (tx) => {
    const cut = await tx
      .select()
      .from(imports)
      .where(mine(imports, and(isNull(imports.finishedAt), lt(imports.id, id))))
      .for("update");
    if (cut.length) {
      await tx
        .update(imports)
        .set({ finishedAt: new Date(), read: emptyRead() })
        .where(mine(imports, inArray(imports.id, cut.map((other) => other.id))));
    }
    return cut.flatMap((other) => other.read?.pending ?? []);
  });
  return begin(id, [], await requestsFor([...new Set([...(row.read?.pending ?? []), ...left])], ai), ai);
}

/** A request with a change made to it. When it was taken, and what went wrong, belong to the state it leaves. */
function changed(request: ReadRequest, change: Partial<ReadRequest>): ReadRequest {
  const { since: _since, problem: _problem, ...rest } = request;
  void _since;
  void _problem;
  return { ...rest, ...change };
}

/** Changes some of an import's requests, leaving what other requests to the server did to the rest. */
async function settle(id: number, changes: Map<number, Partial<ReadRequest>>): Promise<void> {
  const db = await getDb();
  await db.transaction(async (tx) => {
    const [row] = await tx.select().from(imports).where(mine(imports, eq(imports.id, id))).for("update");
    if (!row) throw new UserError("That import is no longer here.", 404);
    const read = row.read ?? emptyRead();
    const requests = read.requests.map((request, index) => {
      const change = changes.get(index);
      return change ? changed(request, change) : request;
    });
    await tx.update(imports).set({ read: { ...read, requests } }).where(mine(imports, eq(imports.id, id)));
  });
}

/**
 * Takes in what became of requests of a batch job. Only requests still in one of the `from` states
 * change, and none do if the import has gone on to another job since `seen` was read, so two looks
 * at the same job come to the same thing. The job is running until every request has come to an end.
 */
async function settleJob(
  seen: ImportRow,
  changes: Map<number, Partial<ReadRequest>>,
  ended: "finished" | "failed",
  from: readonly RequestStatus[] = ["pending"],
): Promise<ImportRow> {
  const db = await getDb();
  return db.transaction(async (tx) => {
    const [row] = await tx.select().from(imports).where(mine(imports, eq(imports.id, seen.id))).for("update");
    if (!row) throw new UserError("That import is no longer here.", 404);
    if (!row.read || row.batchId !== seen.batchId) return row;
    const requests = row.read.requests.map((request, index) => {
      const change = changes.get(index);
      return change && from.includes(request.status) ? changed(request, change) : request;
    });
    const batchStatus = requests.some((request) => UNSETTLED.includes(request.status)) ? "running" : ended;
    const [updated] = await tx
      .update(imports)
      .set({ read: { ...row.read, requests }, batchStatus })
      .where(mine(imports, eq(imports.id, seen.id)))
      .returning();
    return updated;
  });
}

type BatchAnswers = Extract<AiBatchAnswer, { status: "finished" }>["answers"];

/** Gives the cards of these requests what their job answered for them, and says how each request came out. */
async function takeIn(open: readonly [number, ReadRequest][], answers: BatchAnswers, ai: AiAdapter): Promise<Map<number, Partial<ReadRequest>>> {
  const cards = await cardsOf(open.flatMap(([, request]) => request.cards));
  const changes = new Map<number, Partial<ReadRequest>>();
  for (const [index, request] of open) {
    const result = answers.get(requestId(index));
    if (!result || "error" in result) {
      changes.set(
        index,
        result?.invalid && !request.retry
          ? { status: "invalid" }
          : { status: "failed", problem: "The AI didn't return a usable answer for these recipes." },
      );
      continue;
    }
    // Cards deleted or rewritten since the job went off have no use for their answer.
    const contents = request.cards.map((id): LinkContent => {
      const card = cards.get(id);
      return card ? storedContent(card) : { kind: "recipe-data", title: "", ingredientLines: [] };
    });
    const found = resultsOf(result.output as z.infer<ReturnType<typeof schemaFor>>, contents);
    for (const [position, id] of request.cards.entries()) {
      const card = cards.get(id);
      if (!card || hashOf(contents[position]) !== request.sent[position]) continue;
      await ai.store(LIBRARY_EXTRACT_PURPOSE, PROMPT_VERSION, inputOf(contents[position]), found[position]);
      if (stateOfCard(card) === "unread") await give(card, found[position]);
    }
    changes.set(index, { status: "done" });
  }
  return changes;
}

/** Requests whose recipes this server request has taken, to send them again. */
interface Taken {
  id: number;
  /** When they were taken, which is also how it knows they are still its own. */
  since: number;
  indexes: ReadonlySet<number>;
  requests: ReadRequest[];
  /** Where new requests for their recipes will go among the import's requests. */
  from: number;
}

/**
 * Takes the requests that wait for their retry, once nothing of their job is still to be collected,
 * so two looks don't both send them. Ones taken by a server request that died are taken again.
 */
async function takeInvalid(id: number): Promise<Taken | null> {
  const db = await getDb();
  return db.transaction(async (tx) => {
    const [row] = await tx.select().from(imports).where(mine(imports, eq(imports.id, id))).for("update");
    if (!row?.read || row.batchStatus !== "running") return null;
    const { read } = row;
    if (read.requests.some((request) => request.status === "pending")) return null;
    const since = Date.now();
    const taken = [...read.requests.entries()].filter(
      ([, request]) => request.status === "invalid" || (request.status === "running" && since - (request.since ?? 0) > STALE_MS),
    );
    if (!taken.length) return null;
    const indexes = new Set(taken.map(([index]) => index));
    const requests = read.requests.map((request, index) => (indexes.has(index) ? changed(request, { status: "running", since }) : request));
    await tx.update(imports).set({ read: { ...read, requests } }).where(mine(imports, eq(imports.id, id)));
    return { id, since, indexes, requests: taken.map(([, request]) => request), from: requests.length };
  });
}

/**
 * Lets go of taken requests: their recipes have gone into new requests of a new job, or the
 * requests become what `change` says. Nothing happens if they were taken again in the meantime.
 */
async function release(
  taken: Taken,
  outcome: { fresh: readonly ReadRequest[]; batchId: string | null } | { change: Partial<ReadRequest> },
): Promise<ImportRow> {
  const db = await getDb();
  return db.transaction(async (tx) => {
    const [row] = await tx.select().from(imports).where(mine(imports, eq(imports.id, taken.id))).for("update");
    if (!row) throw new UserError("That import is no longer here.", 404);
    const read = row.read ?? emptyRead();
    const stillTaken = (request: ReadRequest | undefined) => request?.status === "running" && request.since === taken.since;
    if (![...taken.indexes].every((index) => stillTaken(read.requests[index]))) return row;
    const change = "change" in outcome ? outcome.change : { status: "replaced" as const };
    const requests = read.requests.map((request, index) => (taken.indexes.has(index) ? changed(request, change) : request));
    if ("fresh" in outcome) requests.push(...outcome.fresh);
    const open = requests.some((request) => UNSETTLED.includes(request.status));
    const [updated] = await tx
      .update(imports)
      .set({
        read: { ...read, requests },
        batchStatus: open ? "running" : "change" in outcome ? "failed" : "finished",
        ...("batchId" in outcome && outcome.batchId ? { batchId: outcome.batchId } : {}),
      })
      .where(mine(imports, eq(imports.id, taken.id)))
      .returning();
    return updated;
  });
}

/** The cards of these requests that still hold the recipe that was sent. One rewritten since is a later import's to send. */
async function stillAsSent(requests: readonly ReadRequest[]): Promise<number[]> {
  const cards = await cardsOf(requests.flatMap((request) => request.cards));
  return requests.flatMap((request) =>
    request.cards.filter((id, position) => {
      const card = cards.get(id);
      return !!card && hashOf(storedContent(card)) === request.sent[position];
    }),
  );
}

/**
 * The one retry for answers that didn't match the schema (plan §3, invariant 4): the recipes they
 * were for go off again, all together as one more batch job.
 */
async function retryInvalid(id: number, ai: AiAdapter, batch: AiBatch): Promise<ImportView> {
  const taken = await takeInvalid(id);
  if (!taken) return viewOf(await find(id));
  try {
    const fresh = (await requestsFor(await stillAsSent(taken.requests), ai)).map((request): ReadRequest => ({ ...request, retry: true }));
    const batchId = fresh.length ? await submitJob(batch, fresh, taken.from) : null;
    return viewOf(await release(taken, { fresh, batchId }));
  } catch (error) {
    if (error instanceof AiError && !(error instanceof AiRateLimitError)) {
      return viewOf(await release(taken, { change: { status: "failed", problem: error.message } }));
    }
    // Nothing was sent, so they still wait for their retry, which a later look makes.
    const view = viewOf(await release(taken, { change: { status: "invalid" } }));
    if (error instanceof AiRateLimitError) return { ...view, retryAfter: error.retryAfterSeconds };
    throw error;
  }
}

/**
 * Collects a batch job's answers, if it has finished. Once all of them are in, recipes whose answer
 * was invalid are sent once more. Only if that answer is invalid too do they wait for Read again.
 */
async function collect(row: ImportRow, ai: AiAdapter): Promise<ImportView> {
  const requests = [...(row.read ?? emptyRead()).requests.entries()];
  if (!ai.batch) {
    const problem = "The AI settings changed while this file was being read. Tap Read again.";
    const open = requests.filter(([, request]) => UNSETTLED.includes(request.status));
    return viewOf(await settleJob(row, new Map(open.map(([index]) => [index, { status: "failed", problem }])), "failed", UNSETTLED));
  }
  const waiting = requests.filter(([, request]) => request.status === "pending");
  if (waiting.length) {
    // The job's answers stay with the provider, so what isn't taken in now is taken in next time.
    const open = waiting.slice(0, IMPORT_LIMITS.collectAtOnce);
    const schemas = new Map(open.map(([index, request]) => [requestId(index), schemaFor(request.cards.length)]));
    const answer = await ai.batch.check(LIBRARY_EXTRACT_PURPOSE, row.batchId!, schemas);
    if (answer.status === "running") return viewOf(row);
    const settled =
      answer.status === "failed"
        ? await settleJob(row, new Map(waiting.map(([index]) => [index, { status: "failed", problem: answer.error }])), "failed")
        : await settleJob(row, await takeIn(open, answer.answers, ai), "finished");
    if (!settled.read?.requests.some((request) => request.status === "invalid")) return viewOf(settled);
  }
  return retryInvalid(row.id, ai, ai.batch);
}

/** Takes up to `max` waiting requests for this server request to run, so two screens don't send the same one. */
async function claim(id: number, max: number): Promise<[number, ReadRequest][]> {
  const db = await getDb();
  return db.transaction(async (tx) => {
    const [row] = await tx.select().from(imports).where(mine(imports, eq(imports.id, id))).for("update");
    const read = row?.read;
    if (!read) return [];
    const now = Date.now();
    const taken = [...read.requests.entries()]
      .filter(([, request]) => request.status === "pending" || (request.status === "running" && now - (request.since ?? 0) > STALE_MS))
      .slice(0, max);
    if (!taken.length) return [];
    const indexes = new Set(taken.map(([index]) => index));
    const requests = read.requests.map((request, index) => (indexes.has(index) ? { ...request, status: "running" as const, since: now } : request));
    await tx.update(imports).set({ read: { ...read, requests } }).where(mine(imports, eq(imports.id, id)));
    return taken;
  });
}

/** Runs a few of the waiting requests as ordinary calls. */
async function runCalls(row: ImportRow, max: number, ai: AiAdapter): Promise<ImportView> {
  const taken = await claim(row.id, max);
  const changes = new Map<number, Partial<ReadRequest>>();
  let retryAfter = 0;
  await Promise.all(
    taken.map(async ([index, request]) => {
      try {
        const cards = [...(await cardsOf(request.cards)).values()].filter((card) => stateOfCard(card) === "unread");
        if (cards.length) {
          const found = await extractRecipes(cards.map(storedContent), ai);
          for (const [position, card] of cards.entries()) await give(card, found[position]);
        }
        changes.set(index, { status: "done" });
      } catch (error) {
        // A minute's limit is waited out. A day's isn't: the request says why and can be read again later.
        if (error instanceof AiRateLimitError && !(error instanceof AiAllowanceError)) {
          retryAfter = Math.max(retryAfter, error.retryAfterSeconds);
          changes.set(index, { status: "pending" });
        } else if (error instanceof AiError) {
          changes.set(index, { status: "failed", problem: error.message });
        } else {
          changes.set(index, { status: "pending" });
          throw error;
        }
      }
    }),
  ).finally(async () => {
    if (changes.size) await settle(row.id, changes);
  });
  const view = viewOf(await find(row.id));
  return retryAfter ? { ...view, retryAfter } : view;
}

/** Asks for the read of an upload whose last request died after closing it and before asking. */
async function resume(row: ImportRow, ai: AiAdapter): Promise<ImportView> {
  // Only one caller gets it, so two open screens don't send the job twice.
  const [claimed] = await (await getDb())
    .update(imports)
    .set({ finishedAt: new Date() })
    .where(mine(imports, and(eq(imports.id, row.id), eq(imports.finishedAt, row.finishedAt!))))
    .returning();
  if (!claimed) return viewOf(await find(row.id));
  return begin(row.id, [], await requestsFor(claimed.read?.pending ?? [], ai), ai);
}

/**
 * Moves an import's AI read along: collects a batch job that has finished, or runs a few of the
 * waiting requests as ordinary calls. The import screen calls this while it is open.
 */
export async function advanceImport(id: number, max: number = IMPORT_LIMITS.callsAtOnce, ai: AiAdapter = getAi()): Promise<ImportView> {
  const row = await find(id);
  if (!row.finishedAt || !row.read) return viewOf(row);
  if (row.read.mode === null && row.read.pending.length && Date.now() - row.finishedAt.getTime() > STALE_MS) return resume(row, ai);
  if (row.read.mode === "batch") return row.batchId && row.batchStatus === "running" ? collect(row, ai) : viewOf(row);
  if (row.read.mode === "calls") return runCalls(row, max, ai);
  return viewOf(row);
}

/** Looks for the answers of every batch job that is still out. Called while the Library is open. */
export async function collectImports(ai: AiAdapter = getAi()): Promise<{ waiting: number; changed: boolean }> {
  const db = await getDb();
  const rows = await db.select().from(imports).where(mine(imports, eq(imports.batchStatus, "running")));
  let waiting = 0;
  let changed = false;
  for (const row of rows) {
    const view = await collect(row, ai);
    waiting += view.read?.waiting ?? 0;
    if ((view.read?.waiting ?? 0) !== (viewOf(row).read?.waiting ?? 0)) changed = true;
  }
  return { waiting, changed };
}

/** Sends the recipes of the requests that failed, and only those, again. */
export async function readImportAgain(id: number, ai: AiAdapter = getAi()): Promise<ImportView> {
  const row = await find(id);
  const read = row.read;
  if (!row.finishedAt || !read) throw new UserError("That import hasn't finished uploading.");
  if (row.batchStatus === "running") throw new UserError("The AI is still reading this file. Try again when it has finished.");
  const failed = read.requests.filter((request) => request.status === "failed");
  if (!failed.length) throw new UserError("Nothing is waiting to be read again.");
  const before = read.requests.map((request): ReadRequest => (request.status === "failed" ? { ...request, status: "replaced" } : request));
  return begin(id, before, await requestsFor(failed.flatMap((request) => request.cards), ai), ai);
}
