// Sign in with Google and with Apple: the OpenID Connect authorization code flow. A provider
// is offered only when all of its settings are present.
import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { createRemoteJWKSet, importPKCS8, jwtVerify, SignJWT, type JWTVerifyGetKey } from "jose";
import { readEnv } from "@/lib/env";
import { authConfig } from "./session";

export type ProviderId = "google" | "apple";

interface Provider {
  id: ProviderId;
  label: string;
  clientId: string;
  authorizeUrl: string;
  tokenUrl: string;
  jwksUrl: string;
  issuers: string[];
  scope?: string;
  clientSecret(): Promise<string>;
}

export function provider(id: string): Provider | null {
  if (id === "google") {
    const clientId = readEnv("GOOGLE_CLIENT_ID");
    const secret = readEnv("GOOGLE_CLIENT_SECRET");
    if (!clientId || !secret) return null;
    return {
      id,
      label: "Google",
      clientId,
      authorizeUrl: "https://accounts.google.com/o/oauth2/v2/auth",
      tokenUrl: "https://oauth2.googleapis.com/token",
      jwksUrl: "https://www.googleapis.com/oauth2/v3/certs",
      issuers: ["https://accounts.google.com", "accounts.google.com"],
      scope: "openid email",
      clientSecret: async () => secret,
    };
  }
  if (id === "apple") {
    const clientId = readEnv("APPLE_CLIENT_ID");
    const team = readEnv("APPLE_TEAM_ID");
    const keyId = readEnv("APPLE_KEY_ID");
    const key = readEnv("APPLE_PRIVATE_KEY");
    if (!clientId || !team || !keyId || !key) return null;
    return {
      id,
      label: "Apple",
      clientId,
      authorizeUrl: "https://appleid.apple.com/auth/authorize",
      tokenUrl: "https://appleid.apple.com/auth/token",
      jwksUrl: "https://appleid.apple.com/auth/keys",
      issuers: ["https://appleid.apple.com"],
      // No scope: the app needs only Apple's id for the person, and asking for a name or
      // email would make Apple answer with a cross-site POST.
      clientSecret: async () =>
        new SignJWT({})
          .setProtectedHeader({ alg: "ES256", kid: keyId })
          .setIssuer(team)
          .setSubject(clientId)
          .setAudience("https://appleid.apple.com")
          .setIssuedAt()
          .setExpirationTime("5m")
          // Hosts often keep a multi-line value on one line, with \n written out.
          .sign(await importPKCS8(key.replace(/\\n/g, "\n"), "ES256")),
    };
  }
  return null;
}

export const availableProviders = () =>
  (["google", "apple"] as const).flatMap((id) => {
    const found = provider(id);
    return found ? [{ id, label: found.label }] : [];
  });

// ------------------------------------------- what is remembered while the person is away

export const FLOW_COOKIE = "mp_oauth";
export const FLOW_TTL_SECONDS = 10 * 60;

export interface Flow {
  provider: ProviderId;
  state: string;
  nonce: string;
  verifier: string;
  next: "/" | "/save" | "/profile";
  /** The signed-in account to connect this login to, when that is why they went. */
  link: number | null;
  expires: number;
}

const random = () => randomBytes(32).toString("base64url");
const sign = (payload: string, secret: string) => createHmac("sha256", secret).update(`oauth-flow:${payload}`).digest("base64url");

export function newFlow(id: ProviderId, next: Flow["next"], link: number | null, now = Date.now()): Flow {
  return { provider: id, state: random(), nonce: random(), verifier: random(), next, link, expires: now + FLOW_TTL_SECONDS * 1000 };
}

export function sealFlow(flow: Flow): string {
  const config = authConfig();
  if (!config) throw new Error("Login is not configured");
  const payload = Buffer.from(JSON.stringify(flow)).toString("base64url");
  return `${payload}.${sign(payload, config.secret)}`;
}

export function openFlow(value: string | undefined, now = Date.now()): Flow | null {
  const config = authConfig();
  if (!config || !value) return null;
  const [payload, signature, extra] = value.split(".");
  if (!payload || !signature || extra !== undefined) return null;
  const expected = Buffer.from(sign(payload, config.secret));
  const given = Buffer.from(signature);
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) return null;
  const flow = JSON.parse(Buffer.from(payload, "base64url").toString()) as Flow;
  return flow.expires > now ? flow : null;
}

// ------------------------------------------------------------------------------ the flow

export function authorizeUrl(to: Provider, flow: Flow, redirectUri: string): string {
  const url = new URL(to.authorizeUrl);
  url.search = new URLSearchParams({
    client_id: to.clientId,
    redirect_uri: redirectUri,
    response_type: "code",
    state: flow.state,
    nonce: flow.nonce,
    ...(to.scope && { scope: to.scope, prompt: "select_account" }),
    ...(to.id === "google" && {
      code_challenge: createHash("sha256").update(flow.verifier).digest("base64url"),
      code_challenge_method: "S256",
    }),
  }).toString();
  return url.toString();
}

const keySets = new Map<string, JWTVerifyGetKey>();
const keysAt = (url: string) => {
  let keys = keySets.get(url);
  if (!keys) keySets.set(url, (keys = createRemoteJWKSet(new URL(url))));
  return keys;
};

/** Exchanges the code, and returns who signed in once the provider's signature checks out. */
export async function finishFlow(
  from: Provider,
  flow: Flow,
  code: string,
  redirectUri: string,
  deps: { fetch?: typeof fetch; keys?: JWTVerifyGetKey } = {},
): Promise<{ subject: string; email: string | null }> {
  const response = await (deps.fetch ?? fetch)(from.tokenUrl, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded", Accept: "application/json" },
    body: new URLSearchParams({
      grant_type: "authorization_code",
      code,
      redirect_uri: redirectUri,
      client_id: from.clientId,
      client_secret: await from.clientSecret(),
      ...(from.id === "google" && { code_verifier: flow.verifier }),
    }),
    signal: AbortSignal.timeout(15_000),
  });
  if (!response.ok) throw new Error(`${from.label} refused the code (${response.status})`);
  const { id_token: token } = (await response.json()) as { id_token?: unknown };
  if (typeof token !== "string") throw new Error(`${from.label} sent no id token`);
  const { payload } = await jwtVerify(token, deps.keys ?? keysAt(from.jwksUrl), {
    issuer: from.issuers,
    audience: from.clientId,
    algorithms: ["RS256", "ES256"],
    requiredClaims: ["sub", "exp"],
  });
  if (payload.nonce !== flow.nonce) throw new Error("The id token is for a different sign-in");
  if (!payload.sub) throw new Error("The id token names nobody");
  const verified = payload.email_verified === true || payload.email_verified === "true";
  return { subject: payload.sub, email: verified && typeof payload.email === "string" ? payload.email : null };
}
