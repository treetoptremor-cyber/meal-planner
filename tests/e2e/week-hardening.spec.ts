import { finishReview } from "./plan-navigation";
// Phase 8 in the browser: progress while planning, errors with a retry, empty states,
// limits and headers.
import path from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { E2E_PASSWORD } from "./env";

test.describe.configure({ mode: "serial" });

/** A Monday far from the weeks other tests plan. */
const WEEK = "2027-09-06";
const PROGRESS = "application/x-ndjson";

async function logIn(page: Page) {
  await page.goto("/login");
  await page.getByLabel("Password").fill(E2E_PASSWORD);
  await page.getByRole("button", { name: "Log in" }).click();
  await expect(page.getByRole("heading", { name: "Your week" })).toBeVisible();
}

/** Invariant 5: no sideways scrolling and tap targets of at least 44 px. */
async function checkPhoneLayout(page: Page, name: string) {
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow, `${name}: horizontal overflow`).toBeLessThanOrEqual(0);
  const small = await page.locator("a, button, input, select, textarea").evaluateAll((elements) =>
    elements
      .filter((element) => element.getClientRects().length > 0)
      .map((element) => ({ box: element.getBoundingClientRect(), text: element.outerHTML.slice(0, 120) }))
      .filter(({ box }) => box.width < 43.9 || box.height < 43.9)
      .map(({ text }) => text),
  );
  expect(small, `${name}: small tap targets`).toEqual([]);
  if (process.env.SCREENSHOTS_DIR) {
    await page.screenshot({ path: path.join(process.env.SCREENSHOTS_DIR, `${name}.png`), scale: "css" });
  }
}

const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });
const alert = (page: Page, text: string | RegExp) => page.getByRole("alert").filter({ hasText: text });
const meals = (page: Page) => page.getByRole("listitem", { name: /(lunch|dinner)$/ });

/** A person to plan for, removed again afterwards (unless there is no one else). */
async function withPerson(page: Page, work: () => Promise<void>) {
  const hardy = async () => {
    const people = (await (await page.request.get("/api/household")).json()).people as { id: number; name: string }[];
    return people.find(({ name }) => name === "Hardy");
  };
  if (!(await hardy())) expect((await page.request.post("/api/people", { data: { name: "Hardy" } })).ok()).toBe(true);
  expect((await page.request.post("/api/onboarding/complete")).ok()).toBe(true);
  const { id } = (await hardy())!;
  try {
    await work();
  } finally {
    await page.request.delete(`/api/people/${id}`);
  }
}

test("pages and API answers carry the security headers", async ({ page, request }) => {
  for (const url of ["/login", "/api/status"]) {
    const headers = (await request.get(url)).headers();
    expect(headers["x-frame-options"], url).toBe("DENY");
    expect(headers["x-content-type-options"], url).toBe("nosniff");
    expect(headers["content-security-policy"], url).toContain("frame-ancestors 'none'");
    expect(headers["referrer-policy"], url).toBe("strict-origin-when-cross-origin");
    expect(headers["x-powered-by"], url).toBeUndefined();
  }
  await logIn(page);
  expect((await page.request.get("/api/household")).headers()["cache-control"]).toBe("no-store");
});

test("too many wrong passwords make that address wait", async ({ page }) => {
  // An address of its own, so no other test is blocked. The browser and `page.request`
  // each have to be told.
  const address = { "x-forwarded-for": "203.0.113.50" };
  await page.setExtraHTTPHeaders(address);
  const post = (password: string) =>
    page.request.post("/api/auth/login", { form: { password }, headers: address, maxRedirects: 0 });
  for (let attempt = 0; attempt < 10; attempt++) {
    expect((await post("not the password")).headers().location).toBe("/login?error=password");
  }
  const blocked = await post(E2E_PASSWORD);
  expect(blocked.headers().location).toBe("/login?error=wait");
  expect(blocked.headers()["set-cookie"]).toBeUndefined();

  await page.goto("/login");
  await page.getByLabel("Password").fill(E2E_PASSWORD);
  await button(page, "Log in").click();
  await expect(alert(page, "Too many tries")).toBeVisible();
  await checkPhoneLayout(page, "hardening-1-login-wait");
});

test("oversized requests are refused with a readable message", async ({ page }) => {
  await logIn(page);
  const photo = await page.request.post("/api/pantry/parse", {
    multipart: { photos: { name: "big.png", mimeType: "image/png", buffer: Buffer.alloc(6_000_000, 1) } },
  });
  expect(photo.status()).toBe(413);
  expect((await photo.json()).error).toContain("too large");
  const json = await page.request.post("/api/people", { data: { name: "x".repeat(400_000) } });
  expect(json.status()).toBe(413);
});

test("planning shows how far it has got", async ({ page }) => {
  // Holds the answer after one step, so the screen can be looked at while it waits.
  await page.addInitScript(() => {
    const real = window.fetch.bind(window);
    const held = window as unknown as { release?: () => void; asked?: string | null };
    window.fetch = async (input, init) => {
      if (input !== "/api/plan" || init?.method !== "POST") return real(input, init);
      held.asked = new Headers(init.headers).get("accept");
      const released = new Promise<void>((resolve) => (held.release = resolve));
      const body = new ReadableStream<Uint8Array>({
        async start(controller) {
          const step = { type: "step", progress: { step: 2, steps: 5, label: "Asking the AI for 7 meals" } };
          controller.enqueue(new TextEncoder().encode(`${JSON.stringify(step)}\n`));
          await released;
          const response = await real(input, init);
          controller.enqueue(new Uint8Array(await response.arrayBuffer()));
          controller.close();
        },
      });
      return new Response(body, { headers: { "content-type": "application/x-ndjson" } });
    };
  });
  await page.clock.setFixedTime(new Date(`${WEEK}T12:00:00`));
  await logIn(page);
  await withPerson(page, async () => {
    await page.goto("/");
    await page.getByRole("link", { name: "Plan my week", exact: true }).click();
    await button(page, "Make the plan").click();
    await expect(page.getByRole("status").filter({ hasText: "Planning your meals…" })).toBeVisible();
    await expect(page.getByTestId("spinner")).toBeVisible();
    await expect(page.getByRole("progressbar", { name: "Progress" })).toBeVisible();
    await expect(page.getByText("Step 2 of 5: Asking the AI for 7 meals")).toBeVisible();
    await expect(page.getByText(/Still working \(\d+ s\)/)).toBeVisible({ timeout: 15_000 });
    await checkPhoneLayout(page, "hardening-2-planning");
    expect(await page.evaluate(() => (window as unknown as { asked: string }).asked)).toBe(PROGRESS);
    await page.evaluate(() => (window as unknown as { release: () => void }).release());
    await finishReview(page);
    await expect(meals(page)).toHaveCount(14);
    await expect(page.getByTestId("spinner")).toHaveCount(0);

    // The server really does answer line by line.
    const again = await page.request.post("/api/plan/replan", { data: { week: WEEK }, headers: { Accept: PROGRESS } });
    expect(again.headers()["content-type"]).toBe(PROGRESS);
    const lines = (await again.text())
      .trim()
      .split("\n")
      .map((line) => JSON.parse(line));
    expect(lines.filter((line) => line.type === "step").length).toBeGreaterThanOrEqual(3);
    expect(lines.at(-1)).toMatchObject({ type: "done", data: { week: WEEK, planned: true } });
  });
});

test("a failed or cut-off request offers to try again", async ({ page }) => {
  const week = "2027-09-13";
  await page.clock.setFixedTime(new Date(`${week}T12:00:00`));
  await logIn(page);
  await withPerson(page, async () => {
    await page.goto("/");
    await page.getByRole("link", { name: "Plan my week", exact: true }).click();

    const step = { type: "step", progress: { step: 2, steps: 5, label: "Asking the AI" } };
    await page.route("**/api/plan", (route) =>
      route.fulfill({ status: 200, contentType: PROGRESS, body: `${JSON.stringify(step)}\n` }),
    );
    await button(page, "Make the plan").click();
    await expect(alert(page, "The connection dropped before it finished")).toBeVisible();
    await checkPhoneLayout(page, "hardening-3-cut-off");

    await page.unroute("**/api/plan");
    await page.route("**/api/plan", (route) =>
      route.fulfill({ status: 429, json: { error: "That's a lot of AI requests at once. Wait a minute, then try again." } }),
    );
    await button(page, "Try again").click();
    await expect(alert(page, "Wait a minute")).toBeVisible();

    await page.unroute("**/api/plan");
    await page.route("**/api/plan", (route) => route.abort());
    await button(page, "Try again").click();
    await expect(alert(page, "Couldn't reach the app")).toBeVisible();

    await page.unroute("**/api/plan");
    await button(page, "Try again").click();
    await finishReview(page);
    await expect(meals(page)).toHaveCount(14);
  });
});

test("a screen that didn't load can be loaded again", async ({ page }) => {
  await logIn(page);
  for (const [url, pattern, message, loaded] of [
    ["/", "**/api/plan?**", "The plan didn't load.", /^Week of /],
    ["/diary", "**/api/intake?**", "Your notes didn't load.", /^Eaten$/],
  ] as const) {
    await page.route(pattern, (route) =>
      route.fulfill({ status: 500, json: { error: "Something went wrong. Please try again." } }),
    );
    await page.goto(url);
    await expect(page.getByText(message)).toBeVisible();
    await button(page, "Dismiss").click();
    await checkPhoneLayout(page, `hardening-4-not-loaded${url === "/" ? "" : "-diary"}`);
    await page.unroute(pattern);
    await button(page, "Load again").click();
    await expect(page.getByRole("heading", { name: loaded })).toBeVisible();
  }
});

test("empty results and missing pages say so", async ({ page }) => {
  await logIn(page);
  const added = await page.request.post("/api/library", { data: { links: "https://nothing.example.com/hardening" } });
  const { cards } = (await added.json()) as { cards: { id: number; sourceUrl: string | null }[] };
  try {
    await page.goto("/library");
    await page.getByLabel("Search").fill("zzzz-no-such-dish");
    await expect(page.getByText("No cards match.")).toBeVisible();
    await button(page, "Clear search and filters").scrollIntoViewIfNeeded();
    await checkPhoneLayout(page, "hardening-5-no-match");
    await button(page, "Clear search and filters").click();
    await expect(page.getByText("No cards match.")).toHaveCount(0);
    await expect(page.getByLabel("Search")).toHaveValue("");
  } finally {
    for (const card of cards.filter((card) => card.sourceUrl?.includes("nothing.example.com"))) {
      await page.request.delete(`/api/library/${card.id}`);
    }
  }

  const missing = await page.goto("/no-such-page");
  expect(missing!.status()).toBe(404);
  await expect(page.getByRole("heading", { name: "Page not found" })).toBeVisible();
  await checkPhoneLayout(page, "hardening-6-not-found");
  await page.getByRole("link", { name: "Go to your week" }).click();
  await expect(page.getByRole("heading", { name: "Your week" })).toBeVisible();
});

test("the rename button stays on one line beside a long name", async ({ page }) => {
  await logIn(page);
  await withPerson(page, async () => {
    await page.goto("/onboarding?step=1");
    await page.getByLabel("Name of Hardy").fill("Hardy with a considerably longer name");
    const box = (await button(page, "Save").boundingBox())!;
    expect(box.height).toBeLessThanOrEqual(52);
    expect(box.width).toBeGreaterThanOrEqual(56);
    await checkPhoneLayout(page, "hardening-7-rename");
  });
});
