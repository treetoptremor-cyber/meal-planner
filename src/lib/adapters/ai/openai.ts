import OpenAI from "openai";
import { zodTextFormat } from "openai/helpers/zod";
import type { AiTransport } from "./types";

/** OpenAI Responses API with Structured Outputs. */
export function openAiTransport(apiKey: string, model: string): AiTransport {
  const client = new OpenAI({ apiKey, timeout: 90_000, maxRetries: 1 });
  return async (prompt, schema) => {
    const response = await client.responses.create(
      {
        model,
        // Do not keep household data on OpenAI's side.
        store: false,
        instructions: prompt.instructions,
        input: [
          {
            role: "user",
            content: [
              ...(prompt.context ? [{ type: "input_text" as const, text: prompt.context }] : []),
              { type: "input_text" as const, text: prompt.input },
              ...(prompt.images ?? []).map((image) => ({
                type: "input_image" as const,
                detail: "auto" as const,
                image_url: `data:${image.mimeType};base64,${Buffer.from(image.bytes).toString("base64")}`,
              })),
            ],
          },
        ],
        text: { format: zodTextFormat(schema, prompt.purpose.replace(/[^a-zA-Z0-9_-]/g, "_")) },
      },
      // A long answer gets one long attempt: a second would outlast the function serving it.
      prompt.timeoutMs ? { timeout: prompt.timeoutMs, maxRetries: 0 } : undefined,
    );

    let output: unknown;
    if (response.status === "completed") {
      try {
        output = JSON.parse(response.output_text);
      } catch {
        // Refusals and malformed text leave `output` undefined, which fails validation.
      }
    }
    return {
      output,
      inputTokens: response.usage?.input_tokens ?? 0,
      outputTokens: response.usage?.output_tokens ?? 0,
    };
  };
}
