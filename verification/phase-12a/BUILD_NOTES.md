# Phase 12a: Look, menu and layout (build notes)

Built in the worktree `phase-12-dejeuner`. Screenshots at 390x844 (`<name>.png`, named after the matching proof), at 780x844 (`Notebook-<name>.png`) and at 375x812 (`<name>-375.png`) are in this folder. They are written by `tests/e2e/phase12a.spec.ts` when `SCREENSHOTS_DIR` is set.

## What was built

- **The name.** Déjeuner in the masthead wordmark (it links to the week), every `<title>` (`Page · Déjeuner`, `Déjeuner` on the home page), the login page, `README.md`'s first line. There is no web manifest in the app, so none was changed. The food log is **Notes** in every text, at `/notes`; `/diary` redirects to `/notes` (308) for a logged-in visitor and to login for anyone else (done in `src/proxy.ts`, so a visitor with no session learns nothing).
- **The look.** `src/app/globals.css`: CSS variables and the Tailwind theme (the old stone, emerald, red, amber, sky and violet ramps are remapped to the handoff's oatmeal, viridian, madder, ochre and iris, so every existing class picks up the look), Fraunces and Figtree as local fonts (`src/app/fonts/`, with their OFL texts), the paper texture and fleck, the brush swatch behind primary buttons, hairline rules, light only, and the 12 shopping-section colours keyed by section name (`src/lib/pantry/section-colors.ts`, also `--section-*` variables; applied to the Shopping List headings).
- **Shared controls** (`src/components/ui.tsx`, `Status.tsx`, `Problem.tsx`, `Controls.tsx`): labels above fields, 44 px targets, 16 px field text, 13 px help, iris focus outline; chips with `aria-pressed` (`Toggle`); field errors under the field, announced (`role="alert"`) with `aria-invalid`, and `focusFirstInvalid`; notices in ochre and madder; the saving strip above the bottom actions (polite announcement, "Still working (N s)" after 8 seconds, repeat taps ignored while it works, Try again and Dismiss, Load again for a first read that failed); the sheet (portals into the notebook, dims and blocks both pages by `inert`, at most 93% tall and scrolls inside, takes focus, traps Tab, Escape and Close return focus to the opener, never touches page scroll, no animation under reduced motion). `/design` shows all of them on one page for checking (not in the menu).
- **The menu.** The wordmark's left button opens the Kitchen notebook sheet with Today, This Week, Plan my week, Pantry, Shopping List, Recipe library, Prep, Foods, Notes, Profile, Table scene and Log out (12 destinations). The book icon opens a quick library sheet (up to three cards, Check these, Open library).
- **Two pages.** `src/components/shell/Notebook.tsx` in the `(app)` layout: under 720 px one page; from 720 px two equal pages with a hairline seam; from 780 px a 780 px book centred. Each page scrolls on its own; the masthead stays. Partner pairs: Today | This Week (`/today`, `/`), Plan my week | Review meals (`/plan`), Pantry | Shopping List (`/pantry`, `/shopping`). Recipe library, Prep, Foods, Notes and Profile are a list on the left, which keeps its scroll position, and the open record on the right (first record by default; the library shows "Start your library" with an Add recipes by link button when it is empty). On a phone those lists work as before, with the record opening under its row.
- **Table scene.** Candlelight, Blue china, Garden flowers, Striped linen, and Random (goes through all four before repeating, never the same twice running; rotates once per page load). Chosen in the menu. Kept in `localStorage` (falls back to `sessionStorage`, and says so); never sent anywhere. It faces the login, save-result, error and not-found pages, and sits above the form on a phone.
- **Art pipeline.** `scripts/make-art.mjs` writes `src/art/*.webp` (10 dishes at 300 px, 4 scenes, the brush swatch as a transparent WebP) from the handoff. Images are imported statically so they are emitted under `/_next/static/media` and the login page can load them without a session (`src/proxy.ts` only leaves `/_next/static` open). All paintings have `alt=""` and `width`/`height`, below-the-fold ones are lazy. Total art is about 1.1 MB.

## Deviations from the plan, and why

- **Scene art is 1024 px, not 1560 px.** The handoff's sources are 1024 px square; scaling up would add bytes and no detail.
- **`/` stays the full week screen** (heading "Your week"), as the right page of Today | This Week, because dozens of existing tests and the journey start there. `/today` is a read-only Today for now (today's meals with their paintings, and Plan my week and Shopping List actions). Restyling the screens is 12b.
- **Plan my week | Review meals** (two pages) is now two different pages sharing one plan store: the left is the batch-preps step (what is new in the pantry, "This week's preps", Make the plan; for a planned week, its preps and a pointer to Re-plan unlocked), the right is the meals to review (week navigation, Re-plan unlocked, Meals and Shopping list, meal cards). No control or heading is on both. On a phone `/plan` is still the whole planning screen. It is not the 12b design.
- **Fallback paintings** (no design-agent input yet): breakfast = dish 4, lunch = dish 3, dinner = dish 10, extras = dish 5 (`src/lib/art.ts`).
- **The one-page layout** is a centred column of at most 440 px between 440 and 719 px wide.
- The sheet dims both pages (the plan says both); the proof dims only the left.
- The right-hand masthead icon some proofs show is left out. Method line, accounts screens, per-screen restyling, title blocks and login focus states belong to 12b.
- `Diary.tsx` keeps its file and component name; no text says Diary. The totals list is now valid `dl` markup (axe found nested `div`s).
- A new document-level Escape/Tab fallback in `Sheet` handles focus falling to the page when a sheet swaps its contents (the menu's Table scene view).

## Tests

- New: `tests/e2e/phase12a.spec.ts` (15 tests: every page at 375x812, 390x844 and 780x844 for sideways scroll, 44 px targets and axe serious/critical findings including contrast, with the menu and scene chooser open; login and wrong password; the name and no "Diary"; 719/720/1200 breakpoints; partner pairs and independent scrolling; list scroll kept when a record opens; the menu reaches all destinations and Log out; library sheet; sheet focus, Tab trap, Escape, Close, 93% height, scrolling inside, reduced motion; Cancel discards; field errors; scene choice, persistence, Random, no request carries the choice; only shown paintings load and every image has alt, width and height), `tests/unit/look.test.ts` (section colours and text contrast numerically, painting fallbacks, Random rotation over 200 seeds), `tests/e2e/nav.ts` (menu helpers). `@axe-core/playwright` added as a dev dependency.
- My own tests now go through the menu (`goTo`, `logOut`), use the wordmark link "Déjeuner", and `tests/journey/final.journey.ts` likewise.

### Out-of-date tests under `tests/verifier/` (the verifier has since updated them)

These look for the old top navigation links or the old name. They test behaviour that still works, only reached differently now (menu, wordmark link "Déjeuner"):

- `phase7-diary.spec.ts` ("diary at phone size...": link "Notes"), `phase9-prep.spec.ts` ("every prep screen...": links "Pantry", "Meal Planner"). These fail on the link and then time out in their cleanup.
- `final-acceptance.journey.ts`, `final-v1-acceptance.journey.ts`, `phase8-final.journey.ts` (nav links, "Log out", "Meal Planner"; not run by `npm run e2e:journey`, which runs `tests/journey/` only).

## Mocked or deferred

Nothing external is called by 12a. No new AI or API calls. The app icon, photo logging in Notes and the real-device check are in `USER_TODO.md` (three phase 12 items).

## Fix round (verifier report on c39d337)

1. **Paintings loaded but not shown (780).** The notebook drew its default right-hand painting before a page had said it fills that page. `fillsRightPage()` (in `shell/nav.ts`) now says so by address: the ten menu destinations show no default painting, so none is requested. Pages without a partner or record (onboarding, import, save button, controls) still show it. Where a menu page has nothing to put on the right (a failed load, no household), the page is blank paper.
2. **Pantry and Shopping List disagree.** `shell/sync.ts`: every successful non-GET request announces its address (`useServerState`), the Pantry re-reads itself after anything under `/api/plan` (a ticked item), and the plan store re-reads the week after anything under `/api/pantry`. Both pages show the server's state without reopening.
3. **`/plan` at 780** is two different pages (see Deviations). `Week` has a `review` mode (no planning button, no week preps) and `AnythingNew` can drop its Cancel.
4. **Notes.** With two pages the days are the list on the left (people, "Last 7 days") and the open day is the record on the right (day navigation, Totals, Eaten, Quick log, scanner). The listed days stay put while one of them is opened (`useListedDays`), so the list does not move; going past either end of it, or to another person, lists the days ending on the new one. On a phone the order is as before.
5. **Table scene sheet focus.** `Sheet` takes a `focusKey`; the menu passes its view, so focus returns to the sheet when its contents are swapped.
6. **Error page.** `(app)/error.tsx` shows the table scene above the message on a phone, and on the facing page with two.
7. **Sheets cross the seam.** With two pages a sheet is at most half the book wide (`min(440px, 50%)`), so it stays on the page that opened it. The cover still dims and blocks both pages.

`tests/verifier/phase8-final.journey.ts` still fails as it did before 12a (14 meals expected, 21 planned since breakfasts came in); left as is.

## Fix round 2 (verifier report on c040e3c)

1. **Notes with no household.** With two pages the left keeps the line "Add the people you cook for to keep notes." and the **Set up your household** action moves to the right page under a heading (`RecordView`). On a phone it is unchanged.
2. **Prep with no templates.** `RecordList` in Prep has an `empty`: "No templates yet" and a **New template** button that opens the form on the left.
3. **The same check on every other page:**
   - Library with cards but a search that matches none: right page says "No recipes match" with **Show every recipe** (it was blank). Library with no cards, Foods with no foods, and Profile with no people already had one.
   - Your week, Today and Plan my week before the household is set up (`HomeSetUp`): the right page shows the table scene (`FacingScene`, shared with the error page) instead of blank paper.
   - Not covered, on purpose: a page whose first load failed shows its own "Load again" on the left, with blank paper on the right until it loads.
4. New own test: "a list with nothing in it offers its first action on the right page" in `tests/e2e/phase12a.spec.ts`.
