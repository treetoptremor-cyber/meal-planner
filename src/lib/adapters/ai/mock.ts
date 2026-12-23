import { mockBreakfastParse } from "./mock-breakfast";
import { mockIngredientMatch } from "./mock-ingredients";
import { mockLibraryExtract } from "./mock-library";
import { mockPantryParse } from "./mock-pantry";
import { mockPlanMeals } from "./mock-plan";
import { mockQuickLog } from "./mock-quick-log";
import { mockTypedDishes } from "./mock-typed";
import type { AiBatchItem, AiBatchTransport, AiPrompt, AiTransport, AiTransportResult } from "./types";

export type MockAiResponder = unknown | ((prompt: AiPrompt) => unknown);

/** A batch job the mock was handed. */
export interface MockBatch {
  id: string;
  items: AiBatchItem[];
  /** Times it still answers "running" before it finishes. */
  wait: number;
}

interface MockAiState {
  fixed: Map<string, MockAiResponder>;
  queued: Map<string, MockAiResponder[]>;
  prompts: AiPrompt[];
  batches: MockBatch[];
  batchMode: boolean;
  batchWait: number;
}

const MOCK_RULE_TERMS: Record<string, string[]> = {
  sesame: ["tahini", "sesame ginger dressing"],
  peanut: ["peanut brittle"],
  milk: ["paneer", "cream cheese frosting"],
  cilantro: ["coriander leaf"],
};

// Later phases add their default fixtures here, keyed by purpose.
const DEFAULT_FIXTURES: Record<string, MockAiResponder> = {
  smoke: { ok: true },
  "pantry-parse": mockPantryParse,
  "ingredient-match": mockIngredientMatch,
  "library-extract": mockLibraryExtract,
  "plan-meals": mockPlanMeals,
  "quick-log": mockQuickLog,
  "breakfast-parse": mockBreakfastParse,
  "typed-dishes": mockTypedDishes,
  "rule-terms": (prompt: AiPrompt) => {
    const { labels } = JSON.parse(prompt.input) as { labels: string[] };
    return { rules: labels.map((label) => ({ label, terms: MOCK_RULE_TERMS[label] ?? [] })) };
  },
};

const globalMock = globalThis as typeof globalThis & { __mealPlannerMockAi?: MockAiState };
const state: MockAiState = (globalMock.__mealPlannerMockAi ??= {
  fixed: new Map(),
  queued: new Map(),
  prompts: [],
  batches: [],
  batchMode: true,
  batchWait: 0,
});

/** Test controls for the mock AI, including adversarial or invalid responses. */
export const mockAi = {
  setResponse(purpose: string, responder: MockAiResponder) {
    state.fixed.set(purpose, responder);
  },
  /** Queued responses are used once each, in order, before any fixed response. */
  queueResponses(purpose: string, ...responders: MockAiResponder[]) {
    state.queued.set(purpose, [...(state.queued.get(purpose) ?? []), ...responders]);
  },
  /** Every prompt the mock received, including those answered inside a batch job. */
  get prompts(): readonly AiPrompt[] {
    return state.prompts;
  },
  /** Every batch job the mock was handed, oldest first. */
  get batches(): readonly MockBatch[] {
    return state.batches;
  },
  /** Turns the mock's batch mode on or off. It is on to begin with. */
  setBatchMode(on: boolean) {
    state.batchMode = on;
  },
  /** New batch jobs answer "still running" this many times before they finish. */
  setBatchWait(checks: number) {
    state.batchWait = checks;
  },
  get batchMode(): boolean {
    return state.batchMode;
  },
  reset() {
    state.fixed.clear();
    state.queued.clear();
    state.prompts.length = 0;
    state.batches.length = 0;
    state.batchMode = true;
    state.batchWait = 0;
  },
};

export const mockAiTransport: AiTransport = async (prompt) => {
  state.prompts.push(prompt);
  const queue = state.queued.get(prompt.purpose);
  const responder = queue?.length
    ? queue.shift()
    : state.fixed.has(prompt.purpose)
      ? state.fixed.get(prompt.purpose)
      : DEFAULT_FIXTURES[prompt.purpose];
  if (responder === undefined) throw new Error(`No mock AI response for purpose "${prompt.purpose}"`);
  const output = typeof responder === "function" ? await responder(prompt) : structuredClone(responder);
  return { output, inputTokens: 0, outputTokens: 0 };
};

/** The mock's batch mode: a job's requests are answered, like any other call, when it is checked. */
export const mockAiBatchTransport: AiBatchTransport = {
  async submit(items) {
    const id = `mock-batch-${state.batches.length + 1}`;
    state.batches.push({ id, items, wait: state.batchWait });
    return id;
  },
  async check(id) {
    const batch = state.batches.find((candidate) => candidate.id === id);
    if (!batch) return { status: "failed", error: "That batch job no longer exists." };
    if (batch.wait > 0) {
      batch.wait--;
      return { status: "running" };
    }
    const results = new Map<string, AiTransportResult | { error: string }>();
    for (const item of batch.items) {
      try {
        results.set(item.id, await mockAiTransport(item.prompt, item.schema));
      } catch (error) {
        results.set(item.id, { error: error instanceof Error ? error.message : String(error) });
      }
    }
    return { status: "finished", results };
  },
};
