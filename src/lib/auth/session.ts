import { createHash, createHmac, timingSafeEqual } from "node:crypto";

// A signed, expiring session token. Changing APP_PASSWORD or SESSION_SECRET signs
// everyone out. With either unset or too short, no login or session is accepted.

export const SESSION_COOKIE = "mp_session";
export const SESSION_TTL_SECONDS = 30 * 24 * 60 * 60;
export const MIN_SECRET_LENGTH = 16;

export function authConfig(): { password: string; secret: string } | null {
  const password = process.env.APP_PASSWORD;
  const secret = process.env.SESSION_SECRET;
  if (!password || !secret || secret.length < MIN_SECRET_LENGTH) return null;
  return { password, secret };
}

const digest = (value: string) => createHash("sha256").update(value).digest();

const sign = (payload: string, { password, secret }: { password: string; secret: string }) =>
  createHmac("sha256", secret)
    .update(payload)
    .update(digest(password))
    .digest("base64url");

/** Constant-time comparison. */
const matches = (a: string, b: string) => timingSafeEqual(digest(a), digest(b));

export function checkPassword(candidate: string): boolean {
  const config = authConfig();
  return config !== null && matches(candidate, config.password);
}

export function createSessionToken(now = Date.now()): string {
  const config = authConfig();
  if (!config) throw new Error("Login is not configured");
  const payload = `v1.${Math.floor(now / 1000) + SESSION_TTL_SECONDS}`;
  return `${payload}.${sign(payload, config)}`;
}

export function verifySessionToken(token: string | undefined, now = Date.now()): boolean {
  const config = authConfig();
  if (!config || !token) return false;
  const match = /^(v1\.(\d{1,12}))\.([A-Za-z0-9_-]+)$/.exec(token);
  if (!match) return false;
  const [, payload, expires, signature] = match;
  return matches(signature, sign(payload, config)) && Number(expires) * 1000 > now;
}
