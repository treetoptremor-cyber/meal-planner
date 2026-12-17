import { createHash, createHmac, timingSafeEqual } from "node:crypto";

// A signed, expiring session token. Changing APP_PASSWORD or SESSION_SECRET signs
// everyone out. With either unset or too short, no login or session is accepted.
//
// `v1.<expires>.<signature>` is the owner, logged in with the password.
// `v2.<account>.<expires>.<signature>` is an account logged in with Google or Apple.
import { OWNER_ID } from "./current-user";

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

/** Without an account id, a session for the owner. */
export function createSessionToken(now = Date.now(), userId?: number): string {
  const config = authConfig();
  if (!config) throw new Error("Login is not configured");
  const expires = Math.floor(now / 1000) + SESSION_TTL_SECONDS;
  const payload = userId === undefined ? `v1.${expires}` : `v2.${userId}.${expires}`;
  return `${payload}.${sign(payload, config)}`;
}

/** The account a valid, unexpired token is for, else null. Doesn't check that it still exists. */
export function sessionTokenUser(token: string | undefined, now = Date.now()): number | null {
  const config = authConfig();
  if (!config || !token) return null;
  const match = /^(v1|v2\.([1-9]\d{0,9}))\.(\d{1,12})\.([A-Za-z0-9_-]+)$/.exec(token);
  if (!match) return null;
  const [, head, account, expires, signature] = match;
  if (!matches(signature, sign(`${head}.${expires}`, config)) || Number(expires) * 1000 <= now) return null;
  return account === undefined ? OWNER_ID : Number(account);
}

export function verifySessionToken(token: string | undefined, now = Date.now()): boolean {
  return sessionTokenUser(token, now) !== null;
}
