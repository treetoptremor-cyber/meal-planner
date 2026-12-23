// Verifier (phase 12a): the look, the menu and the two-page layout, checked where the builder's own
// spec (tests/e2e/phase12a.spec.ts) doesn't reach. The pages its sweep leaves out, text contrast
// where axe can only say "needs review", both addresses of each partner pair, whether the two pages
// agree, scroll kept in all five list pages, every sheet, the scene's fallback storage, and which
// paintings load with two pages. VERIFY_SHOTS=1 writes the screenshots to verification/phase-12a.
import { mkdirSync } from "node:fs";
import path from "node:path";
import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Browser, type Page } from "@playwright/test";
import { E2E_OWNER } from "../e2e/env";

// Not serial: a failing check here doesn't stop the others. Each worker seeds what it needs and
// takes it away again.
const SHOTS =
  process.env.VERIFY_SHOTS === "1"
    ? path.join(process.cwd(), "verification", "phase-12a")
    : path.join(process.cwd(), "test-results", "verifier-phase-12a");
mkdirSync(SHOTS, { recursive: true });

// A week no other spec plans, so Today has meals and the shopping list has items. The browser's
// clock is set to its Wednesday wherever the week matters.
const WEEK = "2028-02-07";
const WED = "2028-02-09";
const SIZES = [
  { name: "375", width: 375, height: 812 },
  { name: "390", width: 390, height: 844 },
  { name: "780", width: 780, height: 844 },
] as const;

const ALL_PAGES = [
  "/today",
  "/",
  "/plan",
  "/pantry",
  "/shopping",
  "/library",
  "/library/import",
  "/library/save-button",
  "/prep",
  "/foods",
  "/notes",
  "/profile",
  "/onboarding",
  "/design",
  "/this-page-is-not-here",
] as const;

/** Text to match exactly inside a RegExp. */
const literal = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

async function logIn(page: Page) {
  await page.goto("/login");
  await page.getByLabel("Email").fill(E2E_OWNER);
  await page.getByRole("button", { name: "Sign in for testing" }).click();
  await expect(page.getByRole("heading", { name: "Your week" })).toBeVisible();
}

async function onWednesday(page: Page) {
  await page.clock.setFixedTime(new Date(`${WED}T12:00:00`));
}

async function settle(page: Page) {
  await page.waitForLoadState("networkidle");
  await page.waitForTimeout(250);
}

async function shot(page: Page, name: string) {
  await page.screenshot({ path: path.join(SHOTS, `verifier-${name}.png`), scale: "css" });
}

/**
 * Invariant 5, inside the notebook too: the window never scrolls sideways, no page or sheet scrolls
 * sideways or clips its content at the side, and every visible control is at least 44 px.
 */
async function layout(page: Page, label: string) {
  const found = await page.evaluate(() => {
    const problems: string[] = [];
    const sideways = document.documentElement.scrollWidth - window.innerWidth;
    if (sideways > 0) problems.push(`window scrolls sideways by ${sideways}px`);
    for (const box of document.querySelectorAll<HTMLElement>(".leaf-scroll, .sheet")) {
      // A page clips sideways (overflow-x: hidden), so only a sheet could scroll sideways. A page is
      // checked for clipped content instead; the table scene bleeds to the page's edge on purpose.
      const extra = box.scrollWidth - box.clientWidth;
      if (box.classList.contains("sheet") && extra > 1) problems.push(`the sheet scrolls sideways by ${extra}px`);
      const edge = box.getBoundingClientRect();
      for (const element of box.querySelectorAll<HTMLElement>("*")) {
        if (element.closest(".painting-page, .scene-slot")) continue;
        const rect = element.getBoundingClientRect();
        if (!rect.width || getComputedStyle(element).visibility === "hidden") continue;
        if (rect.right > edge.right + 1 || rect.left < edge.left - 1) {
          problems.push(`clipped at the side: ${element.outerHTML.slice(0, 90)}`);
          break;
        }
      }
    }
    const small = [...document.querySelectorAll<HTMLElement>("a, button, input:not([type=hidden]), select, textarea, summary, [role=button], [role=checkbox]")]
      .filter((element) => element.getClientRects().length > 0 && getComputedStyle(element).visibility !== "hidden")
      .filter((element) => !element.closest("[inert]") && !element.closest("details:not([open]) > :not(summary)"))
      .map((element) => ({ rect: element.getBoundingClientRect(), html: element.outerHTML.slice(0, 100) }))
      .filter(({ rect }) => rect.width > 0 && (rect.width < 43.9 || rect.height < 43.9))
      .map(({ rect, html }) => `${Math.round(rect.width)}x${Math.round(rect.height)} ${html}`);
    return [...problems, ...small.map((entry) => `small target ${entry}`)];
  });
  expect(found, label).toEqual([]);
}

/** Serious and critical axe findings. */
async function axe(page: Page, label: string) {
  const results = await new AxeBuilder({ page }).analyze();
  const bad = results.violations
    .filter((violation) => violation.impact === "serious" || violation.impact === "critical")
    .map((violation) => `${violation.id}: ${violation.nodes.map((node) => node.target.join(" ")).slice(0, 3).join(" | ")}`);
  expect(bad, label).toEqual([]);
  return results.incomplete.filter((entry) => entry.id === "color-contrast").reduce((count, entry) => count + entry.nodes.length, 0);
}

/**
 * Text contrast worked out from the colours themselves, for every piece of visible text, since axe
 * leaves text over the paper texture as "needs review". Text on the brush swatch is measured from
 * the pixels behind it instead (see `swatchContrast`).
 */
async function contrast(page: Page, label: string) {
  const failures = await page.evaluate(() => {
    const canvas = document.createElement("canvas").getContext("2d")!;
    const rgba = (value: string) => {
      canvas.fillStyle = "#000";
      canvas.fillStyle = value;
      const normal = canvas.fillStyle as string;
      if (normal.startsWith("#")) return [1, 3, 5].map((at) => parseInt(normal.slice(at, at + 2), 16)).concat(1);
      const parts = normal.match(/[\d.]+/g)!.map(Number);
      return [parts[0], parts[1], parts[2], parts[3] ?? 1];
    };
    const over = (top: number[], bottom: number[]) => [0, 1, 2].map((c) => top[c] * top[3] + bottom[c] * (1 - top[3])).concat(1);
    const lum = (c: number[]) => {
      const [r, g, b] = c.slice(0, 3).map((v) => {
        const s = v / 255;
        return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
      });
      return 0.2126 * r + 0.7152 * g + 0.0722 * b;
    };
    const ratio = (a: number[], b: number[]) => {
      const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p);
      return (x + 0.05) / (y + 0.05);
    };
    const paper = rgba(getComputedStyle(document.documentElement).backgroundColor);
    const out: string[] = [];
    for (const element of document.body.querySelectorAll<HTMLElement>("*")) {
      const text = [...element.childNodes].filter((node) => node.nodeType === 3).map((node) => node.textContent ?? "").join("").trim();
      if (!text) continue;
      if (element.closest(".btn-primary, :disabled, [aria-disabled=true], [inert], svg, option, script, style")) continue;
      const style = getComputedStyle(element);
      const rect = element.getBoundingClientRect();
      if (!rect.width || !rect.height || style.visibility === "hidden" || style.display === "none") continue;
      if (element.closest("details:not([open]) > :not(summary)")) continue;
      // The background: each layer's colour from here down to the paper.
      const layers: number[][] = [];
      let opacity = 1;
      for (let at: HTMLElement | null = element; at; at = at.parentElement) {
        const own = getComputedStyle(at);
        opacity *= Number(own.opacity);
        const colour = rgba(own.backgroundColor);
        if (colour[3] > 0) layers.push(colour);
        if (colour[3] >= 1) break;
      }
      let background = paper;
      for (const layer of layers.reverse()) background = over(layer, background);
      const ink = rgba(style.color);
      const foreground = over([ink[0], ink[1], ink[2], ink[3] * opacity], background);
      const size = parseFloat(style.fontSize);
      const large = size >= 24 || (size >= 18.66 && Number(style.fontWeight) >= 700);
      const value = ratio(foreground, background);
      if (value < (large ? 3 : 4.5)) out.push(`${value.toFixed(2)}:1 "${text.slice(0, 40)}" ${style.color} on ${background.slice(0, 3).join(",")}`);
    }
    return out;
  });
  expect(failures, `${label}: text under WCAG AA contrast`).toEqual([]);
}

/** The light text on each primary button against the darkest-to-lightest pixels of the brush behind it. */
async function swatchContrast(page: Page, label: string) {
  const buttons = page.locator(".btn-primary:not(:disabled):visible");
  const count = await buttons.count();
  const results: string[] = [];
  for (let at = 0; at < count; at++) {
    const button = buttons.nth(at);
    if (!(await button.isVisible()) || (await button.evaluate((element) => !!element.closest("[inert]")))) continue;
    const box = await button.evaluate((element) => {
      const range = document.createRange();
      range.selectNodeContents(element);
      const rect = range.getBoundingClientRect();
      return { x: rect.x, y: rect.y, width: rect.width, height: rect.height, color: getComputedStyle(element).color };
    });
    if (box.width < 4 || box.y < 0 || box.y + box.height > page.viewportSize()!.height) continue;
    // Hide the words and icon, then read the pixels they sit on.
    await button.evaluate((element) => element.setAttribute("data-verifier-blank", ""));
    await page.addStyleTag({ content: "[data-verifier-blank]{color:transparent!important}[data-verifier-blank] svg{visibility:hidden}" });
    const png = await page.screenshot({ clip: { x: box.x, y: box.y, width: box.width, height: box.height }, scale: "css" });
    await button.evaluate((element) => element.removeAttribute("data-verifier-blank"));
    const worst = await page.evaluate(
      async ({ data, color }) => {
        const image = new Image();
        image.src = `data:image/png;base64,${data}`;
        await image.decode();
        const canvas = document.createElement("canvas");
        canvas.width = image.width;
        canvas.height = image.height;
        const context = canvas.getContext("2d")!;
        context.drawImage(image, 0, 0);
        const pixels = context.getImageData(0, 0, image.width, image.height).data;
        const channel = (v: number) => {
          const s = v / 255;
          return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
        };
        const lum = (r: number, g: number, b: number) => 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
        const all: number[] = [];
        for (let i = 0; i < pixels.length; i += 4) all.push(lum(pixels[i], pixels[i + 1], pixels[i + 2]));
        all.sort((a, b) => a - b);
        const ink = color.match(/[\d.]+/g)!.map(Number);
        const text = lum(ink[0], ink[1], ink[2]);
        const at = (q: number) => (text + 0.05) / (all[Math.floor(q * (all.length - 1))] + 0.05);
        return { median: at(0.5), p90: at(0.9) };
      },
      { data: png.toString("base64"), color: box.color },
    );
    results.push(`${(await button.innerText()).trim()}: median ${worst.median.toFixed(2)}:1, lightest tenth ${worst.p90.toFixed(2)}:1`);
    expect(worst.median, `${label} "${(await button.innerText()).trim()}" text on the brush (median)`).toBeGreaterThanOrEqual(4.5);
    expect(worst.p90, `${label} "${(await button.innerText()).trim()}" text on the lightest tenth of the brush`).toBeGreaterThanOrEqual(3);
  }
  if (results.length) console.log(`VERIFIER swatch ${label}: ${results.join("; ")}`);
}

const created = { people: [] as number[], cards: [] as number[], pantry: [] as number[], ticked: [] as number[] };

async function session(browser: Browser, baseURL: string | undefined, viewport = { width: 375, height: 812 }) {
  const context = await browser.newContext({ baseURL, viewport });
  const page = await context.newPage();
  await logIn(page);
  return { context, page };
}

test.beforeAll(async ({ browser, baseURL }) => {
  const { context, page } = await session(browser, baseURL);
  const request = page.request;
  // Two people at least, for the Profile list.
  const household = await (await request.get("/api/household")).json();
  if (household.people.length < 2) {
    for (const name of ["Ana Twelve", "Bo Twelve"]) {
      const latest = await (await request.post("/api/people", { data: { name } })).json();
      created.people.push(latest.people.find((person: { name: string; id: number }) => person.name === name).id);
    }
  }
  await request.post("/api/onboarding/complete");
  // Read cards for the quick library sheet, from fixture pages of our own.
  const before = new Set(((await (await request.get("/api/library")).json()).cards as { id: number }[]).map((card) => card.id));
  // Not the tofu page: a later spec (phase 3) expects tofu never to have been looked up.
  const links = ["https://recipes.example.com/lemon-chickpea-skillet", "https://recipes.example.com/lentil-apple-salad"];
  expect((await request.post("/api/library", { data: { links: links.join("\n") } })).ok()).toBe(true);
  for (const card of (await (await request.get("/api/library")).json()).cards as { id: number }[]) if (!before.has(card.id)) created.cards.push(card.id);
  const planned = await request.post("/api/plan", { data: { week: WEEK, today: WED } });
  expect(planned.ok(), await planned.text()).toBe(true);
  await context.close();
});

test.afterAll(async ({ browser, baseURL }) => {
  const { context, page } = await session(browser, baseURL);
  for (const id of created.ticked) await page.request.patch(`/api/plan/shopping/${id}`, { data: { checked: false, today: WED } });
  for (const item of (await (await page.request.get("/api/pantry")).json()).items as { id: number; name: string }[]) {
    if (created.pantry.includes(item.id) || /^verifier /i.test(item.name)) await page.request.delete(`/api/pantry/${item.id}`);
  }
  for (const id of created.cards) await page.request.delete(`/api/library/${id}`);
  for (const id of created.people) await page.request.delete(`/api/people/${id}`);
  await context.close();
});

test("every page, at 375x812, 390x844 and 780x844: no sideways scroll or clipping, 44 px targets, axe, and contrast", async ({ page }) => {
  test.setTimeout(420_000);
  await onWednesday(page);
  let needsReview = 0;
  for (const size of SIZES) {
    await page.setViewportSize({ width: size.width, height: size.height });
    await page.context().clearCookies();
    for (const url of ["/login", "/save"]) {
      await page.goto(url);
      await settle(page);
      await layout(page, `${url} at ${size.name}`);
      needsReview += await axe(page, `${url} at ${size.name}`);
      await contrast(page, `${url} at ${size.name}`);
      await swatchContrast(page, `${url} at ${size.name}`);
      await shot(page, `${url.slice(1)}-${size.name}`);
    }
    await logIn(page);
    for (const url of ALL_PAGES) {
      await page.goto(url);
      await settle(page);
      await layout(page, `${url} at ${size.name}`);
      needsReview += await axe(page, `${url} at ${size.name}`);
      await contrast(page, `${url} at ${size.name}`);
      await swatchContrast(page, `${url} at ${size.name}`);
      await shot(page, `${url === "/" ? "week" : url.slice(1).replace(/\//g, "-")}-${size.name}`);
    }
    // The sheets, open.
    await page.goto("/");
    await settle(page);
    await page.getByRole("button", { name: "Recipe library" }).click();
    await expect(page.getByRole("dialog", { name: "Recipe library" }).getByRole("link", { name: /Lemon Chickpea Skillet/ })).toBeVisible();
    await layout(page, `library sheet at ${size.name}`);
    needsReview += await axe(page, `library sheet at ${size.name}`);
    await contrast(page, `library sheet at ${size.name}`);
    await shot(page, `library-sheet-${size.name}`);
    await page.keyboard.press("Escape");
  }
  console.log(`VERIFIER axe left ${needsReview} text nodes as "needs review" for contrast; each was measured by contrast() instead`);
});

test("both addresses of each partner pair open side by side at 780x844, and one page shows at 390x844", async ({ page }) => {
  await onWednesday(page);
  await page.setViewportSize({ width: 780, height: 844 });
  await logIn(page);
  const pairs = [
    { urls: ["/today", "/"], left: /Wednesday, February 9/, right: "Your week" },
    { urls: ["/pantry", "/shopping"], left: "Pantry", right: "Shopping List" },
  ];
  for (const { urls, left, right } of pairs) {
    for (const url of urls) {
      await page.goto(url);
      await settle(page);
      const leaves = page.locator(".leaf");
      await expect(leaves, url).toHaveCount(2);
      await expect(leaves.nth(0).getByRole("heading", { name: left }).first(), `${url} left`).toBeVisible();
      await expect(leaves.nth(1).getByRole("heading", { name: right, exact: true }).first(), `${url} right`).toBeVisible();
      const [a, b] = await Promise.all([leaves.nth(0).boundingBox(), leaves.nth(1).boundingBox()]);
      expect(Math.abs(a!.width - b!.width), url).toBeLessThanOrEqual(1);
      expect(b!.x, url).toBeGreaterThanOrEqual(a!.x + a!.width - 1);
      await shot(page, `pair${url === "/" ? "-week" : url.replace("/", "-")}-780`);
    }
  }
  // On a phone each address is one page: the one it names.
  await page.setViewportSize({ width: 390, height: 844 });
  for (const [url, heading] of [["/today", /Wednesday, February 9/], ["/", "Your week"], ["/pantry", "Pantry"], ["/shopping", "Shopping List"]] as const) {
    await page.goto(url);
    await settle(page);
    await expect(page.locator(".leaf"), url).toHaveCount(1);
    await expect(page.getByRole("heading", { name: heading, exact: typeof heading === "string" }).first(), url).toBeVisible();
  }
  // Today's meals show with a painting each, and the masthead and the bottom actions stay in view
  // while the page scrolls.
  await page.goto("/today");
  await settle(page);
  await expect(page.locator(".leaf-scroll li")).toHaveCount(3);
  expect(await page.locator(".leaf-scroll li img").count()).toBe(3);
  await page.locator(".leaf-scroll").evaluate((element) => element.scrollTo({ top: element.scrollHeight }));
  expect(await page.locator(".leaf-scroll").evaluate((element) => element.scrollTop)).toBeGreaterThan(0);
  await expect(page.locator(".mast")).toBeInViewport();
  await expect(page.locator(".leaf").first().getByRole("link", { name: "Plan my week", exact: true })).toBeInViewport();
  await shot(page, "today-planned-390");
});

test("Plan my week sits beside Review meals as two different pages, planned or not", async ({ page }) => {
  await onWednesday(page);
  await page.setViewportSize({ width: 780, height: 844 });
  await logIn(page);
  await page.goto("/plan");
  await settle(page);
  const leaves = page.locator(".leaf");
  await expect(leaves).toHaveCount(2);
  await shot(page, "plan-planned-780");
  // The week is planned. The left page should be the batch-preps step, the right the meals to
  // review: never the same week view twice.
  const twice = await page.evaluate(() => {
    const [left, right] = [...document.querySelectorAll(".leaf")];
    const controls = (leaf: Element) =>
      [...leaf.querySelectorAll("button, a, h2")].map((element) => (element.textContent ?? "").replace(/\s+/g, " ").trim()).filter(Boolean);
    const theirs = new Set(controls(right));
    return [...new Set(controls(left).filter((text) => theirs.has(text) && !/^(Open menu|Recipe library|Déjeuner)$/.test(text)))];
  });
  expect(twice, "controls and headings shown on both pages at /plan").toEqual([]);
  await expect(leaves.nth(0).getByRole("heading", { name: /preps/i }).first(), "batch preps on the left").toBeVisible();
  await expect(leaves.nth(1).getByRole("listitem", { name: /dinner$/i }).first(), "meals to review on the right").toBeVisible();
  await expect(leaves.nth(0).getByRole("listitem", { name: /dinner$/i }), "no meals on the left").toHaveCount(0);

  // A week nobody planned, reached from the right page: the left page offers the plan, the right says so.
  const right = leaves.nth(1);
  for (let step = 0; step < 60; step++) {
    await right.getByRole("button", { name: "Next week" }).click();
    await settle(page);
    if (await right.getByText("Nothing planned for this week yet.").count()) break;
  }
  await expect(right.getByText("Nothing planned for this week yet.")).toBeVisible();
  await expect(leaves.nth(0).getByRole("button", { name: "Plan my meals" })).toBeVisible();
  await expect(right.getByRole("button", { name: "Plan my meals" })).toHaveCount(0);
  await shot(page, "plan-unplanned-780");
  const twiceUnplanned = await page.evaluate(() => {
    const [left, right] = [...document.querySelectorAll(".leaf")];
    const controls = (leaf: Element) =>
      [...leaf.querySelectorAll("button, a, h2")].map((element) => (element.textContent ?? "").replace(/\s+/g, " ").trim()).filter(Boolean);
    const theirs = new Set(controls(right));
    return [...new Set(controls(left).filter((text) => theirs.has(text) && !/^(Open menu|Recipe library|Déjeuner)$/.test(text)))];
  });
  expect(twiceUnplanned, "controls and headings shown on both pages for an unplanned week").toEqual([]);
});

for (const address of ["/shopping", "/pantry"]) {
  test(`the pages side by side agree at ${address}: ticking a shopping item shows in the Pantry, and pantry food leaves the list`, async ({ page }) => {
    await onWednesday(page);
    await page.setViewportSize({ width: 780, height: 844 });
    await logIn(page);
    await page.goto(address);
    await settle(page);
    const [left, right] = [page.locator(".leaf").nth(0), page.locator(".leaf").nth(1)];
    const listed = async () =>
      ((await (await page.request.get(`/api/plan?week=${WEEK}`)).json()).shopping as { id: number; name: string; checked: boolean }[]).filter((item) => !item.checked);
    const inPantry = async () => ((await (await page.request.get("/api/pantry")).json()).items as { id: number; name: string }[]).map((item) => item.name.toLowerCase());
    const pantryNow = await inPantry();
    const all = await listed();
    // Items whose name isn't the start of another's ("banana" and "banana oats"), so a row is found by name alone.
    const open = all.filter(
      (item) => !pantryNow.includes(item.name.toLowerCase()) && !all.some((other) => other !== item && other.name.toLowerCase().startsWith(`${item.name.toLowerCase()} `)),
    );
    expect(open.length, "items to buy").toBeGreaterThan(2);
    const [toTick, toAdd] = [open[0], open[1]];
    // Reads the pages make after a change: a few, never a loop.
    const reads: string[] = [];
    page.on("request", (request) => {
      if (request.method() === "GET" && /\/api\/(pantry|plan)\b/.test(new URL(request.url()).pathname)) reads.push(new URL(request.url()).pathname);
    });

    // Ticking an item on the Shopping List puts it in the pantry; the Pantry page beside it should say so.
    const row = right.getByRole("checkbox", { name: new RegExp(`^${literal(toTick.name)}(?:\\s+[×\\d.¼½¾⅓⅔]|$)`, "i") });
    await row.click();
    await expect(row).toHaveAttribute("aria-checked", "true");
    created.ticked.push(toTick.id);
    expect(await inPantry(), "the tick reached the pantry").toContain(toTick.name.toLowerCase());
    const fromTick = ((await (await page.request.get("/api/pantry")).json()).items as { id: number; name: string }[]).filter(
      (item) => item.name.toLowerCase() === toTick.name.toLowerCase(),
    );
    created.pantry.push(...fromTick.map((item) => item.id));
    const pantryShowsTick = await left
      .getByText(new RegExp(`^${literal(toTick.name)}$`, "i"))
      .first()
      .waitFor({ timeout: 3000 })
      .then(() => true)
      .catch(() => false);
    await shot(page, `pair${address.replace("/", "-")}-after-tick-780`);

    // The other way: food added by hand on the Pantry page leaves the Shopping List beside it.
    await left.getByRole("button", { name: "Add food" }).click();
    const sheet = page.getByRole("dialog");
    await sheet.getByRole("button", { name: "By hand" }).click();
    await sheet.getByLabel("Name").fill(toAdd.name);
    await sheet.getByRole("button", { name: "Add item" }).click();
    await expect(sheet.getByRole("status").filter({ hasText: new RegExp(literal(toAdd.name), "i") })).toBeVisible();
    await sheet.getByRole("button", { name: "Close" }).click();
    const added = ((await (await page.request.get("/api/pantry")).json()).items as { id: number; name: string }[]).filter(
      (item) => item.name.toLowerCase() === toAdd.name.toLowerCase(),
    );
    created.pantry.push(...added.map((item) => item.id));
    expect((await listed()).some((item) => item.id === toAdd.id || item.name === toAdd.name), "the server's list dropped it").toBe(false);
    const addedRow = right.getByRole("checkbox", { name: new RegExp(`^${literal(toAdd.name)}(?:\\s+[×\\d.¼½¾⅓⅔]|$)`, "i") });
    const shoppingDropsAdded = await expect(addedRow)
      .toHaveCount(0, { timeout: 3000 })
      .then(() => true)
      .catch(() => false);
    await shot(page, `pair${address.replace("/", "-")}-after-pantry-add-780`);
    await page.waitForTimeout(1500);
    console.log(`VERIFIER ${address} reads after two changes: ${JSON.stringify(reads)}`);
    expect(
      { [`Pantry page shows ticked "${toTick.name}"`]: pantryShowsTick, [`Shopping List drops "${toAdd.name}" added to the pantry`]: shoppingDropsAdded },
    ).toEqual({ [`Pantry page shows ticked "${toTick.name}"`]: true, [`Shopping List drops "${toAdd.name}" added to the pantry`]: true });
    // Two changes, each re-read once by the page beside it (and the test's own reads above, which aren't counted
    // here because page.request doesn't go through the page): no loop of reads.
    expect(reads.length, JSON.stringify(reads)).toBeLessThanOrEqual(6);
  });
}

test("in all five list pages, opening a record keeps the list's scroll and shows the record on the right", async ({ page }) => {
  await onWednesday(page);
  await page.setViewportSize({ width: 780, height: 420 });
  await logIn(page);
  const list = page.locator(".leaf-scroll").first();
  const right = page.getByTestId("right-page");
  const cases: { url: string; rows: string; title: (row: import("@playwright/test").Locator) => Promise<string> }[] = [
    { url: "/library", rows: 'ul[aria-label="Recipes"] > li > button[aria-expanded]', title: (row) => row.locator("span").first().innerText() },
    { url: "/prep", rows: "li > button[aria-expanded]", title: (row) => row.locator("span").first().innerText() },
    { url: "/foods", rows: "li > button[aria-expanded]", title: (row) => row.locator("span").first().innerText() },
    { url: "/profile", rows: "button[aria-expanded]", title: (row) => row.locator("span span").first().innerText() },
  ];
  for (const { url, rows, title } of cases) {
    await page.goto(url);
    await settle(page);
    const all = list.locator(rows);
    const count = await all.count();
    expect(count, `${url} rows`).toBeGreaterThan(1);
    // The first record shows on the right before anything is tapped.
    await expect(right.getByTestId("record"), `${url} first record`).toHaveCount(1);
    const target = all.nth(count - 1);
    // Scrolled so the row sits in the middle of the page: the list is away from its top.
    await target.evaluate((element) => element.scrollIntoView({ block: "center" }));
    const before = await list.evaluate((element) => element.scrollTop);
    expect(before, `${url} scrolled`).toBeGreaterThan(0);
    const name = (await title(target)).trim().split("\n")[0];
    await target.click();
    const exactly = new RegExp(`^${literal(name)}$`, "i");
    await expect(right.getByTestId("record").getByRole("heading", { name: exactly }).first(), `${url} record`).toBeVisible();
    expect(Math.abs((await list.evaluate((element) => element.scrollTop)) - before), `${url} scroll kept`).toBeLessThanOrEqual(2);
    await shot(page, `record${url.replace("/", "-")}-780`);
  }
  // Notes keeps its day, eaten list and summary choices on the left.
  await page.goto("/notes");
  await settle(page);
  const week = list.getByRole("button", { name: "Last 7 days" });
  await week.evaluate((element) => element.scrollIntoView({ block: "center" }));
  const before = await list.evaluate((element) => element.scrollTop);
  expect(before).toBeGreaterThan(0);
  await week.click();
  const days = right.getByRole("list", { name: "Last 7 days" }).getByRole("button");
  await expect(days).toHaveCount(7);
  await expect(days.nth(2)).toBeEnabled();
  expect(Math.abs((await list.evaluate((element) => element.scrollTop)) - before), "/notes scroll kept").toBeLessThanOrEqual(2);
  const day = (await days.nth(2).locator("span").first().innerText()).trim();
  await days.nth(2).click();
  await expect(list.getByTestId("diary-date")).toHaveText(day);
  await expect(list.getByRole("heading", { name: "Eaten" })).toBeVisible();
  await expect(right.getByRole("heading", { name: "Eaten" })).toHaveCount(0);
  await expect(right.getByTestId("diary-date")).toHaveCount(0);
  await week.click();
  await expect(right.locator('button[aria-current="date"]')).toContainText(day);
  await list.getByRole("button", { name: /^Totals/ }).click();
  await expect(right.getByRole("heading", { name: /Totals/ })).toBeVisible();
  await shot(page, "record-notes-780");
});

/** With two pages a sheet stays on the (left) page that opened it; with one it is as wide as the page. */
async function sheetOnItsPage(page: Page, name: string) {
  await page.waitForTimeout(300); // the sheet's rise
  const geometry = await page.evaluate(() => {
    const sheet = document.querySelector('[role="dialog"]')!.getBoundingClientRect();
    const leaves = [...document.querySelectorAll(".book > .leaf")].map((leaf) => leaf.getBoundingClientRect());
    const cover = document.querySelector(".sheet-overlay")!.getBoundingClientRect();
    const book = document.querySelector(".book")!.getBoundingClientRect();
    return {
      sheet: { left: sheet.left, right: sheet.right, width: sheet.width },
      leaves: leaves.map((box) => ({ left: box.left, right: box.right, width: box.width })),
      cover: { left: cover.left, right: cover.right },
      book: { left: book.left, right: book.right },
    };
  });
  const where = `${name} at ${page.viewportSize()!.width}px: ${JSON.stringify(geometry)}`;
  if (geometry.leaves.length === 2) {
    expect.soft(geometry.sheet.left, `${where}: starts on the left page`).toBeGreaterThanOrEqual(geometry.leaves[0].left - 1);
    expect.soft(geometry.sheet.right, `${where}: ends at the seam or before`).toBeLessThanOrEqual(geometry.leaves[0].right + 1);
    expect.soft(geometry.sheet.width, `${where}: fills its page`).toBeGreaterThanOrEqual(geometry.leaves[0].width - 1);
    expect.soft(geometry.cover.left <= geometry.book.left + 1 && geometry.cover.right >= geometry.book.right - 1, `${where}: the cover dims both pages`).toBe(true);
  } else {
    expect.soft(geometry.sheet.width, `${where}: as wide as the page`).toBeGreaterThanOrEqual(Math.min(geometry.leaves[0].width, 440) - 1);
  }
}

/** Focus is in the dialog. */
const inDialog = (page: Page) => page.evaluate(() => !!document.activeElement?.closest('[role="dialog"]'));

async function sheetChecks(page: Page, open: () => Promise<void>, name: string, opener: import("@playwright/test").Locator) {
  const scroller = page.locator(".leaf-scroll").first();
  const scroll = await scroller.evaluate((element) => element.scrollTop);
  for (const how of ["Escape", "Close"] as const) {
    await open();
    const sheet = page.getByRole("dialog", { name });
    await expect(sheet).toBeVisible();
    expect.soft(await inDialog(page), `${name}: focus moves in`).toBe(true);
    for (let step = 0; step < 25; step++) {
      await page.keyboard.press("Tab");
      expect.soft(await inDialog(page), `${name}: Tab ${step} stays inside`).toBe(true);
    }
    for (let step = 0; step < 4; step++) {
      await page.keyboard.press("Shift+Tab");
      expect.soft(await inDialog(page), `${name}: Shift+Tab ${step} stays inside`).toBe(true);
    }
    expect.soft((await sheet.boundingBox())!.height, `${name}: at most 93% tall`).toBeLessThanOrEqual(page.viewportSize()!.height * 0.93 + 1);
    await sheetOnItsPage(page, name);
    expect.soft(await page.evaluate(() => [...document.querySelectorAll(".book > .leaf")].every((leaf) => leaf.hasAttribute("inert"))), `${name}: every page blocked`).toBe(true);
    if (how === "Escape") await page.keyboard.press("Escape");
    else await sheet.getByRole("button", { name: "Close" }).click();
    await expect(sheet).toHaveCount(0);
    await expect.soft(opener, `${name}: ${how} gives focus back`).toBeFocused();
    expect.soft(await scroller.evaluate((element) => element.scrollTop), `${name}: ${how} keeps the page's scroll`).toBe(scroll);
  }
}

test("an empty list offers its first useful action on the right: Notes with nobody to keep notes for", async ({ page }) => {
  // The shared database has people, so the notes come back as if it had none (the server's answer for an
  // empty household is person: null).
  await page.route(/\/api\/intake\?/, async (route) => {
    const response = await route.fetch();
    const body = await response.json();
    await route.fulfill({ response, json: { ...body, person: null, people: [] } });
  });
  await page.setViewportSize({ width: 780, height: 844 });
  await logIn(page);
  await page.goto("/notes");
  await settle(page);
  await expect(page.getByText("Add the people you cook for to keep notes.")).toBeVisible();
  await shot(page, "notes-empty-780");
  const right = page.getByTestId("right-page");
  await expect(right.locator("a, button").filter({ hasText: "Set up your household" }).first(), "the first useful action, on the right page").toBeVisible();
});

test("an empty list offers its first useful action on the right: Prep with every template deleted", async ({ page }) => {
  // Templates can each be deleted; the answer comes back as if all of them were.
  await page.route(/\/api\/prep\?week=/, async (route) => {
    if (route.request().method() !== "GET") return route.fallback();
    const response = await route.fetch();
    const body = await response.json();
    await route.fulfill({ response, json: { ...body, templates: [] } });
  });
  await page.setViewportSize({ width: 780, height: 844 });
  await logIn(page);
  await page.goto("/prep");
  await settle(page);
  await expect(page.locator(".leaf").first().getByRole("button", { name: "New template" })).toBeVisible();
  await shot(page, "prep-empty-780");
  const right = page.getByTestId("right-page");
  await expect(right.locator("a, button").first(), "a first useful action on the right page").toBeVisible();
});

test("an empty list offers its first useful action on the right: a library search that matches nothing", async ({ page }) => {
  await page.setViewportSize({ width: 780, height: 844 });
  await logIn(page);
  await page.goto("/library");
  await settle(page);
  const right = page.getByTestId("right-page");
  await expect(right.getByTestId("record"), "the first card is open").toHaveCount(1);
  await page.getByLabel("Search").fill("qqzx no recipe is called this");
  await expect(page.locator(".leaf-scroll").first().locator('ul[aria-label="Recipes"] > li')).toHaveCount(0);
  const action = right.locator("a, button").first();
  await expect(action, "a first useful action on the right page").toBeVisible();
  await shot(page, "library-no-match-780");
  await action.click();
  await expect(page.getByLabel("Search")).toHaveValue("");
  await expect(right.getByTestId("record")).toHaveCount(1);
});

test("a list page whose first read fails: Load again on the list's page, nothing stale or painted on the other, then it recovers", async ({ page }) => {
  let failing = true;
  await page.route(/\/api\/prep\?week=/, async (route) => {
    if (route.request().method() === "GET" && failing) return route.fulfill({ status: 500, json: { error: "Something went wrong. Please try again." } });
    return route.fallback();
  });
  const scenes: string[] = [];
  page.on("request", (request) => {
    if (/\/scene-\d+\.[\w-]+\.webp$/.test(new URL(request.url()).pathname)) scenes.push(new URL(request.url()).pathname);
  });
  await page.setViewportSize({ width: 780, height: 844 });
  await logIn(page);
  scenes.length = 0;
  await page.goto("/prep");
  await settle(page);
  const left = page.locator(".leaf-scroll").first();
  const right = page.getByTestId("right-page");
  await expect(left.getByRole("button", { name: "Load again" })).toBeVisible();
  await expect(right.getByTestId("record")).toHaveCount(0);
  expect(scenes, "no painting loaded for the blank page").toEqual([]);
  await shot(page, "prep-load-failed-780");
  failing = false;
  await left.getByRole("button", { name: "Load again" }).click();
  await expect(right.getByTestId("record"), "the first template opens once it loads").toHaveCount(1);
});

test("every sheet: focus in, Tab kept inside, Escape and Close return focus with the page's scroll unchanged, both pages blocked", async ({ page }) => {
  test.setTimeout(240_000);
  await logIn(page);
  for (const size of [{ width: 390, height: 844 }, { width: 780, height: 844 }]) {
    await page.setViewportSize(size);
    // The library sheet, from a page scrolled down.
    await page.goto("/prep");
    await settle(page);
    await page.locator(".leaf-scroll").first().evaluate((element) => element.scrollTo({ top: 400 }));
    expect(await page.locator(".leaf-scroll").first().evaluate((element) => element.scrollTop)).toBeGreaterThan(0);
    const book = page.getByRole("button", { name: "Recipe library" });
    await sheetChecks(page, () => book.click(), "Recipe library", book);

    // The table scene chooser, inside the menu.
    const menuButton = page.getByRole("button", { name: "Open menu" });
    await sheetChecks(
      page,
      async () => {
        await menuButton.click();
        await page.getByRole("dialog", { name: "Kitchen notebook" }).getByRole("button", { name: /Table scene/ }).click();
      },
      "Table scene",
      menuButton,
    );

    // A sheet opened from inside a scrolled page.
    await page.goto("/design");
    await settle(page);
    const edit = page.getByRole("button", { name: "Edit in a sheet" });
    await edit.scrollIntoViewIfNeeded();
    expect(await page.locator(".leaf-scroll").first().evaluate((element) => element.scrollTop)).toBeGreaterThan(0);
    await sheetChecks(page, () => edit.click(), "Edit the note", edit);
    // Cancel throws the edit away and also hands focus back.
    await edit.click();
    const sheet = page.getByRole("dialog", { name: "Edit the note" });
    await sheet.getByLabel("Note").fill("Changed in the sheet");
    await sheet.getByRole("button", { name: "Cancel" }).click();
    await expect(edit).toBeFocused();
    await edit.click();
    await expect(page.getByRole("dialog", { name: "Edit the note" }).getByLabel("Note")).toHaveValue("Pack the dressing separately.");
    await page.keyboard.press("Escape");
    if (size.width === 780) {
      // The dimmed cover spans both pages.
      await page.getByRole("button", { name: "Open menu" }).click();
      const cover = await page.locator(".sheet-overlay").boundingBox();
      const notebook = await page.locator(".book").boundingBox();
      expect(Math.abs(cover!.width - notebook!.width)).toBeLessThanOrEqual(1);
      await page.waitForTimeout(400);
      await shot(page, "menu-over-both-pages-780");
      await page.keyboard.press("Escape");
    }
  }
  // Sheets rise with a short animation, and not at all with reduced motion.
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");
  for (const [motion, moving] of [["no-preference", true], ["reduce", false]] as const) {
    await page.emulateMedia({ reducedMotion: motion });
    for (const opener of ["Open menu", "Recipe library"]) {
      await page.getByRole("button", { name: opener }).click();
      const duration = await page.locator('[role="dialog"]').evaluate((element) => {
        const style = getComputedStyle(element);
        return Math.max(parseFloat(style.animationDuration) || 0, parseFloat(style.transitionDuration) || 0);
      });
      if (moving) expect(duration, `${opener} animates`).toBeGreaterThan(0);
      else expect(duration, `${opener} with reduced motion`).toBe(0);
      await page.keyboard.press("Escape");
    }
  }
});

test("sheets keep to the page that opened them at 720 and 1200 px, and fill the page at 719 px", async ({ page }) => {
  await logIn(page);
  for (const size of [{ width: 719, height: 844 }, { width: 720, height: 844 }, { width: 1200, height: 844 }]) {
    await page.setViewportSize(size);
    await page.goto("/today");
    await settle(page);
    for (const opener of ["Open menu", "Recipe library"]) {
      await page.getByRole("button", { name: opener }).click();
      await expect(page.getByRole("dialog")).toBeVisible();
      await sheetOnItsPage(page, opener);
      await page.keyboard.press("Escape");
      await expect(page.getByRole("dialog")).toHaveCount(0);
    }
  }
  await page.setViewportSize({ width: 720, height: 844 });
  await page.getByRole("button", { name: "Open menu" }).click();
  await page.waitForTimeout(400);
  await shot(page, "menu-720");
  await page.keyboard.press("Escape");
});

test("the quick library sheet opens a card, and Open library goes to the full page", async ({ page }) => {
  await logIn(page);
  await page.getByRole("button", { name: "Recipe library" }).click();
  const sheet = page.getByRole("dialog", { name: "Recipe library" });
  const card = sheet.getByRole("link", { name: /Lemon Chickpea Skillet/ });
  await expect(card).toBeVisible();
  await card.click();
  await expect(page).toHaveURL(/\/library\?card=\d+$/);
  const open = page.getByRole("heading", { name: "Lemon Chickpea Skillet", exact: true });
  await expect(open).toHaveCount(1);
  await expect(open).toContainText("Lemon Chickpea Skillet");
  await page.getByRole("button", { name: "Recipe library" }).click();
  await page.getByRole("dialog", { name: "Recipe library" }).getByRole("link", { name: /Open library/ }).click();
  await expect(page).toHaveURL(/\/library$/);
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
});

test("the table scene: Random shows all four in four openings, falls back to session storage, and no request carries it", async ({ browser, baseURL }) => {
  // A browser with nothing stored: Random is the default.
  const fresh = await session(browser, baseURL);
  // Logging in opened the app twice (the login page and the week), so start a round afresh.
  await settle(fresh.page);
  await fresh.page.evaluate(() => localStorage.removeItem("dejeuner.table.v2"));
  const seen: string[] = [];
  const requests: string[] = [];
  fresh.page.on("request", (request) => requests.push(`${request.url()} ${request.postData() ?? ""}`));
  for (let opening = 0; opening < 8; opening++) {
    await fresh.page.goto("/today");
    await settle(fresh.page);
    seen.push((await fresh.page.locator("[data-scene]").first().getAttribute("data-scene"))!);
  }
  expect(new Set(seen.slice(0, 4)).size, seen.join(",")).toBe(4);
  expect(new Set(seen.slice(4, 8)).size, seen.join(",")).toBe(4);
  for (let at = 1; at < seen.length; at++) expect(seen[at], seen.join(",")).not.toBe(seen[at - 1]);
  // The choice is in this browser only: not in a cookie, an address or a request body.
  const cookies = await fresh.context.cookies();
  expect(cookies.map((cookie) => cookie.name)).toEqual(["mp_session"]);
  const stored = await fresh.page.evaluate(() => localStorage.getItem("dejeuner.table.v2"));
  expect(stored).toMatch(/random/);
  for (const entry of requests) {
    expect(entry, "a request carrying the scene").not.toMatch(/dejeuner\.table|remaining|"mode"|[?&](scene|table)=/i);
    expect(entry, "a painting with a query").not.toMatch(/scene-\d+\.[^ ]*\.webp\?/);
  }
  await fresh.context.close();

  // Without local storage the choice lasts the session, and the chooser says so.
  const limited = await browser.newContext({ baseURL });
  await limited.addInitScript(() => {
    Object.defineProperty(window, "localStorage", {
      configurable: true,
      get() {
        throw new DOMException("Blocked", "SecurityError");
      },
    });
  });
  const page = await limited.newPage();
  await logIn(page);
  await page.getByRole("button", { name: "Open menu" }).click();
  await page.getByRole("dialog", { name: "Kitchen notebook" }).getByRole("button", { name: /Table scene/ }).click();
  const chooser = page.getByRole("dialog", { name: "Table scene" });
  await chooser.getByRole("button", { name: /Blue china/ }).click();
  await expect(chooser.getByText("This browser can only keep your choice for this session.")).toBeVisible();
  await shot(page, "scene-session-only-375");
  await chooser.getByRole("button", { name: "Done" }).click();
  for (let opening = 0; opening < 3; opening++) {
    await page.goto("/today");
    await settle(page);
    expect(await page.locator("[data-scene]").first().getAttribute("data-scene")).toBe("12");
  }
  expect(await page.evaluate(() => sessionStorage.getItem("dejeuner.table.v2"))).toContain("12");
  await limited.close();
});

test("no page loads a painting it doesn't show, at one page or two", async ({ browser, baseURL }) => {
  test.setTimeout(240_000);
  const problems: string[] = [];
  for (const size of [{ width: 390, height: 844 }, { width: 780, height: 844 }]) {
    for (const url of ["/today", "/", "/plan", "/pantry", "/shopping", "/library", "/prep", "/foods", "/notes", "/profile", "/onboarding", "/library/import", "/library/save-button", "/design", "/this-page-is-not-here"]) {
      // A new browser each time, so nothing comes from its cache.
      const { context, page } = await session(browser, baseURL, size);
      await page.clock.setFixedTime(new Date(`${WED}T12:00:00`));
      await settle(page);
      const loaded = new Set<string>();
      page.on("response", (response) => {
        if (/\.webp$/.test(new URL(response.url()).pathname)) loaded.add(new URL(response.url()).pathname);
      });
      await page.goto(url);
      await settle(page);
      await page.waitForTimeout(400);
      const shown = new Set(
        await page.evaluate(() =>
          [...document.images].filter((image) => image.isConnected && image.getClientRects().length).map((image) => new URL(image.currentSrc || image.src).pathname),
        ),
      );
      for (const file of loaded) {
        // The brush behind the primary buttons is a CSS background, shown wherever one is.
        if (/\/paint\./.test(file)) continue;
        if (!shown.has(file)) problems.push(`${url} at ${size.width}: loaded ${file.replace(/^.*\//, "")}, shows ${[...shown].map((s) => s.replace(/^.*\//, "")).join(", ") || "no painting"}`);
      }
      await context.close();
    }
  }
  expect(problems).toEqual([]);
});

test("the error page has the table scene facing it: above it on a phone, on the facing page with two", async ({ page }) => {
  await logIn(page);
  for (const size of [{ width: 390, height: 844 }, { width: 780, height: 844 }]) {
    await page.setViewportSize(size);
    // An answer the page can't read sends it to the error page.
    await page.route(/\/api\/foods$/, (route) => (route.request().method() === "GET" ? route.fulfill({ status: 200, json: { broken: true } }) : route.continue()));
    await page.goto("/foods");
    const heading = page.getByRole("heading", { name: "Something went wrong" });
    await expect(heading).toBeVisible();
    await expect(page.getByRole("button", { name: "Try again" })).toBeVisible();
    await page.waitForTimeout(300);
    await shot(page, `error-page-${size.width}`);
    const scene = page.locator("[data-scene]").first();
    await expect(scene, `a table scene at ${size.width}`).toBeVisible();
    if (size.width < 720) expect((await scene.boundingBox())!.y, "the scene above the message").toBeLessThan((await heading.boundingBox())!.y);
    await page.unrouteAll();
  }
});

test("the name, the type and light only", async ({ page }) => {
  await page.goto("/login");
  await expect(page).toHaveTitle(/^(Log in · )?Déjeuner$/);
  await logIn(page);
  for (const url of [...ALL_PAGES, "/notes"]) {
    await page.goto(url);
    await settle(page);
    await expect(page, url).toHaveTitle(/Déjeuner$/);
    expect(await page.locator("body").innerText(), url).not.toMatch(/diary/i);
    // Page not found is an entry page with no masthead; it goes back to the week instead.
    if (url !== "/this-page-is-not-here") await expect(page.locator(".wordmark").first(), url).toHaveText("Déjeuner");
  }
  // No web manifest exists to rename.
  for (const file of ["/manifest.json", "/manifest.webmanifest", "/site.webmanifest"]) {
    expect((await page.request.get(file)).status(), file).toBe(404);
  }
  expect(await page.locator('link[rel="manifest"]').count()).toBe(0);
  // Fraunces for headings and the wordmark, Figtree for the rest, and both really load.
  await page.goto("/");
  await settle(page);
  const fonts = await page.evaluate(async () => {
    await document.fonts.ready;
    const family = (selector: string) => getComputedStyle(document.querySelector(selector)!).fontFamily;
    return {
      heading: family("h1"),
      wordmark: family(".wordmark"),
      body: family("p"),
      button: family("button"),
      loaded: [...document.fonts].filter((face) => face.status === "loaded").map((face) => face.family),
    };
  });
  expect(fonts.heading).toMatch(/fraunces/i);
  expect(fonts.wordmark).toMatch(/fraunces/i);
  expect(fonts.body).toMatch(/figtree/i);
  expect(fonts.button).toMatch(/figtree/i);
  expect(fonts.loaded.some((family) => /fraunces/i.test(family))).toBe(true);
  expect(fonts.loaded.some((family) => /figtree/i.test(family))).toBe(true);
  // Light only: a dark system setting changes nothing.
  const paper = await page.evaluate(() => [getComputedStyle(document.documentElement).backgroundColor, getComputedStyle(document.body).color]);
  await page.emulateMedia({ colorScheme: "dark" });
  await page.reload();
  await settle(page);
  expect(await page.evaluate(() => [getComputedStyle(document.documentElement).backgroundColor, getComputedStyle(document.body).color])).toEqual(paper);
});

test("shopping section headings take their colour from the section's name", async ({ page }) => {
  await onWednesday(page);
  await logIn(page);
  await page.goto("/shopping");
  await settle(page);
  const expected: Record<string, string> = {
    Produce: "rgb(51, 97, 57)",
    "Meat & seafood": "rgb(155, 59, 44)",
    "Dairy & eggs": "rgb(57, 85, 116)",
    Bakery: "rgb(130, 94, 4)",
    "Grains & pasta": "rgb(121, 82, 45)",
    "Cans & jars": "rgb(128, 65, 76)",
    Frozen: "rgb(46, 98, 117)",
    "Spices & seasonings": "rgb(147, 72, 30)",
    "Oils & condiments": "rgb(89, 99, 33)",
    "Snacks & sweets": "rgb(117, 72, 106)",
    Drinks: "rgb(35, 99, 86)",
    Other: "rgb(84, 84, 76)",
  };
  const headings = await page.locator(".leaf-scroll h3").evaluateAll((elements) => elements.map((element) => [element.textContent!.trim(), getComputedStyle(element).color]));
  expect(headings.length).toBeGreaterThan(2);
  for (const [name, colour] of headings) expect(colour, name).toBe(expected[name]);
});

test("the saving strip shows the time so far after 8 seconds, then Try again and Dismiss", async ({ page }) => {
  await logIn(page);
  await page.goto("/design");
  await settle(page);
  await page.getByRole("button", { name: "Show saving" }).click();
  const strip = page.locator(".strip");
  await expect(strip.getByRole("status")).toHaveText("Saving…");
  await expect(strip.getByRole("status")).toHaveAttribute("aria-live", "polite");
  await expect(strip).not.toContainText(/\d+ s\)/);
  await expect(strip).toContainText(/Still working \((8|9|10) s\)/, { timeout: 12_000 });
  // The strip sits above the bottom actions, in the flow of the page rather than over it.
  const [stripBox, pageBox] = await Promise.all([strip.boundingBox(), page.locator(".leaf-scroll").first().boundingBox()]);
  expect(stripBox!.y).toBeGreaterThanOrEqual(pageBox!.y + pageBox!.height - 1);
  await page.getByRole("button", { name: "Show a failure" }).click();
  await expect(strip.getByRole("alert")).toBeVisible();
  await expect(strip.getByRole("button", { name: "Try again" })).toBeVisible();
  await strip.getByRole("button", { name: "Dismiss" }).click();
  await expect(strip).toHaveCount(0);
});

test("without a session, every page 12a added or renamed goes to the login page and shows nothing of the app", async ({ browser, baseURL }) => {
  const context = await browser.newContext({ baseURL });
  const open: string[] = [];
  for (const url of ["/today", "/", "/plan", "/pantry", "/shopping", "/notes", "/diary", "/design", "/library", "/prep", "/foods", "/profile", "/onboarding"]) {
    const response = await context.request.get(url, { maxRedirects: 0 });
    const where = response.headers().location ?? "";
    if (![307, 308].includes(response.status()) || !/\/login$/.test(where)) open.push(`${url} -> ${response.status()} ${where}`);
  }
  // In a browser too: /diary must not lead to the notes when logged out.
  const page = await context.newPage();
  await page.goto("/diary");
  await expect(page).toHaveURL(/\/login$/);
  await expect(page.getByRole("heading", { name: "Notes" })).toHaveCount(0);
  console.log(`VERIFIER pages without a session: ${JSON.stringify(open)}`);
  expect(open).toEqual([]);
  await context.close();
});
