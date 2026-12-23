// Verifier (phase 8): on a fresh production server, open the Library page before anything
// else, then add links. Run on its own so the server is fresh:
//   npx playwright test --config tests/verifier/phase8-journey.config.ts phase8-library-first
import path from "node:path";
import { expect, test } from "@playwright/test";
import { E2E_OWNER } from "../e2e/env";

test("opening the Library page first, then adding a link, works", async ({ page }) => {
  await page.goto("/login");
  await page.getByLabel("Email").fill(E2E_OWNER);
  await page.getByRole("button", { name: "Sign in for testing", exact: true }).click();
  await expect(page).not.toHaveURL(/login/);
  await page.goto("/library");
  await page.screenshot({ path: path.resolve(process.cwd(), "verification/phase-8/verifier-empty-library.png"), scale: "css" });
  const url = "https://recipes.example.com/lemon-chickpea-skillet";
  const response = await page.request.post("/api/library", { data: { links: url } });
  expect(response.status(), await response.text()).toBe(200);
  // Recheck 1: when run after phase8-final the card may already exist, so look for this
  // link's card by its address and title rather than counting cards.
  const body = (await response.json()) as { cards: { title: string; sourceUrl: string }[] };
  const card = body.cards.find((c) => c.sourceUrl === url);
  expect(card, JSON.stringify(body.cards.map((c) => c.sourceUrl))).toBeTruthy();
  await page.reload();
  await expect(page.getByRole("list", { name: "Recipes" }).getByRole("listitem").filter({ hasText: card!.title })).toHaveCount(1);
  // The Foods page also renders through the cache: open it, then add a YouTube link and
  // parse pantry text (exact() and ordered() inputs), all of which must still succeed.
  expect((await page.goto("/foods"))?.status()).toBe(200);
  const video = await page.request.post("/api/library", { data: { links: "https://youtu.be/fixtureVid3" } });
  expect(video.status(), await video.text()).toBe(200);
  const parse = await page.request.post("/api/pantry/parse", { multipart: { text: "ground turkey, 1 lb", today: "2027-06-07" } });
  expect(parse.status(), await parse.text()).toBe(200);
});
