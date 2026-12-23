import type { z } from "zod";
import { currentUserIdOrNull, OWNER_ID } from "@/lib/auth/current-user";
import { getCache, TTL, type Cache } from "@/lib/cache";
import { getDb, type Db } from "@/lib/db";
import { aiCalls } from "@/lib/db/schema";
import { readEnv } from "@/lib/env";
import { storable } from "@/lib/storable";
import { callCounters } from "../counter";
import { adapterMode } from "../mode";
import { takeAiSlot, type Refusal } from "./limit";
import { mockAi, mockAiBatchTransport, mockAiTransport } from "./mock";
import { liveAi, type LiveAi } from "./providers";
import type { AiBatchTransport, AiPrompt } from "./types";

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
  /** Which allowance the call comes out of, where that isn't the one for its purpose. */
  countAs?: string;
}

/** One request of a batch job, before it is sent. */
export interface AiBatchRequest {
  id: string;
  prompt: Omit<AiPrompt, "purpose">;
  schema: z.ZodType;
}

/**
 * What has become of a batch job. A request with no usable answer has an `error`. It is also
 * `invalid` when an answer did come back and doesn't match the schema, which is what earns one retry.
 */
export type AiBatchAnswer =
  | { status: "running" }
  | { status: "finished"; answers: Map<string, { output: unknown } | { error: string; invalid?: true }> }
  | { status: "failed"; error: string };

export interface AiBatch {
  /** Hands over every request as one job, and returns the job's id. */
  submit(purpose: string, requests: readonly AiBatchRequest[]): Promise<string>;
  /** Looks at a job. Answers are validated against the schemas given. */
  check(purpose: string, id: string, schemas: Map<string, z.ZodType>): Promise<AiBatchAnswer>;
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

/** Someone other than the owner has no AI requests left for the day. */
export class AiAllowanceError extends AiRateLimitError {
  constructor(message: string, retryAfterSeconds: number) {
    super(message, retryAfterSeconds);
    this.name = "AiAllowanceError";
  }
}

const refusal = ({ message, retryAfterSeconds, allowance }: Refusal) =>
  new (allowance ? AiAllowanceError : AiRateLimitError)(message, retryAfterSeconds);

export interface AiAdapter {
  mode: "live" | "mock";
  model: string;
  calls: (typeof callCounters)["ai"];
  /** One cached, schema-validated AI call. Throws `AiError` with a user-readable message. */
  generate<S extends z.ZodType>(request: AiRequest<S>): Promise<z.infer<S>>;
  /** At most one call, for the uncached items only. Results are in item order. */
  generatePerItem<I, S extends z.ZodType, O>(request: AiPerItemRequest<I, S, O>): Promise<O[]>;
  /** The stored answers for these items, undefined where there is none. Makes no call. */
  stored<O>(purpose: string, promptVersion: string, inputs: readonly unknown[]): Promise<(O | undefined)[]>;
  /** Stores one item's answer, as `generatePerItem` would, for answers that came from a batch job. */
  store(purpose: string, promptVersion: string, input: unknown, value: unknown): Promise<void>;
  /** The provider's batch mode, or null where it has none. */
  batch: AiBatch | null;
}

export function getAi(deps: { cache?: Cache; db?: () => Promise<Db> } = {}): AiAdapter {
  const mode = adapterMode("ai");
  // Incomplete settings are reported when a call is made, so pages that only ask for the mode still load.
  const { model, transport, problem, batch: batchTransport }: LiveAi =
    mode === "live"
      ? liveAi(readEnv("AI_API_KEY")!)
      : { model: "mock", transport: mockAiTransport, batch: mockAi.batchMode ? mockAiBatchTransport : undefined };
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
  async function callValidated<S extends z.ZodType>(request: AiRequest<S>, countAs = request.purpose): Promise<z.infer<S>> {
    if (problem) throw new AiError(problem);
    const refused = await takeAiSlot(await db(), countAs);
    if (refused) throw refusal(refused);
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

  function batchOf(jobs: AiBatchTransport): AiBatch {
    return {
      async submit(purpose, requests) {
        if (problem) throw new AiError(problem);
        const refused = await takeAiSlot(await db(), purpose);
        if (refused) throw refusal(refused);
        const started = Date.now();
        // One job is one call, however many requests it holds.
        calls.record("batch");
        try {
          const id = await jobs.submit(
            requests.map(({ id, prompt, schema }) => ({ id, prompt: { ...prompt, purpose }, schema })),
          );
          await log({ purpose, latencyMs: Date.now() - started, success: true });
          return id;
        } catch (error) {
          await log({ purpose, latencyMs: Date.now() - started, success: false });
          throw new AiError("The AI service could not take the batch job. Please try again.", { cause: error });
        }
      },
      async check(purpose, id, schemas) {
        let state;
        try {
          state = await jobs.check(id);
        } catch (error) {
          throw new AiError("The AI service could not be reached. Please try again.", { cause: error });
        }
        if (state.status !== "finished") return state;
        const answers = new Map<string, { output: unknown } | { error: string; invalid?: true }>();
        let inputTokens = 0;
        let outputTokens = 0;
        for (const [request, schema] of schemas) {
          const result = state.results.get(request);
          if (!result || "error" in result) {
            answers.set(request, { error: result?.error ?? "No answer came back for this request." });
            continue;
          }
          inputTokens += result.inputTokens;
          outputTokens += result.outputTokens;
          const parsed = schema.safeParse(storable(result.output));
          answers.set(
            request,
            parsed.success ? { output: parsed.data } : { error: "The AI returned an answer the app could not use.", invalid: true },
          );
        }
        const success = [...answers.values()].every((answer) => "output" in answer);
        await log({ purpose, inputTokens, outputTokens, success });
        return { status: "finished", answers };
      },
    };
  }

  return {
    mode,
    model,
    calls,
    // A batch job is one request however much is in it, so it is the owner's alone. Other
    // people's imports are read call by call, and each call counts.
    batch: batchTransport && !problem && currentUserIdOrNull() === OWNER_ID ? batchOf(batchTransport) : null,
    stored: (purpose, promptVersion, inputs) => cache.peek({ service: "ai", purpose, model, promptVersion, ttlMs: TTL.ai }, inputs),
    store: (purpose, promptVersion, input, value) => cache.put({ service: "ai", purpose, model, promptVersion, ttlMs: TTL.ai }, input, value),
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
          const output = await callValidated({ ...request.prompt(missing), purpose, promptVersion }, request.countAs);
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
