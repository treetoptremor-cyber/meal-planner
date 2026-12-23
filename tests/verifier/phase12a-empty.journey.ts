// Verifier (phase 12a): with two pages, before anything is set up, no menu page leaves its right-hand
// page blank. The week, Today and Plan my week face the table scene; Notes offers Set up your
// household; the list pages offer their first action. Each page loads only the painting it shows.
// Screenshots go to verification/phase-12a/ with VERIFY_SHOTS=1.
import path from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { E2E_OWNER } from "../e2e/env";

const SHOTS = path.join(process.cwd(), process.env.VERIFY_SHOTS === "1" ? "verification/phase-12a" : "test-results/verifier-phase-12a");

async function logIn(page: Page) {
  await page.goto("/login");
  await page.getByLabel("Email").fill(E2E_OWNER);
  await page.getByRole("button", { name: "Sign in for testing" }).click();
  await expect(page).not.toHaveURL(/\/login/);
}

test("an empty app at 780x844: every menu page puts something on its right-hand page", async ({ page }) => {
  await page.setViewportSize({ width: 780, height: 844 });
  await logIn(page);
  expect((await (await page.request.get("/api/household")).json()).people, "an empty database").toEqual([]);
  const right = page.getByTestId("right-page");
  const facing = page.locator(".leaf").nth(1);
  const scenes: string[] = [];
  page.on("request", (request) => {
    if (/\/scene-\d+\.[\w-]+\.webp$/.test(new URL(request.url()).pathname)) scenes.push(new URL(request.url()).pathname);
  });
  const expectations: [string, (name: string) => Promise<void>][] = [
    ["/today", async (url) => void (await expect(facing.locator("[data-scene]").first(), `${url}: the table scene faces the set-up page`).toBeVisible())],
    ["/", async (url) => void (await expect(facing.locator("[data-scene]").first(), `${url}: the table scene faces the set-up page`).toBeVisible())],
    ["/plan", async (url) => void (await expect(facing.locator("[data-scene]").first(), `${url}: the table scene faces the set-up page`).toBeVisible())],
    ["/notes", async (url) => void (await expect(right.locator("a, button").filter({ hasText: "Set up your household" }).first(), url).toBeVisible())],
    ["/library", async (url) => void (await expect(right.locator("a, button").first(), `${url}: a first action`).toBeVisible())],
    ["/foods", async (url) => void (await expect(right.getByRole("link", { name: "Pantry", exact: true }), url).toHaveAttribute("href", "/pantry"))],
    ["/profile", async (url) => void (await expect(right.getByText(/add each person/i), `${url}: points to adding a person`).toBeVisible())],
    ["/pantry", async (url) => void (await expect(right.getByRole("heading", { name: "Shopping List" }), url).toBeVisible())],
    ["/shopping", async (url) => void (await expect(right.getByRole("heading", { name: "Shopping List" }), url).toBeVisible())],
    ["/prep", async (url) => void (await expect(right.getByTestId("record"), `${url}: the first template`).toHaveCount(1))],
  ];
  const blank: string[] = [];
  for (const [url, check] of expectations) {
    scenes.length = 0;
    await page.goto(url);
    await page.waitForLoadState("networkidle");
    await check(url);
    const text = ((await facing.innerText()) ?? "").replace(/\s+/g, " ").trim();
    const painted = await facing.locator("[data-scene]").count();
    // The right page has more than its running title, or shows the table scene.
    // Foods now has one short, verified action, the Pantry link above.
    if (url !== "/foods" && painted === 0 && text.replace(/^[A-Z ]+$/, "").length < 20) blank.push(`${url}: "${text}"`);
    // Only the painting it shows: one scene where the scene faces the page, none otherwise.
    expect(new Set(scenes).size, `${url} loaded ${JSON.stringify(scenes)} and shows ${painted} scene(s)`).toBe(painted ? 1 : 0);
    await page.screenshot({ path: path.join(SHOTS, `verifier-empty-app${url === "/" ? "-week" : url.replace("/", "-")}-780.png`), scale: "css" });
  }
  expect(blank, "right-hand pages left blank").toEqual([]);
});
