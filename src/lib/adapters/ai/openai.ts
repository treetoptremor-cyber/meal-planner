import OpenAI, { toFile } from "openai";
import { zodTextFormat } from "openai/helpers/zod";
import type { z } from "zod";
import type { AiBatchState, AiBatchTransport, AiPrompt, AiTransport, AiTransportResult } from "./types";

/** One Responses API request with Structured Outputs, sent on its own or inside a batch. */
function requestFor(model: string, prompt: AiPrompt, schema: z.ZodType) {
  return {
    model,
    // Do not keep household data on OpenAI's side.
    store: false,
    instructions: prompt.instructions,
    input: [
      {
        role: "user" as const,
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
  };
}

/** The JSON in an answer. Refusals and malformed text give undefined, which fails validation. */
function outputOf(status: string | undefined, text: string): unknown {
  if (status !== "completed") return undefined;
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

/** OpenAI Responses API with Structured Outputs. */
export function openAiTransport(apiKey: string, model: string): AiTransport {
  const client = new OpenAI({ apiKey, timeout: 90_000, maxRetries: 1 });
  return async (prompt, schema) => {
    const response = await client.responses.create(
      requestFor(model, prompt, schema),
      // A long answer gets one long attempt: a second would outlast the function serving it.
      prompt.timeoutMs ? { timeout: prompt.timeoutMs, maxRetries: 0 } : undefined,
    );
    return {
      output: outputOf(response.status, response.output_text),
      inputTokens: response.usage?.input_tokens ?? 0,
      outputTokens: response.usage?.output_tokens ?? 0,
    };
  };
}

/** One line of a batch job's output or error file. */
interface BatchLine {
  custom_id?: string;
  response?: {
    status_code?: number;
    body?: {
      status?: string;
      output?: { type?: string; content?: { type?: string; text?: string }[] }[];
      usage?: { input_tokens?: number; output_tokens?: number };
    };
  } | null;
  error?: { code?: string; message?: string } | null;
}

function resultOf(line: BatchLine): AiTransportResult | { error: string } {
  const body = line.response?.body;
  if (line.error || line.response?.status_code !== 200 || !body) {
    return { error: line.error?.code ?? line.error?.message ?? `status ${line.response?.status_code ?? "unknown"}` };
  }
  const text = (body.output ?? [])
    .flatMap((item) => (item.type === "message" ? (item.content ?? []) : []))
    .flatMap((part) => (part.type === "output_text" && part.text ? [part.text] : []))
    .join("");
  return {
    output: outputOf(body.status, text),
    inputTokens: body.usage?.input_tokens ?? 0,
    outputTokens: body.usage?.output_tokens ?? 0,
  };
}

/** OpenAI's Batch API: the requests go up as one JSONL file and come back as another. */
export function openAiBatchTransport(apiKey: string, model: string): AiBatchTransport {
  const client = new OpenAI({ apiKey, timeout: 120_000, maxRetries: 2 });

  async function linesOf(fileId: string | null | undefined): Promise<BatchLine[]> {
    if (!fileId) return [];
    const text = await (await client.files.content(fileId)).text();
    return text.split("\n").flatMap((line) => {
      try {
        return line.trim() ? [JSON.parse(line) as BatchLine] : [];
      } catch {
        return [];
      }
    });
  }

  return {
    async submit(items) {
      const jsonl = items
        .map(({ id, prompt, schema }) =>
          JSON.stringify({ custom_id: id, method: "POST", url: "/v1/responses", body: requestFor(model, prompt, schema) }),
        )
        .join("\n");
      const file = await client.files.create({ file: await toFile(Buffer.from(jsonl), "requests.jsonl"), purpose: "batch" });
      const batch = await client.batches.create({
        input_file_id: file.id,
        endpoint: "/v1/responses",
        completion_window: "24h",
      });
      return batch.id;
    },

    async check(id): Promise<AiBatchState> {
      const batch = await client.batches.retrieve(id);
      switch (batch.status) {
        case "validating":
        case "in_progress":
        case "finalizing":
        case "cancelling":
          return { status: "running" };
        case "failed":
          return { status: "failed", error: batch.errors?.data?.[0]?.message ?? "The batch job was refused." };
        default: {
          // Completed, expired or cancelled: whatever finished is in the output file.
          const results = new Map<string, AiTransportResult | { error: string }>();
          for (const line of [...(await linesOf(batch.output_file_id)), ...(await linesOf(batch.error_file_id))]) {
            if (line.custom_id && !results.has(line.custom_id)) results.set(line.custom_id, resultOf(line));
          }
          return { status: "finished", results };
        }
      }
    },
  };
}
