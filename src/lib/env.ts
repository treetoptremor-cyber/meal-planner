/** Reads an env var at runtime. Empty or whitespace-only values count as unset. */
export function readEnv(name: string): string | undefined {
  const value = process.env[name]?.trim();
  return value ? value : undefined;
}
