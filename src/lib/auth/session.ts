import { createHash, createHmac, timingSafeEqual } from "node:crypto";

// A signed, expiring session token: `v3.<account>.<expires>.<signature>`. Changing SESSION_SECRET
// signs everyone out. With it unset or too short, nobody can sign in and no session is accepted.

export const SESSION_COOKIE = "mp_session";
export const SESSION_TTL_SECONDS = 30 * 24 * 60 * 60;
export const MIN_SECRET_LENGTH = 16;

export function authConfig(): { secret: string } | null {
  const secret = process.env.SESSION_SECRET;
  return secret && secret.length >= MIN_SECRET_LENGTH ? { secret } : null;
}

const digest = (value: string) => createHash("sha256").update(value).digest();

const sign = (payload: string, { secret }: { secret: string }) =>
  createHmac("sha256", secret).update(`session:${payload}`).digest("base64url");

/** Constant-time comparison. */
const matches = (a: string, b: string) => timingSafeEqual(digest(a), digest(b));

export function createSessionToken(userId: number, now = Date.now()): string {
  const config = authConfig();
  if (!config) throw new Error("Sign-in is not configured");
  const payload = `v3.${userId}.${Math.floor(now / 1000) + SESSION_TTL_SECONDS}`;
  return `${payload}.${sign(payload, config)}`;
}

/** The account a valid, unexpired token is for, else null. Doesn't check that it still exists. */
export function sessionTokenUser(token: string | undefined, now = Date.now()): number | null {
  const config = authConfig();
  if (!config || !token) return null;
  const match = /^(v3\.([1-9]\d{0,9})\.(\d{1,12}))\.([A-Za-z0-9_-]+)$/.exec(token);
  if (!match) return null;
  const [, payload, account, expires, signature] = match;
  if (!matches(signature, sign(payload, config)) || Number(expires) * 1000 <= now) return null;
  return Number(account);
}

export function verifySessionToken(token: string | undefined, now = Date.now()): boolean {
  return sessionTokenUser(token, now) !== null;
}
