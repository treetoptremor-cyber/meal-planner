import { mockBreakfastParse } from "./mock-breakfast";
import { mockIngredientMatch } from "./mock-ingredients";
import { mockLibraryExtract } from "./mock-library";
import { mockPantryParse } from "./mock-pantry";
import { mockPlanMeals } from "./mock-plan";
import { mockQuickLog } from "./mock-quick-log";
import type { AiPrompt, AiTransport } from "./types";

export type MockAiResponder = unknown | ((prompt: AiPrompt) => unknown);

interface MockAiState {
  fixed: Map<string, MockAiResponder>;
  queued: Map<string, MockAiResponder[]>;
  prompts: AiPrompt[];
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
  /** Every prompt the mock received. */
  get prompts(): readonly AiPrompt[] {
    return state.prompts;
  },
  reset() {
    state.fixed.clear();
    state.queued.clear();
    state.prompts.length = 0;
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
