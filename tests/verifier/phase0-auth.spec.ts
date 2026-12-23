// Verifier (phase 0): the sign-in gate under adversarial requests, plus phone-size
// layout checks. VERIFIER_SCREENSHOTS=verification/phase-0 saves the screens.
import path from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { E2E_OWNER } from "../e2e/env";

const PROTECTED_API = ["/api/status", "/api/auth/logout", "/api/nope", "/api", "/api/status/", "/API/status"];
const PROTECTED_PAGES = ["/", "/profile", "/pantry", "/plan", "/_not-found", "/login/../", "/%2e%2e/api/status"];

async function phoneLayout(page: Page, name: string) {
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow, `${name}: horizontal overflow`).toBeLessThanOrEqual(0);
  for (const target of await page.locator("a, button, input, select, textarea, [role=button]").all()) {
    if (!(await target.isVisible())) continue;
    const box = (await target.boundingBox())!;
    expect(box.height, `${name}: tap target height`).toBeGreaterThanOrEqual(44);
    expect(box.width, `${name}: tap target width`).toBeGreaterThanOrEqual(44);
  }
  if (process.env.VERIFIER_SCREENSHOTS) {
    await page.screenshot({ path: path.join(process.env.VERIFIER_SCREENSHOTS, `${name}.png`), scale: "css" });
  }
}

test("viewport is 375x812", async ({ page }) => {
  expect(page.viewportSize()).toEqual({ width: 375, height: 812 });
});

test("every API route and method is blocked without a session", async ({ request }) => {
  for (const url of PROTECTED_API) {
    for (const method of ["GET", "POST", "PUT", "DELETE", "PATCH"] as const) {
      const response = await request.fetch(url, { method, maxRedirects: 0 });
      console.log(`no-session ${method} ${url} -> ${response.status()}`);
      expect([401, 404, 405, 307, 308], `${method} ${url}`).toContain(response.status());
      expect(response.status(), `${method} ${url} must not succeed`).not.toBeLessThan(300);
      const body = await response.text();
      expect(body, `${method} ${url} leaks adapter status`).not.toContain("adapters");
    }
  }
});

test("pages are redirected to login without a session, whatever the method", async ({ request }) => {
  for (const url of PROTECTED_PAGES) {
    for (const method of ["GET", "POST", "HEAD"] as const) {
      const response = await request.fetch(url, { method, maxRedirects: 0 });
      console.log(`no-session ${method} ${url} -> ${response.status()}`);
      expect(response.status(), `${method} ${url}`).not.toBe(200);
      expect(await response.text(), `${method} ${url}`).not.toContain("Your week");
    }
  }
});

test("RSC and prefetch requests for protected pages are blocked", async ({ request }) => {
  const response = await request.get("/?_rsc=abc", {
    headers: { RSC: "1", "Next-Router-Prefetch": "1" },
    maxRedirects: 0,
  });
  expect(response.status()).not.toBe(200);
  expect(await response.text()).not.toContain("Your week");
});

test("forged, expired and malformed cookies are rejected", async ({ request }) => {
  const far = Math.floor(Date.now() / 1000) + 10_000_000;
  for (const cookie of [
    `mp_session=v3.1.${far}.AAAA`,
    "mp_session=v3.1.1.AAAA",
    `mp_session=v1.${far}.AAAA`,
    "mp_session=",
    "mp_session=undefined",
    `mp_session=v3.1.${far}.${"A".repeat(43)}`,
    `mp_session=v2.1.${far}.${"A".repeat(43)}`,
    `mp_session=v1.${far}.${"A".repeat(43)}`,
  ]) {
    expect((await request.get("/api/status", { headers: { cookie } })).status(), cookie).toBe(401);
  }
});

test("login: unknown, empty and missing emails are rejected, and no cookie is set", async ({ request }) => {
  for (const [form, error] of [
    [{ email: "stranger@example.test" }, "closed"],
    [{ email: `${E2E_OWNER}.evil.test` }, "closed"],
    [{ email: "" }, "oauth"],
    [{ email: `${E2E_OWNER}, stranger@example.test` }, "oauth"],
    [{ other: "x" }, "oauth"],
  ] as [Record<string, string>, string][]) {
    const response = await request.post("/api/auth/test", { form, maxRedirects: 0 });
    expect(response.status()).toBe(303);
    expect(response.headers()["location"]).toBe(`/login?error=${error}`);
    expect(response.headers()["set-cookie"]).toBeUndefined();
  }
  const json = await request.post("/api/auth/test", { data: { email: E2E_OWNER }, maxRedirects: 0 });
  expect(json.headers()["set-cookie"]).toBeUndefined();
  // The password this app used to have opens nothing.
  const password = await request.post("/api/auth/login", { form: { password: "e2e-test-password" }, maxRedirects: 0 });
  expect(password.status()).toBe(401);
  expect(password.headers()["set-cookie"]).toBeUndefined();
});

test("login: the owner's email grants access to pages and APIs; screens fit a phone", async ({ page }) => {
  await page.goto("/");
  await expect(page).toHaveURL(/\/login$/);
  await phoneLayout(page, "verifier-login");

  await page.getByLabel("Email").fill("stranger@example.test");
  await page.getByRole("button", { name: "Sign in for testing" }).click();
  await expect(page.getByRole("alert").filter({ hasText: "New accounts are closed" })).toBeVisible();
  await phoneLayout(page, "verifier-login-closed");

  await page.getByLabel("Email").fill(E2E_OWNER);
  await page.getByRole("button", { name: "Sign in for testing" }).click();
  await expect(page.getByRole("heading", { name: "Your week" })).toBeVisible();
  await phoneLayout(page, "verifier-home");
  expect((await page.request.get("/api/status")).status()).toBe(200);

  // A signed-in visit to /login goes home.
  await page.goto("/login");
  await expect(page).toHaveURL(/\/$/);
});
