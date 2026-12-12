import type { z } from "zod";
import { getCache, TTL, type Cache } from "@/lib/cache";
import { getDb, type Db } from "@/lib/db";
import { aiCalls } from "@/lib/db/schema";
import { readEnv } from "@/lib/env";
import { storable } from "@/lib/storable";
import { callCounters } from "../counter";
import { adapterMode } from "../mode";
import { takeAiSlot } from "./limit";
import { mockAiTransport } from "./mock";
import { liveAi, type LiveAi } from "./providers";
import type { AiPrompt } from "./types";

export { mockAi } from "./mock";
export type { AiImage, AiPrompt } from "./types";

export interface AiRequest<S extends z.ZodType> extends AiPrompt {
  /** Bump whenever the instructions or schema change: it is part of the cache key. */
  promptVersion: string;
  schema: S;
  /** What identifies this request in the cache. Defaults to context, input and images. */
  cacheInput?: unknown;
  /** Defaults to no expiry. */
  ttlMs?: number | null;
  /** Called when the answer came from the cache, so no call was made. */
  onCacheHit?: () => void;
}

/** One AI call answering many items, with each item's answer cached on its own. */
export interface AiPerItemRequest<I, S extends z.ZodType, O> {
  purpose: string;
  promptVersion: string;
  items: readonly I[];
  /** The part of each item that identifies it in the cache. */
  inputOf: (item: I) => unknown;
  /** Builds the single prompt for the items that are not cached. */
  prompt: (missing: I[]) => Omit<AiPrompt, "purpose"> & { schema: S };
  /** Splits the validated answer into one result per item, in item order. */
  resultsOf: (output: z.infer<S>, missing: I[]) => O[];
  /** Defaults to no expiry. */
  ttlMs?: number | null;
}

export class AiError extends Error {
  constructor(message: string, options?: ErrorOptions) {
    super(message, options);
    this.name = "AiError";
  }
}

/** Too many AI requests. Nothing was sent to the AI. */
export class AiRateLimitError extends AiError {
  constructor(
    message: string,
    readonly retryAfterSeconds: number,
  ) {
    super(message);
    this.name = "AiRateLimitError";
  }
}

export interface AiAdapter {
  mode: "live" | "mock";
  model: string;
  calls: (typeof callCounters)["ai"];
  /** One cached, schema-validated AI call. Throws `AiError` with a user-readable message. */
  generate<S extends z.ZodType>(request: AiRequest<S>): Promise<z.infer<S>>;
  /** At most one call, for the uncached items only. Results are in item order. */
  generatePerItem<I, S extends z.ZodType, O>(request: AiPerItemRequest<I, S, O>): Promise<O[]>;
}

export function getAi(deps: { cache?: Cache; db?: () => Promise<Db> } = {}): AiAdapter {
  const mode = adapterMode("ai");
  // Incomplete settings are reported when a call is made, so pages that only ask for the mode still load.
  const { model, transport, problem }: LiveAi =
    mode === "live" ? liveAi(readEnv("AI_API_KEY")!) : { model: "mock", transport: mockAiTransport };
  const cache = deps.cache ?? getCache();
  const db = deps.db ?? getDb;
  const calls = callCounters.ai;

  async function log(entry: Omit<typeof aiCalls.$inferInsert, "model">) {
    try {
      await (await db()).insert(aiCalls).values({ ...entry, model });
    } catch (error) {
      console.error("Could not record AI call:", error instanceof Error ? error.message : error);
    }
  }

  /**
   * Calls the model, validating the answer; one retry if it does not match the schema.
   * Counted once against the rate limit, retry included.
   */
  async function callValidated<S extends z.ZodType>(request: AiRequest<S>): Promise<z.infer<S>> {
    if (problem) throw new AiError(problem);
    const refused = await takeAiSlot(await db());
    if (refused) throw new AiRateLimitError(refused.message, refused.retryAfterSeconds);
    for (let attempt = 1; attempt <= 2; attempt++) {
      const started = Date.now();
      calls.record(request.purpose);
      let result;
      try {
        result = await transport(request, request.schema);
      } catch (error) {
        await log({ purpose: request.purpose, latencyMs: Date.now() - started, success: false });
        throw new AiError("The AI service could not be reached. Please try again.", { cause: error });
      }
      // Cleaned first, so the schema judges what will actually be kept.
      const parsed = request.schema.safeParse(storable(result.output));
      await log({
        purpose: request.purpose,
        inputTokens: result.inputTokens,
        outputTokens: result.outputTokens,
        latencyMs: Date.now() - started,
        success: parsed.success,
      });
      if (parsed.success) return parsed.data;
    }
    throw new AiError("The AI returned an answer the app could not use. Please try again.");
  }

  return {
    mode,
    model,
    calls,
    async generatePerItem<I, S extends z.ZodType, O>(request: AiPerItemRequest<I, S, O>) {
      const { purpose, promptVersion, items } = request;
      if (!items.length) return [];
      const started = Date.now();
      let called = false;
      const values = await cache.fetchBatch<I, O>({
        service: "ai",
        purpose,
        model,
        promptVersion,
        ttlMs: request.ttlMs === undefined ? TTL.ai : request.ttlMs,
        items,
        inputOf: request.inputOf,
        batchSize: items.length,
        loadBatch: async (missing) => {
          called = true;
          const output = await callValidated({ ...request.prompt(missing), purpose, promptVersion });
          return request.resultsOf(output, missing);
        },
      });
      if (!called) await log({ purpose, latencyMs: Date.now() - started, success: true, cached: true });
      return values as O[];
    },
    async generate<S extends z.ZodType>(request: AiRequest<S>) {
      const started = Date.now();
      const { value, cached } = await cache.fetch<z.infer<S>>({
        service: "ai",
        purpose: request.purpose,
        model,
        promptVersion: request.promptVersion,
        input: request.cacheInput ?? {
          context: request.context ?? "",
          input: request.input,
          images: (request.images ?? []).map((image) => image.bytes),
        },
        ttlMs: request.ttlMs === undefined ? TTL.ai : request.ttlMs,
        load: () => callValidated(request),
        parse: (stored) => request.schema.parse(stored),
      });
      if (cached) {
        request.onCacheHit?.();
        await log({ purpose: request.purpose, latencyMs: Date.now() - started, success: true, cached: true });
      }
      return value;
    },
  };
}
