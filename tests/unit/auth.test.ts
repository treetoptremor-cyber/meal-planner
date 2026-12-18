import { readdirSync } from "node:fs";
import path from "node:path";
import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { POST as login } from "@/app/api/auth/login/route";
import { checkPassword, createSessionToken, SESSION_COOKIE, SESSION_TTL_SECONDS, verifySessionToken } from "@/lib/auth/session";
import { proxy } from "@/proxy";

beforeEach(() => {
  vi.stubEnv("APP_PASSWORD", "unit-test-password");
  vi.stubEnv("SESSION_SECRET", "unit-test-session-secret-value");
});
afterEach(() => vi.unstubAllEnvs());

describe("session tokens", () => {
  it("accepts its own token until it expires", () => {
    const token = createSessionToken(0);
    expect(verifySessionToken(token, 0)).toBe(true);
    expect(verifySessionToken(token, SESSION_TTL_SECONDS * 1000 + 1)).toBe(false);
  });

  it("rejects missing, forged and altered tokens", () => {
    const [version, expires, signature] = createSessionToken().split(".");
    for (const token of [undefined, "", "v1", `${version}.${Number(expires) + 1}.${signature}`, `${version}.${expires}.x`]) {
      expect(verifySessionToken(token)).toBe(false);
    }
  });

  it("is invalidated by changing the password or the secret", () => {
    const token = createSessionToken();
    vi.stubEnv("APP_PASSWORD", "another-password");
    expect(verifySessionToken(token)).toBe(false);
    vi.stubEnv("APP_PASSWORD", "unit-test-password");
    vi.stubEnv("SESSION_SECRET", "another-session-secret-value");
    expect(verifySessionToken(token)).toBe(false);
  });

  it("fails closed when login is not configured", () => {
    const token = createSessionToken();
    for (const [name, value] of [["APP_PASSWORD", ""], ["SESSION_SECRET", ""], ["SESSION_SECRET", "short"]]) {
      vi.stubEnv(name, value);
      expect(verifySessionToken(token)).toBe(false);
      expect(checkPassword("")).toBe(false);
      expect(checkPassword("unit-test-password")).toBe(false);
      vi.stubEnv("APP_PASSWORD", "unit-test-password");
      vi.stubEnv("SESSION_SECRET", "unit-test-session-secret-value");
    }
  });
});

const submit = (password: string) =>
  login(
    new NextRequest("http://localhost/api/auth/login", {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ password }).toString(),
    }),
  );

describe("login route", () => {
  it("rejects a wrong password without setting a cookie", async () => {
    const response = await submit("wrong");
    expect(response.headers.get("location")).toBe("/login?error=password");
    expect(response.headers.get("set-cookie")).toBeNull();
  });

  it("accepts the right password with a signed httpOnly cookie", async () => {
    const response = await submit("unit-test-password");
    expect(response.status).toBe(303);
    expect(response.headers.get("location")).toBe("/");
    const cookie = response.headers.get("set-cookie")!;
    expect(cookie).toMatch(/HttpOnly/i);
    expect(cookie).toMatch(/SameSite=lax/i);
    expect(verifySessionToken(new RegExp(`${SESSION_COOKIE}=([^;]+)`).exec(cookie)![1])).toBe(true);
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
  const open = ["/login", "/api/auth/login", "/api/auth/test", "/save"];
  const protectedPaths = [...appPaths().filter((p) => !open.includes(p)), "/not-a-page", "/api/none"];

  it("finds the app's routes", () => {
    expect(protectedPaths).toEqual(expect.arrayContaining(["/", "/api/status", "/api/auth/logout"]));
  });

  it.each(protectedPaths)("blocks %s without a session and allows it with one", (pathname) => {
    const blocked = visit(pathname);
    if (pathname.startsWith("/api/")) expect(blocked.status).toBe(401);
    else expect(blocked.headers.get("location")).toBe("http://localhost/login");
    expect(visit(pathname, "v1.9999999999.forged").headers.get("x-middleware-next")).toBeNull();
    expect(visit(pathname, createSessionToken()).headers.get("x-middleware-next")).toBe("1");
  });

  it.each(open)("leaves %s open", (pathname) => {
    expect(visit(pathname).headers.get("x-middleware-next")).toBe("1");
  });
});
