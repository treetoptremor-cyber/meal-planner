import path from "node:path";
import AxeBuilder from "@axe-core/playwright";
import { expect, test, type APIRequestContext, type Page } from "@playwright/test";
import sharp from "sharp";
import { E2E_OWNER } from "./env";
import { goTo, logOut, openMenu } from "./nav";

// Phase 12a: the name, the look, the menu, the two-page layout, the table scene and the shared
// controls. One database is shared with the other specs, so what is added here is taken away again.

const PAGES = [
  ["today", "/today"],
  ["week", "/"],
  ["plan", "/plan"],
  ["pantry", "/pantry"],
  ["shopping", "/shopping"],
  ["library", "/library"],
  ["prep", "/prep"],
  ["foods", "/foods"],
  ["notes", "/notes"],
  ["profile", "/profile"],
  ["controls", "/design"],
] as const;

const SIZES = [
  { name: "375", width: 375, height: 812 },
  { name: "390", width: 390, height: 844 },
  { name: "780", width: 780, height: 844 },
];

async function logIn(page: Page) {
  await page.goto("/login");
  await page.getByLabel("Email").fill(E2E_OWNER);
  await page.getByRole("button", { name: "Sign in for testing" }).click();
  await expect(page.getByRole("heading", { name: "Your week" })).toBeVisible();
}

const created = { people: [] as number[], cards: [] as number[] };

async function seed(request: APIRequestContext) {
  const household = await (await request.get("/api/household")).json();
  if (!household.people.length) {
    let latest = household;
    for (const name of ["Alex", "Sam"]) latest = await (await request.post("/api/people", { data: { name } })).json();
    created.people.push(...latest.people.map((person: { id: number }) => person.id));
  }
  await request.post("/api/onboarding/complete");
  // Five links at a time.
  for (const batch of [[1, 2, 3], [4, 5, 6]]) {
    const links = batch.map((n) => `https://recipes.example.com/lentil-apple-salad-${n}`).join("\n");
    const library = await request.post("/api/library", { data: { links } });
    expect(library.ok(), await library.text()).toBe(true);
  }
}

async function unseed(request: APIRequestContext) {
  const library = await (await request.get("/api/library")).json();
  for (const card of library.cards ?? []) {
    if (String(card.sourceUrl ?? "").includes("lentil-apple-salad-")) await request.delete(`/api/library/${card.id}`);
  }
  for (const id of created.people) await request.delete(`/api/people/${id}`);
}

test.beforeAll(async ({ browser, baseURL }) => {
  const context = await browser.newContext({ baseURL });
  const page = await context.newPage();
  await logIn(page);
  await seed(page.request);
  await context.close();
});

test.afterAll(async ({ browser, baseURL }) => {
  const context = await browser.newContext({ baseURL });
  const page = await context.newPage();
  await logIn(page);
  await unseed(page.request);
  await context.close();
});

/** Invariant 5: no sideways scrolling, and tap targets of at least 44 px. */
async function checkLayout(page: Page, label: string) {
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow, `${label}: horizontal overflow`).toBeLessThanOrEqual(0);
  const small = await page.locator("a, button, input:not([type=hidden]), select, textarea").evaluateAll((elements) =>
    elements
      .filter((element) => element.getClientRects().length > 0 && getComputedStyle(element).visibility !== "hidden")
      .map((element) => ({ box: element.getBoundingClientRect(), text: element.outerHTML.slice(0, 140) }))
      .filter(({ box }) => box.width > 0 && (box.width < 43.9 || box.height < 43.9))
      .map(({ text }) => text),
  );
  expect(small, `${label}: small tap targets`).toEqual([]);
}

async function shot(page: Page, size: string, name: string) {
  const dir = process.env.SCREENSHOTS_DIR;
  if (!dir) return;
  // A sheet settles for a moment as it rises.
  await page.waitForTimeout(400);
  const file = size === "780" ? `Notebook-${name}.png` : size === "390" ? `${name}.png` : `${name}-375.png`;
  await page.screenshot({ path: path.join(dir, file), scale: "css" });
}

async function settle(page: Page) {
  await page.waitForLoadState("networkidle");
  await expect(page.locator("[data-scene], .painting-page, .mast").first()).toBeVisible();
}

for (const size of SIZES) {
  test(`every page at ${size.width}x${size.height}: no sideways scroll, 44 px targets, no serious axe findings`, async ({ page }) => {
    await page.setViewportSize({ width: size.width, height: size.height });
    await logIn(page);
    for (const [name, url] of [...PAGES, ["missing", "/this-page-is-not-here"] as const]) {
      await page.goto(url);
      await settle(page);
      await checkLayout(page, `${url} at ${size.name}`);
      const results = await new AxeBuilder({ page }).analyze();
      const bad = results.violations.filter((violation) => violation.impact === "serious" || violation.impact === "critical");
      expect(
        bad.map((violation) => `${violation.id}: ${violation.nodes.map((node) => node.target.join(" ")).slice(0, 4).join(" | ")}`),
        `${url} at ${size.name}`,
      ).toEqual([]);
      await shot(page, size.name, name);
    }
    // The menu and its table scene chooser are checked open.
    await page.goto("/");
    await settle(page);
    const menu = await openMenu(page);
    await shot(page, size.name, "menu");
    let results = await new AxeBuilder({ page }).analyze();
    expect(results.violations.filter((v) => v.impact === "serious" || v.impact === "critical").map((v) => v.id), "menu").toEqual([]);
    await menu.getByRole("button", { name: /Table scene/ }).click();
    await expect(page.getByRole("dialog", { name: "Table scene" })).toBeVisible();
    await shot(page, size.name, "Table-scenes");
    results = await new AxeBuilder({ page }).analyze();
    expect(results.violations.filter((v) => v.impact === "serious" || v.impact === "critical").map((v) => v.id), "table scene").toEqual([]);
    await checkLayout(page, `scene chooser at ${size.name}`);
  });
}

test("the login page, with and without a problem, and the error pages meet the same checks", async ({ page, context }) => {
  for (const size of SIZES) {
    await page.setViewportSize({ width: size.width, height: size.height });
    await context.clearCookies();
    await page.goto("/login");
    await settle(page);
    await checkLayout(page, `login at ${size.name}`);
    await shot(page, size.name, "login");
    await page.getByLabel("Email").fill("stranger@example.test");
    await page.getByRole("button", { name: "Sign in for testing" }).click();
    await expect(page.getByRole("alert").filter({ hasText: "New accounts are closed" })).toBeVisible();
    const results = await new AxeBuilder({ page }).analyze();
    expect(results.violations.filter((v) => v.impact === "serious" || v.impact === "critical").map((v) => v.id), `login at ${size.name}`).toEqual([]);
  }
});

test("the name is Déjeuner everywhere it shows, and nothing says Diary", async ({ page, context }) => {
  await page.goto("/login");
  await expect(page).toHaveTitle(/Déjeuner/);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Déjeuner");
  await logIn(page);
  for (const [name, url] of PAGES) {
    await page.goto(url);
    await settle(page);
    await expect(page, name).toHaveTitle(/Déjeuner$/);
    await expect(page.getByRole("link", { name: "Déjeuner", exact: true }), name).toBeVisible();
    expect(await page.locator("body").innerText(), name).not.toMatch(/diary/i);
    const menu = await openMenu(page);
    expect(await menu.innerText(), `${name} menu`).not.toMatch(/diary/i);
    await page.keyboard.press("Escape");
  }
  // The old address goes to Notes, and a visitor who isn't logged in still goes to login.
  const old = await page.request.get("/diary", { maxRedirects: 0 });
  expect(old.status()).toBe(308);
  expect(old.headers().location).toContain("/notes");
  await page.goto("/diary");
  await expect(page).toHaveURL(/\/notes$/);
  await expect(page.getByRole("heading", { name: "Notes", exact: true })).toBeVisible();
  await context.clearCookies();
  const anonymous = await page.request.get("/diary", { maxRedirects: 0 });
  expect(anonymous.headers().location).toContain("/login");
});

test("one page under 720 px, two from 720, and a 780 px notebook centred above that", async ({ page }) => {
  await logIn(page);
  const geometry = () =>
    page.evaluate(() => {
      const box = (element: Element) => element.getBoundingClientRect();
      const leaves = [...document.querySelectorAll(".leaf")].map((leaf) => box(leaf));
      const book = box(document.querySelector(".book")!);
      return { leaves: leaves.map((leaf) => ({ x: leaf.x, width: leaf.width })), book: { x: book.x, width: book.width }, width: window.innerWidth };
    });
  await page.setViewportSize({ width: 719, height: 800 });
  await page.goto("/");
  await settle(page);
  let seen = await geometry();
  expect(seen.leaves).toHaveLength(1);
  // A single page, kept to a comfortable width on a big phone or small tablet.
  expect(seen.leaves[0].width).toBeGreaterThanOrEqual(440);
  expect(seen.leaves[0].width).toBeLessThanOrEqual(719);

  await page.setViewportSize({ width: 720, height: 800 });
  await page.goto("/");
  await settle(page);
  seen = await geometry();
  expect(seen.leaves).toHaveLength(2);
  expect(Math.abs(seen.leaves[0].width - seen.leaves[1].width)).toBeLessThanOrEqual(2);
  expect(seen.leaves[1].x).toBeGreaterThanOrEqual(seen.leaves[0].x + seen.leaves[0].width - 1);
  expect(seen.book.width).toBeLessThanOrEqual(720);

  await page.setViewportSize({ width: 1200, height: 800 });
  await page.goto("/");
  await settle(page);
  seen = await geometry();
  expect(seen.leaves).toHaveLength(2);
  expect(seen.book.width).toBe(780);
  expect(Math.abs(seen.book.x - (1200 - 780) / 2)).toBeLessThanOrEqual(1);
  expect(Math.abs(seen.leaves[0].width - seen.leaves[1].width)).toBeLessThanOrEqual(2);
  await shot(page, "780", "desktop");
});

test("table paintings stay centred in their own page on phones and tablets", async ({ page }) => {
  for (const route of ["/login", "/today"]) {
    if (route === "/today") await logIn(page);
    await page.goto(route);
    for (const width of [320, 375, 390, 402, 430, 507, 719, 720, 768, 820, 1024, 1366]) {
      await page.setViewportSize({ width, height: 844 });
      const spread = width >= 720;
      const leaf = page.locator(".leaf").first();
      const facing = spread && route === "/login";
      await expect(page.locator(".leaf")).toHaveCount(spread ? 2 : 1);
      const painting = leaf.getByTestId(facing ? "scene-page" : "scene-strip").locator("img");
      await expect(painting).toBeVisible();
      const bounds = await painting.evaluate((img) => {
        const page = img.closest(".leaf")!.getBoundingClientRect();
        const art = img.getBoundingClientRect();
        return { left: art.left - page.left, right: page.right - art.right };
      });
      const label = `${route} at ${width}px`;
      expect(Math.abs(bounds.left - bounds.right), label).toBeLessThan(1);
      // A facing painting bleeds beyond both edges. A strip should fit exactly.
      if (!facing) expect(Math.abs(bounds.left), label).toBeLessThan(1);
    }
  }
});

test("the table painting keeps its paper colour in an isolated scroll layer", async ({ page }) => {
  await page.setViewportSize({ width: 402, height: 740 });
  await page.addInitScript(() => localStorage.setItem("dejeuner.table.v2", JSON.stringify({ mode: 14 })));
  await page.goto("/login");
  // Simulate a phone compositing its scroller separately from the notebook background.
  await page.addStyleTag({ content: ".leaf-scroll { isolation: isolate } .book::after { display: none }" });
  const art = page.getByTestId("scene-strip").locator("img");
  await art.evaluate((image: HTMLImageElement) => image.decode());
  const pixels = await sharp(await art.screenshot({ scale: "css" })).removeAlpha().raw().toBuffer();
  let white = 0;
  let paper = 0;
  let pigment = 0;
  for (let i = 0; i < pixels.length; i += 3) {
    const [r, g, b] = [pixels[i], pixels[i + 1], pixels[i + 2]];
    if (Math.min(r, g, b) > 245) white++;
    if (Math.abs(r - 230) + Math.abs(g - 225) + Math.abs(b - 214) < 8) paper++;
    if (Math.max(r, g, b) < 150) pigment++;
  }
  expect(white).toBe(0);
  expect(paper).toBeGreaterThan(1000);
  expect(pigment).toBeGreaterThan(1000);
});

test("each partner pair sits side by side, and each page scrolls on its own", async ({ page }) => {
  await page.setViewportSize({ width: 780, height: 640 });
  await logIn(page);
  const pairs: [string, string, string, string][] = [
    ["/today", "/", "Thursday|Friday|Saturday|Sunday|Monday|Tuesday|Wednesday", "Your week"],
    ["/plan", "/plan", "Plan my week", "Review meals"],
    ["/pantry", "/shopping", "Pantry", "Shopping List"],
  ];
  for (const [url, , left, right] of pairs) {
    await page.goto(url);
    await settle(page);
    const leaves = page.locator(".leaf");
    await expect(leaves).toHaveCount(2);
    await expect(leaves.nth(0).getByRole("heading").filter({ hasText: new RegExp(left) }).first()).toBeVisible();
    await expect(leaves.nth(1).getByRole("heading").filter({ hasText: new RegExp(right) }).first()).toBeVisible();
    const [a, b] = await Promise.all([leaves.nth(0).boundingBox(), leaves.nth(1).boundingBox()]);
    expect(b!.x).toBeGreaterThan(a!.x + a!.width - 2);
    expect(Math.abs(a!.y - b!.y)).toBeLessThanOrEqual(1);
    // The window itself never scrolls, and the masthead stays.
    expect(await page.evaluate(() => document.documentElement.scrollHeight - window.innerHeight)).toBeLessThanOrEqual(0);
    await expect(page.locator(".mast")).toBeInViewport();
  }
  // A page scrolls inside itself while the other stays where it was.
  await page.setViewportSize({ width: 780, height: 360 });
  await page.goto("/library");
  await settle(page);
  const scrolls = page.locator(".leaf-scroll");
  const before = await scrolls.nth(1).evaluate((element) => element.scrollTop);
  await scrolls.nth(0).evaluate((element) => element.scrollTo({ top: 60 }));
  expect(await scrolls.nth(0).evaluate((element) => element.scrollTop)).toBeGreaterThan(0);
  expect(await scrolls.nth(1).evaluate((element) => element.scrollTop)).toBe(before);
  await expect(page.locator(".mast")).toBeInViewport();
});

test("a list page keeps its scroll when a record opens on the right page", async ({ page }) => {
  await page.setViewportSize({ width: 780, height: 420 });
  await logIn(page);
  await page.goto("/library");
  await settle(page);
  const recipes = page.getByRole("list", { name: "Recipes" }).getByRole("listitem");
  await expect(recipes.first()).toBeVisible();
  expect(await recipes.count()).toBeGreaterThan(4);
  const right = page.getByTestId("right-page");
  // The first record is open by default.
  await expect(right.getByTestId("record")).toHaveCount(1);
  const scroller = page.locator(".leaf-scroll").first();
  // Scroll the fifth recipe into view first, so opening it needs no more scrolling.
  await recipes.nth(4).scrollIntoViewIfNeeded();
  const was = await scroller.evaluate((element) => element.scrollTop);
  expect(was).toBeGreaterThan(100);
  await recipes.nth(4).getByRole("button").first().click();
  await expect(right.getByTestId("record")).toHaveCount(1);
  expect(Math.abs((await scroller.evaluate((element) => element.scrollTop)) - was)).toBeLessThanOrEqual(2);
  // One record is open at a time.
  await expect(recipes.nth(4).getByRole("button").first()).toHaveAttribute("aria-expanded", "true");
  await expect(recipes.first().getByRole("button").first()).toHaveAttribute("aria-expanded", "false");
  for (const [name, url] of [["prep", "/prep"], ["foods", "/foods"], ["profile", "/profile"], ["notes", "/notes"]] as const) {
    await page.goto(url);
    await settle(page);
    await expect(right.getByTestId("record").or(right.getByRole("heading")).first(), name).toBeVisible();
  }
});

test("the menu reaches every destination, and Log out works", async ({ page }) => {
  await logIn(page);
  const destinations: [string, RegExp][] = [
    ["Today", /\/today$/],
    ["This Week", /localhost:\d+\/$/],
    ["Plan my week", /\/plan$/],
    ["Pantry", /\/pantry$/],
    ["Shopping List", /\/shopping$/],
    ["Recipe library", /\/library$/],
    ["Prep", /\/prep$/],
    ["Foods", /\/foods$/],
    ["Notes", /\/notes$/],
    ["Profile", /\/profile$/],
  ];
  for (const [label, url] of destinations) {
    await goTo(page, label);
    await expect(page).toHaveURL(url);
  }
  const menu = await openMenu(page);
  await expect(menu.getByRole("button", { name: /Table scene/ })).toBeVisible();
  await expect(menu.getByRole("button", { name: "Log out" })).toBeVisible();
  expect(await menu.getByRole("link").count() + (await menu.getByRole("button", { name: /Table scene|Log out/ }).count())).toBe(12);
  await page.keyboard.press("Escape");
  await logOut(page);
  await expect(page).toHaveURL(/\/login$/);
  await page.goto("/");
  await expect(page).toHaveURL(/\/login$/);
});

test("the library sheet opens a card, and Open library goes to the full page", async ({ page }) => {
  await logIn(page);
  await page.getByRole("button", { name: "Recipe library" }).click();
  const sheet = page.getByRole("dialog", { name: "Recipe library" });
  await expect(sheet).toBeVisible();
  await expect(sheet.getByRole("link", { name: /Open library/ })).toBeVisible();
  const cardLink = sheet.locator('a[href^="/library?card="]').first();
  await expect(sheet.getByText("Loading recipes…")).toHaveCount(0);
  if (await cardLink.count()) {
    await cardLink.click();
    await expect(page).toHaveURL(/\/library\?card=\d+/);
    await expect(page.locator(".record-view .page-head").getByRole("heading").first()).toBeVisible();
  } else {
    // Cards still blank are not listed in the sheet, so open the full page the other way.
    await expect(sheet).toContainText(/Check these|Nothing in the library/);
  }
  await page.goto("/");
  await page.getByRole("button", { name: "Recipe library" }).click();
  await page.getByRole("dialog", { name: "Recipe library" }).getByRole("link", { name: /Open library/ }).click();
  await expect(page).toHaveURL(/\/library$/);
  await expect(page.getByRole("dialog")).toHaveCount(0);
});

test("a sheet takes focus, keeps Tab inside, closes on Escape and Close, and returns focus", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await logIn(page);
  await page.goto("/foods");
  await settle(page);
  const scroller = page.locator(".leaf-scroll").first();
  const opener = page.getByRole("button", { name: "Open menu" });
  const scrollBefore = await scroller.evaluate((element) => element.scrollTop);
  await opener.focus();
  await page.keyboard.press("Enter");
  const menu = page.getByRole("dialog", { name: "Kitchen notebook" });
  await expect(menu).toBeVisible();
  // Focus is inside it, and tabbing forever never leaves.
  expect(await page.evaluate(() => !!document.activeElement?.closest('[role="dialog"]'))).toBe(true);
  for (let step = 0; step < 20; step++) {
    await page.keyboard.press("Tab");
    expect(await page.evaluate(() => !!document.activeElement?.closest('[role="dialog"]')), `Tab ${step}`).toBe(true);
  }
  for (let step = 0; step < 3; step++) {
    await page.keyboard.press("Shift+Tab");
    expect(await page.evaluate(() => !!document.activeElement?.closest('[role="dialog"]'))).toBe(true);
  }
  // The page behind is blocked.
  expect(await page.evaluate(() => [...document.querySelectorAll(".leaf")].every((leaf) => leaf.hasAttribute("inert")))).toBe(true);
  // Taller than the sheet's room: it is at most 93% of the screen and scrolls inside.
  const height = (await menu.boundingBox())!.height;
  expect(height).toBeLessThanOrEqual(844 * 0.93 + 1);
  await page.keyboard.press("Escape");
  await expect(menu).toHaveCount(0);
  await expect(opener).toBeFocused();
  // Close button.
  await opener.click();
  await page.getByRole("dialog", { name: "Kitchen notebook" }).getByRole("button", { name: "Close" }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(opener).toBeFocused();
  expect(await scroller.evaluate((element) => element.scrollTop)).toBe(scrollBefore);

  // A short screen: the sheet scrolls inside itself.
  await page.setViewportSize({ width: 390, height: 360 });
  await opener.click();
  const short = page.getByRole("dialog", { name: "Kitchen notebook" });
  expect((await short.boundingBox())!.height).toBeLessThanOrEqual(360 * 0.93 + 1);
  expect(await short.evaluate((element) => element.scrollHeight > element.clientHeight)).toBe(true);
  await page.keyboard.press("Escape");

  // Reduced motion: nothing animates.
  await page.emulateMedia({ reducedMotion: "reduce" });
  await opener.click();
  const still = page.getByRole("dialog", { name: "Kitchen notebook" });
  const motion = await still.evaluate((element) => {
    const style = getComputedStyle(element);
    const overlay = getComputedStyle(element.parentElement!);
    return [style.animationDuration, style.transitionDuration, overlay.animationDuration, overlay.transitionDuration];
  });
  for (const duration of motion) expect(parseFloat(duration)).toBeLessThanOrEqual(0.001);
});

test("a sheet's Cancel throws an edit away", async ({ page }) => {
  await logIn(page);
  await page.goto("/design");
  await settle(page);
  await page.getByRole("button", { name: "Edit in a sheet" }).click();
  const sheet = page.getByRole("dialog", { name: "Edit the note" });
  await sheet.getByLabel("Note").fill("Something else");
  await sheet.getByRole("button", { name: "Cancel" }).click();
  await expect(sheet).toHaveCount(0);
  await page.getByRole("button", { name: "Edit in a sheet" }).click();
  await expect(page.getByRole("dialog", { name: "Edit the note" }).getByLabel("Note")).toHaveValue("Pack the dressing separately.");
});

test("fields name their errors under them, announce them and focus the first", async ({ page }) => {
  await logIn(page);
  await page.goto("/design");
  await settle(page);
  await page.getByLabel("Name").fill("");
  await page.getByRole("button", { name: "Save changes" }).click();
  const name = page.getByLabel("Name");
  await expect(name).toBeFocused();
  await expect(name).toHaveAttribute("aria-invalid", "true");
  await expect(page.getByRole("alert").filter({ hasText: "Enter a name." })).toBeVisible();
  expect(await page.getByLabel("Guests").evaluate((element) => getComputedStyle(element).fontSize)).toBe("16px");
});

test("the table scenes can each be chosen, are kept after a reload, and Random never repeats", async ({ page }) => {
  await logIn(page);
  await page.goto("/today");
  await settle(page);
  const requests: string[] = [];
  page.on("request", (request) => requests.push(`${request.method()} ${request.url()} ${JSON.stringify(request.headers())} ${request.postData() ?? ""}`));
  const shown = async () => {
    await page.goto("/today");
    await settle(page);
    return page.locator("[data-scene]").first().getAttribute("data-scene");
  };
  const choose = async (label: RegExp | string) => {
    const menu = await openMenu(page);
    await menu.getByRole("button", { name: /Table scene/ }).click();
    const chooser = page.getByRole("dialog", { name: "Table scene" });
    if (label === "Random") await chooser.getByRole("checkbox", { name: /Random/ }).click();
    else await chooser.getByRole("button", { name: label }).click();
    await chooser.getByRole("button", { name: "Done" }).click();
  };
  for (const name of ["Candlelight", "Blue china", "Garden flowers", "Striped linen"]) {
    await choose(new RegExp(name));
    const first = await page.locator("[data-scene]").first().getAttribute("data-scene");
    expect(await shown(), name).toBe(first);
    expect(await shown(), `${name} after another opening`).toBe(first);
    expect(await page.evaluate(() => Object.keys(localStorage).some((key) => key.startsWith("dejeuner.table")))).toBe(true);
    const menu = await openMenu(page);
    await menu.getByRole("button", { name: /Table scene/ }).click();
    await expect(page.getByRole("dialog", { name: "Table scene" }).getByRole("button", { name: new RegExp(name) })).toHaveAttribute("aria-pressed", "true");
    await page.keyboard.press("Escape");
  }
  const chosenScenes = new Set<string | null>();
  for (const name of ["Candlelight", "Blue china", "Garden flowers", "Striped linen"]) {
    await choose(new RegExp(name));
    chosenScenes.add(await page.locator("[data-scene]").first().getAttribute("data-scene"));
  }
  expect(chosenScenes.size).toBe(4);

  await choose("Random");
  const sequence = [await page.locator("[data-scene]").first().getAttribute("data-scene")];
  for (let opening = 0; opening < 11; opening++) sequence.push(await shown());
  for (let at = 1; at < sequence.length; at++) expect(sequence[at], `opening ${at}: ${sequence.join(",")}`).not.toBe(sequence[at - 1]);
  for (let round = 0; round < 3; round++) expect(new Set(sequence.slice(round * 4, round * 4 + 4)).size, sequence.join(",")).toBe(4);
  // The choice stays in this browser: nothing sent anywhere carries it.
  const sent = requests.filter((entry) => /dejeuner\.table|table-scene|tablescene/i.test(entry.replace(/\/_next\/static\/media\/[^\s"]+/g, "")));
  expect(sent).toEqual([]);
  expect(requests.some((entry) => entry.startsWith("POST") && /scene/i.test(entry))).toBe(false);
});

test("only the painting a page shows is loaded, and the art is small", async ({ page }) => {
  await logIn(page);
  const loaded: { url: string; size: number }[] = [];
  page.on("response", async (response) => {
    if (/\/_next\/static\/media\/.+\.webp/.test(response.url())) loaded.push({ url: response.url(), size: (await response.body()).length });
  });
  for (const url of ["/today", "/", "/library", "/login"]) {
    loaded.length = 0;
    if (url === "/login") await page.context().clearCookies();
    await page.goto(url);
    await settle(page);
    await page.waitForTimeout(300);
    const shownSrc = await page.evaluate(() => [...document.images].filter((image) => image.currentSrc).map((image) => image.currentSrc));
    const shownPaths = shownSrc.map((src) => new URL(src).pathname);
    for (const { url: loadedUrl } of loaded) {
      const pathname = new URL(loadedUrl).pathname;
      // The brush behind the buttons is CSS; every picture is on the page.
      if (/\/paint\./.test(pathname)) continue;
      expect(shownPaths, `${url} loaded ${pathname}`).toContain(pathname);
    }
    expect(loaded.reduce((total, entry) => total + entry.size, 0), url).toBeLessThan(3 * 1024 * 1024);
    for (const image of await page.locator("img").all()) {
      await expect(image).toHaveAttribute("alt", "");
      await expect(image).toHaveAttribute("width", /\d+/);
      await expect(image).toHaveAttribute("height", /\d+/);
    }
  }
});

test("a list with nothing in it offers its first action on the right page", async ({ page }) => {
  await page.setViewportSize({ width: 780, height: 844 });
  await logIn(page);
  const right = page.getByTestId("right-page");

  // Notes, answered as for a household with nobody in it.
  await page.route(/\/api\/intake\?/, async (route) => {
    const response = await route.fetch();
    await route.fulfill({ response, json: { ...(await response.json()), person: null, people: [] } });
  });
  await page.goto("/notes");
  await expect(page.getByText("Add the people you cook for to keep notes.")).toBeVisible();
  await expect(right.getByRole("link", { name: "Set up your household" })).toBeVisible();
  await expect(page.locator(".leaf-scroll").first().getByRole("link", { name: "Set up your household" })).toHaveCount(0);
  // On a phone it stays where it was.
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/notes");
  await expect(page.getByRole("link", { name: "Set up your household" })).toHaveCount(1);
  await page.unroute(/\/api\/intake\?/);

  // Prep with every template deleted.
  await page.setViewportSize({ width: 780, height: 844 });
  await page.route(/\/api\/prep\?week=/, async (route) => {
    if (route.request().method() !== "GET") return route.fallback();
    const response = await route.fetch();
    await route.fulfill({ response, json: { ...(await response.json()), templates: [] } });
  });
  await page.goto("/prep");
  // With nothing to open, the right leaf now opens the new-template form directly.
  await expect(right.getByRole("heading", { name: "New template" })).toBeVisible();
  await expect(right.getByRole("textbox").first()).toBeEditable();
  await page.unroute(/\/api\/prep\?week=/);

  // A library search that matches nothing.
  await page.goto("/library");
  await page.getByLabel("Search").fill("zzzz no such recipe");
  await expect(right.getByRole("button", { name: "Show every recipe" })).toBeVisible();
  await right.getByRole("button", { name: "Show every recipe" }).click();
  await expect(page.getByLabel("Search")).toHaveValue("");
  await expect(right.getByTestId("record")).toHaveCount(1);
});
