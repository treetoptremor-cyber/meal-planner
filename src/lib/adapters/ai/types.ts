export interface AiImage {
  bytes: Uint8Array;
  mimeType: "image/jpeg" | "image/png" | "image/webp" | "image/gif";
}

export interface AiPrompt {
  purpose: string;
  /** Stable instructions. Sent first so the provider's prompt caching can reuse them. */
  instructions: string;
  /** Slow-changing content such as household rules. Sent before `input`. */
  context?: string;
  /** The content that changes per request. Sent last. */
  input: string;
  images?: AiImage[];
  /** How long to wait for an answer, when it is longer than usual. Not part of the cache key. */
  timeoutMs?: number;
}

export interface AiTransportResult {
  /** Parsed JSON from the model, not yet validated. */
  output: unknown;
  inputTokens: number;
  outputTokens: number;
}

export type AiTransport = (prompt: AiPrompt, schema: import("zod").ZodType) => Promise<AiTransportResult>;
