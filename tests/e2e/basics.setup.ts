// Every spec shares one database, and its household stands for one already using the app. Phase
// 12f asks a new household, once, which kitchen basics it has; unanswered, that sheet would
// stand in front of Plan my week for whichever spec opened it first. So it is skipped here,
// before any of them. phase12f.spec.ts tests the question on empty servers of its own.
import { expect, test } from "@playwright/test";
import { E2E_OWNER } from "./env";

test("the shared household has already been asked about kitchen basics", async ({ page }) => {
  await page.goto("/login");
  await page.getByLabel("Email").fill(E2E_OWNER);
  await page.getByRole("button", { name: "Sign in for testing", exact: true }).click();
  await expect(page).not.toHaveURL(/\/login/);
  expect((await page.request.post("/api/pantry/basics", { data: { have: [] } })).ok()).toBe(true);
});
