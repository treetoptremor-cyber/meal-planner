/** Reads an env var at runtime. Empty or whitespace-only values count as unset. */
export function readEnv(name: string): string | undefined {
  const value = process.env[name]?.trim();
  return value ? value : undefined;
}

export const DEFAULT_OPENAI_MODEL = "gpt-6.1-terra";
