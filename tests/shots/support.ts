import { spawn, type ChildProcess } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { expect, test as base, type Locator, type Page } from "@playwright/test";
import { E2E_ENV, E2E_PASSWORD } from "../e2e/env";

/** Where the screenshots go. Without SHOTS_DIR nothing is written and the spec only checks the screens open. */
export const SHOTS_DIR = process.env.SHOTS_DIR ?? "";

/** One screenshot, named after the handoff proof it matches (for example `today.png`). */
export async function shot(page: Page, name: string, options: { full?: boolean } = {}) {
  expect(name, "a proof name").toMatch(/\.png$/);
  // Sheets settle as they rise; a toast or a spinner may be mid-turn.
  await page.waitForTimeout(450);
  if (!SHOTS_DIR) return;
  fs.mkdirSync(SHOTS_DIR, { recursive: true });
  await page.screenshot({ path: path.join(SHOTS_DIR, name), scale: "css", fullPage: options.full ?? false });
  shots.push(name);
}
export const shots: string[] = [];

export async function logIn(page: Page, password = E2E_PASSWORD) {
  await page.goto("/login");
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Log in" }).click();
  await expect(page).not.toHaveURL(/\/login/);
}

export const button = (page: Page | Locator, name: string | RegExp, exact = true) => page.getByRole("button", { name, exact });
export const link = (page: Page | Locator, name: string | RegExp, exact = true) => page.getByRole("link", { name, exact });

/** A second copy of the built app, started without a password, for the "Login not set up" screen. */
export async function withServerWithoutPassword<T>(port: number, run: (origin: string) => Promise<T>): Promise<T> {
  const child: ChildProcess = spawn("npx", ["next", "start", "--port", String(port)], {
    env: { ...process.env, ...E2E_ENV, APP_PASSWORD: "", NEXT_TELEMETRY_DISABLED: "1" },
    stdio: "ignore",
  });
  try {
    const origin = `http://localhost:${port}`;
    for (let attempt = 0; attempt < 60; attempt++) {
      try {
        if ((await fetch(`${origin}/login`)).ok) break;
      } catch {
        /* not up yet */
      }
      await new Promise((resolve) => setTimeout(resolve, 500));
    }
    return await run(origin);
  } finally {
    child.kill();
  }
}

/** The table scene is Random by default; the proofs show Candlelight, so every page starts on it. */
export const SCENE_INIT = () => window.localStorage.setItem("dejeuner.table.v2", JSON.stringify({ mode: 11 }));

export const test = base.extend({
  page: async ({ page }, provide) => {
    await page.addInitScript(SCENE_INIT);
    await provide(page);
  },
});

/** Scrolls the page's own scroll area so `target` is at the top, the way the proofs frame an open meal. */
export async function scrollToTop(target: Locator, offset = 8) {
  await target.evaluate((element, gap) => {
    const scroller = element.closest(".leaf-scroll") as HTMLElement | null;
    if (!scroller) return element.scrollIntoView({ block: "start" });
    const top = element.getBoundingClientRect().top - scroller.getBoundingClientRect().top + scroller.scrollTop;
    scroller.scrollTop = Math.max(0, top - gap);
  }, offset);
}

/** Scrolls the page's own scroll area back to the top. */
export async function scrollHome(page: Page) {
  await page.evaluate(() => document.querySelectorAll(".leaf-scroll").forEach((element) => (element.scrollTop = 0)));
}
