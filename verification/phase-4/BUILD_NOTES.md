# Phase 4 build notes: Recipe library

## Built
- Table `library_cards` (migration `0004`). Beyond the plan's fields: `cuisine`, `source_lines` (the page's own ingredient lines), `partial` (the list may be incomplete) and `read_problem` (why a card is blank).
- `src/lib/library/`: `links.ts` (find and standardize links), `read.ts` (fetch, then build cards), `extract.ts` (AI purpose `library-extract`, one call, cached per link), `store.ts`, `validation.ts`, `filter.ts`.
- `/library` ("Library" in the nav): paste up to 5 links; list with search and meal, cuisine, time and source filters; per-serving amounts and macros; edit, delete, "Read the link again" (blank cards) and "Look up nutrition".
- API: `GET`/`POST /api/library`, `PUT`/`DELETE /api/library/[id]`, `POST /api/library/[id]/read`, `POST /api/library/[id]/nutrition`.
- Mock AI reader (`mock-library.ts`) and two more fixture pages for the browser tests.
- Changes to earlier code: the fetcher drops "ingredients" and keywords that are really steps, and remembers an oversized page so a repeat makes no request; `useServerState` passes the new value to `then`; `smoke:live` checks the new schema.

## Done when
| Item | Test in `tests/unit/library.test.ts` |
|---|---|
| Blog with JSON-LD | "becomes a correct card with per-serving amounts and macros" |
| Blog without JSON-LD | "becomes a card through AI extraction" |
| YouTube, both modes | "with the Data API", "from the title alone with oEmbed" |
| `file://`, `localhost`, `169.254.169.254`, 10 MB | "saves nothing for %s" |
| No stored instruction text | "instructions are never stored" (4 tests, including a hostile AI answer) |
| 5 links: 1 AI call; 3 videos: 1 `videos.list`; repeat: 0 | "call budgets", "uses one videos.list request" |

`tests/e2e/recipes.spec.ts` covers the screen. Its name and fixtures are chosen so the food matches it leaves behind don't disturb the Foods tests, which count rows.

## Choices
- **Refused or blank.** Blocked addresses, over-long links and oversized pages save nothing. Every other failure (site error, timeout, not a recipe, AI failure) saves a blank card that keeps the link.
- **A link already in the library makes no calls,** whatever its spelling (`youtu.be`, tracking parameters).
- **Per-serving amounts are divided in code,** from the page's `recipeYield` when it states servings, otherwise the AI's count.
- **Time is the total time** (including preparation), since it is what the cook-time limits are about.
- **Page data wins** over the AI for title, cuisine, time and category.
- **Instructions:** AI answers are cleaned before they are cached; steps typed into a summary, note, tag or ingredient are refused. Like the phase 0 stripper, this is a heuristic.
- **Macros** are recomputed from the current food matches whenever the library is read (no calls) and saved to `macros_per_serving`.
- **A batch is one AI call:** page text is already capped at 20,000 characters, so 5 links never need splitting.

## Optional seeding: not built
Terms read 2026-12-10. Spoonacular allows caching for 1 hour at most. TheMealDB (updated 2025-07-01) allows copying data from its API, but its free key is for development or educational use. Noted in `USER_TODO.md`. An importer would also need OpenAI's Batch API (§2a).

## For phase 5
- Read cards with `listCards()`.
- **Hard rules are not applied in the library.** The planner must check each card's title, ingredient names and `source_lines`.
- **Never auto-plan a card with no ingredients, and treat `partial` cards as unsafe for anyone with a hard rule.**
- Page text read without recipe data can lose an ingredient written without an amount that starts like a verb ("roast beef"); the title check helps but is not complete.
- Cards without `dinner` in `meal_types` (including blank ones) should not be planned as dinner.

## Mocked
The AI reader, FDC, and in tests the fetcher and YouTube. No real page, video or AI answer was run through the library.

## USER_TODO additions
Re-paste links after adding the OpenAI key; check real links; thin video cards without a YouTube key; YouTube's 30-day data rule; optional starter recipes.

## Checks
- Fresh clone, `npm ci`, empty environment, outbound network blocked (`sandbox-exec`): `typecheck`, `lint` pass; `test` 359 passed; `e2e` 48 passed (both include the verifier's tests); `smoke:live` skips all six services.
- `npm run build` with canary values in every secret: none, and no key names, in `.next/static`.
- Screenshots at 375x812: `library-1-empty.png` to `library-5-edit.png`; the other images are earlier screens re-captured with the new nav.
