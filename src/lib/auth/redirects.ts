import { readEnv } from "@/lib/env";
import type { ProviderId } from "./oauth";

/** The address registered with the provider. APP_URL wins, so a forged Host header can't choose it. */
export function redirectUriFor(request: Request, id: ProviderId): string {
  const origin = readEnv("APP_URL") ?? new URL(request.url).origin;
  return new URL(`/api/auth/${id}/callback`, origin).toString();
}

export const secureCookies = (request: Request) =>
  Boolean(process.env.VERCEL) || request.headers.get("x-forwarded-proto") === "https";
