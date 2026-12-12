import { readEnv } from "@/lib/env";
import { openAiTransport } from "./openai";
import type { AiTransport } from "./types";

/**
 * The AI services the app can talk to, by their `AI_PROVIDER` name.
 * To add one, write its transport next to `openai.ts` and list it here.
 */
const PROVIDERS = new Map<string, (apiKey: string, model: string) => AiTransport>([["openai", openAiTransport]]);

export interface LiveAi {
  model: string;
  transport: AiTransport;
  /** Why no call can be made, when the settings are incomplete. */
  problem?: string;
}

/** The provider and model named in the settings. Neither has a built-in default. */
export function liveAi(apiKey: string): LiveAi {
  const provider = readEnv("AI_PROVIDER")?.toLowerCase();
  const model = readEnv("AI_MODEL") ?? "";
  const connect = provider ? PROVIDERS.get(provider) : undefined;
  const supported = [...PROVIDERS.keys()].join(", ");

  let problem: string | undefined;
  if (!provider) problem = `No AI provider is set. Set AI_PROVIDER (supported: ${supported}) and try again.`;
  else if (!connect) problem = `AI_PROVIDER "${provider}" is not supported yet. Supported: ${supported}.`;
  else if (!model) problem = "No AI model is set. Set AI_MODEL and try again.";

  if (!connect || problem) {
    const transport: AiTransport = async () => {
      throw new Error(problem);
    };
    return { model, transport, problem };
  }
  return { model, transport: connect(apiKey, model) };
}
