import { createHash, createHmac } from "node:crypto";
import { readdirSync } from "node:fs";
import path from "node:path";
import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { POST as signIn } from "@/app/api/auth/test/route";
import { createSessionToken, SESSION_COOKIE, SESSION_TTL_SECONDS, verifySessionToken } from "@/lib/auth/session";
import { proxy } from "@/proxy";

beforeEach(() => {
  vi.stubEnv("ADMIN_EMAIL", "owner@example.test");
  vi.stubEnv("SESSION_SECRET", "unit-test-session-secret-value");
});
afterEach(() => vi.unstubAllEnvs());

describe("session tokens", () => {
  it("accepts its own token until it expires", () => {
    const token = createSessionToken(1, 0);
    expect(verifySessionToken(token, 0)).toBe(true);
    expect(verifySessionToken(token, SESSION_TTL_SECONDS * 1000 + 1)).toBe(false);
  });

  it("rejects missing, forged and altered tokens", () => {
    const [version, account, expires, signature] = createSessionToken(1).split(".");
    for (const token of [
      undefined, "", "v3",
      `${version}.${account}.${Number(expires) + 1}.${signature}`,
      `${version}.2.${expires}.${signature}`,
      `${version}.0.${expires}.${signature}`,
      `${version}.${account}.${expires}.x`,
    ]) {
      expect(verifySessionToken(token), token).toBe(false);
    }
  });

  it("rejects the sessions of the old password login, even signed with the same secret", () => {
    const secret = "unit-test-session-secret-value";
    const expires = Math.floor(Date.now() / 1000) + 1000;
    const password = createHash("sha256").update("the-old-password").digest();
    for (const payload of [`v1.${expires}`, `v2.1.${expires}`, `v3.1.${expires}`]) {
      const signature = createHmac("sha256", secret).update(payload).update(password).digest("base64url");
      expect(verifySessionToken(`${payload}.${signature}`), payload).toBe(false);
    }
  });

  it("is invalidated by changing the secret, and depends on nothing else", () => {
    const token = createSessionToken(1);
    vi.stubEnv("APP_PASSWORD", "left-over-in-the-settings");
    vi.stubEnv("ADMIN_EMAIL", "");
    expect(verifySessionToken(token)).toBe(true);
    vi.stubEnv("SESSION_SECRET", "another-session-secret-value");
    expect(verifySessionToken(token)).toBe(false);
  });

  it("fails closed when the secret is missing or short", () => {
    const token = createSessionToken(1);
    for (const value of ["", "short"]) {
      vi.stubEnv("SESSION_SECRET", value);
      expect(verifySessionToken(token)).toBe(false);
      expect(() => createSessionToken(1)).toThrow();
    }
  });
});

const submit = (email: string, extra: Record<string, string> = {}) =>
  signIn(
    new NextRequest("http://localhost/api/auth/test", {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ email, ...extra }).toString(),
    }),
  );

describe("signing in", () => {
  it("rejects an email with no account without setting a cookie", async () => {
    const response = await submit("stranger@example.test");
    expect(response.headers.get("location")).toBe("/login?error=closed");
    expect(response.headers.get("set-cookie")).toBeNull();
  });

  it("lets the owner in with a signed httpOnly cookie", async () => {
    const response = await submit("owner@example.test");
    expect(response.status).toBe(303);
    expect(response.headers.get("location")).toBe("/");
    const cookie = response.headers.get("set-cookie")!;
    expect(cookie).toMatch(/HttpOnly/i);
    expect(cookie).toMatch(/SameSite=lax/i);
    expect(verifySessionToken(new RegExp(`${SESSION_COOKIE}=([^;]+)`).exec(cookie)![1])).toBe(true);
  });

  it("goes on to a recipe waiting to be saved, and nowhere else", async () => {
    expect((await submit("owner@example.test", { next: "/save" })).headers.get("location")).toBe("/save");
    expect((await submit("stranger@example.test", { next: "/save" })).headers.get("location")).toBe("/login?error=closed&next=%2Fsave");
    expect((await submit("owner@example.test", { next: "https://elsewhere.example" })).headers.get("location")).toBe("/");
  });

  it("refuses an oversized form", async () => {
    const response = await submit(`${"x".repeat(20_000)}@example.test`);
    expect(response.headers.get("location")).toBe("/login?error=oauth");
    expect(response.headers.get("set-cookie")).toBeNull();
  });
});

/** URL paths of every page and route handler in src/app. */
function appPaths(dir = "src/app", segments: string[] = []): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    if (entry.isDirectory()) {
      const segment = entry.name.startsWith("(") ? [] : [entry.name.replace(/\[.*\]/, "1")];
      return appPaths(path.join(dir, entry.name), [...segments, ...segment]);
    }
    return /^(page|route)\.tsx?$/.test(entry.name) ? [`/${segments.join("/")}`] : [];
  });
}

describe("proxy", () => {
  const visit = (pathname: string, token?: string) =>
    proxy(
      new NextRequest(`http://localhost${pathname}`, {
        headers: token ? { cookie: `${SESSION_COOKIE}=${token}` } : {},
      }),
    );
  // /save is a shell that holds what the save button sent until the user is logged in; its API is guarded.
  // /offline is the same page for everyone. The list it shows is the phone's own copy.
  const open = ["/login", "/api/auth/test", "/save", "/offline"];
  const protectedPaths = [...appPaths().filter((p) => !open.includes(p)), "/api/auth/login", "/not-a-page", "/api/none"];

  it("finds the app's routes", () => {
    expect(protectedPaths).toEqual(expect.arrayContaining(["/", "/api/status", "/api/auth/logout"]));
  });

  it.each(protectedPaths)("blocks %s without a session and allows it with one", (pathname) => {
    const blocked = visit(pathname);
    if (pathname.startsWith("/api/")) expect(blocked.status).toBe(401);
    else expect(blocked.headers.get("location")).toBe("http://localhost/login");
    expect(visit(pathname, "v3.1.9999999999.forged").headers.get("x-middleware-next")).toBeNull();
    expect(visit(pathname, createSessionToken(1)).headers.get("x-middleware-next")).toBe("1");
  });

  it.each(open)("leaves %s open", (pathname) => {
    expect(visit(pathname).headers.get("x-middleware-next")).toBe("1");
  });
});
