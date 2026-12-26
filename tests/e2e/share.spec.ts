// A shopping list shared by link: someone with no account opens it, ticks things off, keeps
// ticking with no signal, and loses it when the sharer stops sharing.
import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import type { SharedList } from "@/lib/plan/share";
import { E2E_OWNER } from "./env";

test.describe.configure({ mode: "serial" });
test.use({ serviceWorkers: "allow" });

/** A Monday far from the weeks other tests plan. */
const WEEK = "2028-10-02";

const box = (page: Page, name: string) => page.getByRole("checkbox", { name: new RegExp(`^(✓\\s*)?${name}`, "i") });
const workerReady = (page: Page) =>
  page.evaluate(async () => {
    await navigator.serviceWorker.ready;
    if (!navigator.serviceWorker.controller) await new Promise((resolve) => navigator.serviceWorker.addEventListener("controllerchange", resolve, { once: true }));
  });

async function looksRight(page: Page, name: string) {
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow, `${name}: horizontal overflow`).toBeLessThanOrEqual(0);
  const { violations } = await new AxeBuilder({ page }).analyze();
  expect(violations.filter(({ impact }) => impact === "serious" || impact === "critical").map(({ id, nodes }) => [id, nodes[0].html]), name).toEqual([]);
}

test("someone with the link ticks off the list with no account, even with no signal", async ({ page, browser }) => {
  await page.goto("/login");
  await page.getByLabel("Email").fill(E2E_OWNER);
  await page.getByRole("button", { name: "Sign in for testing" }).click();
  await expect(page).not.toHaveURL(/\/login/);
  const people = (await (await page.request.get("/api/household")).json()).people as unknown[];
  const added = people.length ? null : await page.request.post("/api/people", { data: { name: "Juniper" } });
  expect((await page.request.post("/api/onboarding/complete")).ok()).toBe(true);
  expect((await page.request.post("/api/plan", { data: { week: WEEK } })).ok()).toBe(true);

  // Shared from the Shopping List.
  await page.goto(`/shopping?week=${WEEK}`);
  await page.getByRole("button", { name: "Share list" }).click();
  await page.getByRole("button", { name: "Make a link" }).click();
  const link = await page.getByLabel("Link").inputValue();
  expect(link).toMatch(/\/list\/[A-Za-z0-9_-]{43}$/);
  const token = link.split("/list/")[1];
  const stateOf = async (id: number) =>
    ((await (await page.request.get(`/api/list/${token}?week=${WEEK}`)).json()) as SharedList).shopping.find((item) => item.id === id)?.checked;

  const list = ((await (await page.request.get(`/api/list/${token}?week=${WEEK}`)).json()) as SharedList).shopping;
  const [first, second, third] = list.filter((item) => !item.checked && !item.uncertain && item.qty !== null);
  expect(third, "the week needs at least three things").toBeDefined();

  // A phone that has never signed in.
  const guestContext = await browser.newContext({ serviceWorkers: "allow", viewport: { width: 390, height: 844 } });
  const guest = await guestContext.newPage();
  await guest.goto(`${new URL(link).pathname}?week=${WEEK}`);
  await expect(guest.getByRole("heading", { name: "Shopping List" })).toBeVisible();
  await expect(guest.getByText("Shared with you")).toBeVisible();
  await expect(box(guest, first.name)).toBeEnabled();
  await looksRight(guest, "shared list");
  await box(guest, first.name).click();
  await expect(box(guest, first.name)).toBeChecked();
  await expect.poll(() => stateOf(first.id)).toBe(true);
  await workerReady(guest);

  // No signal in the shop.
  await guestContext.setOffline(true);
  await box(guest, second.name).click();
  await expect(guest.getByText("1 tick is kept on this phone")).toBeVisible();
  // Opened again, the phone shows its own copy of this list.
  await guest.reload();
  await expect(guest).toHaveURL(/\/offline\?from=%2Flist%2F/);
  await expect(box(guest, first.name)).toBeChecked();
  await expect(box(guest, second.name)).toBeChecked();
  await box(guest, third.name).click();
  await expect(guest.getByRole("status")).toContainText("2 ticks are kept");

  // Back online: back to the list, and the ticks arrive.
  await guestContext.setOffline(false);
  await expect(guest).toHaveURL(new RegExp(`/list/${token}`));
  await expect.poll(() => stateOf(third.id)).toBe(true);
  expect(await stateOf(second.id)).toBe(true);

  // Sharing stops: the link opens nothing.
  await page.getByRole("button", { name: "Stop sharing" }).click();
  await page.getByRole("button", { name: "Tap again to stop the link working" }).click();
  await expect(page.getByRole("button", { name: "Make a link" })).toBeVisible();
  await guest.reload();
  await expect(guest.getByText("This shopping list isn't shared any more.")).toBeVisible();
  await expect(box(guest, first.name)).toHaveCount(0);

  await guestContext.close();
  if (added) for (const { id, name } of (await (await page.request.get("/api/household")).json()).people) if (name === "Juniper") await page.request.delete(`/api/people/${id}`);
});
