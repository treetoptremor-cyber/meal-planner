// The live adapters' requests and response parsing, with HTTP stubbed.
import { describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { openAiTransport } from "@/lib/adapters/ai/openai";
import { liveNutritionTransport } from "@/lib/adapters/nutrition/live";
import { liveDataApiTransport, liveOEmbedTransport } from "@/lib/adapters/youtube/live";

function stubHttp(body: unknown, status = 200) {
  const requests: { url: string; headers: Headers; body: Record<string, unknown> | null }[] = [];
  vi.stubGlobal("fetch", async (input: string | URL, init: RequestInit = {}) => {
    requests.push({
      url: String(input),
      headers: new Headers(init.headers),
      body: typeof init.body === "string" ? JSON.parse(init.body) : null,
    });
    return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
  });
  return requests;
}

describe("live OpenAI transport", () => {
  const schema = z.object({ ok: z.boolean() });
  const reply = (status: string, content: unknown) => ({
    id: "resp_test",
    object: "response",
    status,
    output: [{ type: "message", id: "msg_test", role: "assistant", status, content: [content] }],
    usage: { input_tokens: 12, output_tokens: 3, total_tokens: 15 },
  });

  it("asks for strict structured output, stable content first, and reads tokens", async () => {
    const requests = stubHttp(reply("completed", { type: "output_text", text: '{"ok":true}', annotations: [] }));
    const result = await openAiTransport("test-value", "test-model")(
      {
        purpose: "pantry.parse",
        instructions: "stable",
        context: "rules",
        input: "changing",
        images: [{ bytes: new Uint8Array([1]), mimeType: "image/png" }],
      },
      schema,
    );
    expect(result).toEqual({ output: { ok: true }, inputTokens: 12, outputTokens: 3 });
    expect(requests[0].url).toContain("/v1/responses");
    expect(requests[0].body).toMatchObject({
      model: "test-model",
      store: false,
      instructions: "stable",
      text: { format: { type: "json_schema", name: "pantry_parse", strict: true } },
      input: [{ role: "user", content: [{ text: "rules" }, { text: "changing" }, { type: "input_image" }] }],
    });
  });

  it("returns no output for refusals and cut-off answers, so validation fails", async () => {
    const prompt = { purpose: "demo", instructions: "i", input: "x" };
    // The OpenAI client captures fetch when it is created, so stub first.
    const ask = () => openAiTransport("test-value", "test-model")(prompt, schema);
    stubHttp(reply("completed", { type: "refusal", refusal: "no" }));
    expect((await ask()).output).toBeUndefined();
    stubHttp(reply("incomplete", { type: "output_text", text: '{"ok":true}', annotations: [] }));
    expect((await ask()).output).toBeUndefined();
  });
});

describe("live FDC transport", () => {
  it("keeps the key out of the URL and keeps Foundation energy values", async () => {
    const requests = stubHttp([
      {
        fdcId: 2,
        description: "Fixture food",
        dataType: "Foundation",
        foodNutrients: [
          { nutrient: { id: 2047, unitName: "kcal" }, amount: 41 },
          { nutrient: { id: 1089, unitName: "mg" }, amount: 1 },
          { nutrient: { id: 1003, unitName: "g" } },
        ],
      },
    ]);
    const foods = await liveNutritionTransport("test-value").foods([1, 2]);
    expect(foods).toEqual([
      null,
      {
        fdcId: 2,
        description: "Fixture food",
        dataType: "Foundation",
        // Micronutrients are kept; a nutrient with no value is not.
        nutrients: [
          { id: 2047, unit: "kcal", amount: 41 },
          { id: 1089, unit: "mg", amount: 1 },
        ],
        portions: [],
      },
    ]);
    expect(requests[0].url).toBe("https://api.nal.usda.gov/fdc/v1/foods");
    expect(requests[0].headers.get("x-api-key")).toBe("test-value");
    expect(requests[0].body).toEqual({ fdcIds: [1, 2], format: "full" });
  });

  it("reports an error status", async () => {
    stubHttp({}, 429);
    await expect(liveNutritionTransport("test-value").search("x", ["Foundation"], 1)).rejects.toThrow("429");
  });
});

describe("live YouTube transports", () => {
  it("sends every ID in one videos.list request", async () => {
    const requests = stubHttp({
      items: [{ id: "bbbbbbb", snippet: { title: "T", channelTitle: "C", description: "Method:\nStir." } }],
    });
    expect(await liveDataApiTransport("test-value")(["aaaaaaa", "bbbbbbb"])).toEqual([
      null,
      { id: "bbbbbbb", title: "T", channel: "C", description: "" },
    ]);
    expect(requests).toHaveLength(1);
    expect(new URL(requests[0].url).searchParams.get("id")).toBe("aaaaaaa,bbbbbbb");
    expect(requests[0].url).not.toContain("test-value");
  });

  it("reads oEmbed and treats unavailable videos as missing", async () => {
    stubHttp({ title: "T", author_name: "C" });
    expect(await liveOEmbedTransport(["aaaaaaa"])).toEqual([{ id: "aaaaaaa", title: "T", channel: "C", description: null }]);
    stubHttp({}, 404);
    expect(await liveOEmbedTransport(["aaaaaaa"])).toEqual([null]);
  });
});
