// Verifier (phase 8): on a fresh production server, open the Library page before anything
// else, then add links. Run on its own so the server is fresh:
//   npx playwright test --config tests/verifier/phase8-journey.config.ts phase8-library-first
import path from "node:path";
import { expect, test } from "@playwright/test";
import { E2E_PASSWORD } from "../e2e/env";

test("opening the Library page first, then adding a link, works", async ({ page }) => {
  await page.goto("/login");
  await page.getByLabel("Password").fill(E2E_PASSWORD);
  await page.getByRole("button", { name: "Log in", exact: true }).click();
  await expect(page).not.toHaveURL(/login/);
  await page.goto("/library");
  await page.screenshot({ path: path.resolve(process.cwd(), "verification/phase-8/verifier-empty-library.png"), scale: "css" });
  const response = await page.request.post("/api/library", {
    data: { links: "https://recipes.example.com/lemon-chickpea-skillet" },
  });
  expect(response.status(), await response.text()).toBe(200);
  await page.reload();
  await expect(page.getByRole("list", { name: "Recipes" }).getByRole("listitem")).toHaveCount(1);
});
