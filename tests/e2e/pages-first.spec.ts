// A production build gives pages and API routes separate copies of the same modules, while
// anything kept on `globalThis` is shared between them and belongs to whichever copy made
// it. The other specs share a server, so they can't say which came first. This one starts
// its own from the same build and opens the pages before it calls any API.
import { spawn, type ChildProcess } from "node:child_process";
import path from "node:path";
import { expect, test, type APIResponse } from "@playwright/test";
import { E2E_ENV, E2E_OWNER, E2E_PORT } from "./env";

const PORT = E2E_PORT + 1;
const ORIGIN = `http://localhost:${PORT}`;
const WEEK = "2027-06-07";

test.use({ baseURL: ORIGIN });

let server: ChildProcess | undefined;
let log = "";

const answers = () => fetch(`${ORIGIN}/login`).then((response) => response.ok).catch(() => false);

test.beforeAll(async () => {
  // A server already there would not be fresh.
  expect(await answers(), `something is already running on port ${PORT}`).toBe(false);
  server = spawn(process.execPath, [path.resolve("node_modules/next/dist/bin/next"), "start", "--port", `${PORT}`], {
    env: { ...process.env, ...E2E_ENV, NEXT_TELEMETRY_DISABLED: "1" },
  });
  server.stdout?.on("data", (data) => (log += data));
  server.stderr?.on("data", (data) => (log += data));
  await expect.poll(answers, { timeout: 30_000, message: "the server did not start" }).toBe(true);
});

test.afterAll(() => {
  server?.kill();
});

async function ok(response: APIResponse) {
  expect(response.status(), `${response.url()} ${await response.text()}\n${log}`).toBe(200);
  return response.json();
}

test("every API still works after the pages are opened first", async ({ page }) => {
  await page.goto("/login");
  await page.getByLabel("Email").fill(E2E_OWNER);
  await page.getByRole("button", { name: "Sign in for testing", exact: true }).click();
  await expect(page).not.toHaveURL(/login/);
  // Library comes first: rendering it creates the shared database and cache.
  for (const url of ["/library", "/foods", "/pantry", "/diary", "/profile", "/"]) {
    expect((await page.goto(url))?.status(), url).toBe(200);
  }
  const api = page.request;

  // A web page and a video: both are cached under their exact address or ID.
  const library = await ok(
    await api.post("/api/library", {
      data: { links: "https://recipes.example.com/lemon-chickpea-skillet\nhttps://youtu.be/fixtureVid3" },
    }),
  );
  expect(library.cards).toHaveLength(2);

  // An amount on its own makes the order of the list matter to the cache.
  const parsed = await ok(
    await api.post("/api/pantry/parse", { multipart: { text: "ground turkey, 1 lb", today: WEEK } }),
  );
  expect(parsed.items.length).toBeGreaterThan(0);

  // Database writes, through the connection a page opened.
  await ok(await api.post("/api/people", { data: { name: "Sam" } }));
  await ok(
    await api.post("/api/pantry", {
      data: {
        source: "manual",
        items: [
          { name: "carrot", category: "produce", kind: "tracked", qty: 3, unit: "item", grams: 180, status: "in", useBy: null },
        ],
      },
    }),
  );
  await ok(await api.post("/api/foods/match"));
  const plan = await ok(await api.post("/api/plan", { data: { week: WEEK } }));
  const dinner = plan.days[0].meals.find((meal: { slot: string }) => meal.slot === "dinner");
  await ok(await api.post(`/api/plan/meals/${dinner.id}/cook`, { data: {} }));
  await ok(await api.delete(`/api/plan/meals/${dinner.id}/cook`));
});
