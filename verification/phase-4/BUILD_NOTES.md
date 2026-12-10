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
- **Instructions:** free text is filtered by what it keeps, not what it removes (see the fix below). AI answers are cleaned before they are cached; steps typed into a summary, note, tag or ingredient are refused.
- **Macros** are recomputed from the current food matches whenever the library is read (no calls) and saved to `macros_per_serving`.
- **A batch is one AI call:** page text is already capped at 20,000 characters, so 5 links never need splitting.

## Fix after the first review
Both fix-list items are done in `instructions.ts` (the headings and verbs) and `sanitize.ts` (keywords are split on commas before filtering).

They were not enough by themselves. The old filter removed what it recognised as a step and kept the rest. With wording of my own ("Julienne the carrots.", "Into the oven it goes.") it kept 8 of 8 steps in each of 4 layouts.

- **New `ingredient-text.ts`, for page text and video descriptions.** It keeps only lines shaped like an ingredient (an amount, or a short name inside the ingredient list) or a detail (servings, times, cuisine). Everything else is dropped, so a sentence is not kept whatever words it uses. The AI sees only these lines.
- **Page descriptions are no longer read or stored.** They are free text, and the card's summary is our own.
- **Other recipe-data fields** are limited to short values; ingredient lines that read as prose are dropped and the card marked `partial`.
- **Migration `0005`** deletes cached pages and videos, which the old filter may have left steps in.
- **Everyday notes** ("Make again soon. Use less chili.") are still accepted despite the longer verb list.

Deviations and limits:
- The plan has the AI read the page text; it now reads the filtered lines. A page that gives ingredients only in sentences becomes a blank card.
- Cards from free text are `partial` more often (no ingredient list heading, or a line in the list was refused). Phase 5 treats those as unsafe for people with hard rules.
- The gap noted here (a terse step passing as a name) is closed by the second fix, below.
- One earlier test of mine expected a note sentence to be kept; it now expects it to be dropped. No verifier test changed.

## Fix after the second review
All three fix-list items are done, and all 11 tests in `phase4-fix1` pass.

1. **Chapters.** A line holding a timestamp is dropped, and a "Chapters" or "Timestamps" section is skipped.
2. **Terse steps.** Blocking prepositions alone would still keep "Julienne carrots", so the rule is wider: without a clear amount and unit, a line is kept only if its words are ones ingredient lines use (`food-words.ts`: foods, descriptions, measures). Cooking verbs are left out. Words that are both ("butter", "toast", "slice") may start a line only as part of a known food ("butter lettuce").
3. **Long lines.** Bare names may be up to 12 words, and an unrecognised item no longer ends the list.

The same test (`phrases.ts`) now applies to every route into storage:
- notes after a comma or in brackets: one that isn't a description is cut and the food kept ("2 lb potatoes, peel and boil" becomes "2 lb potatoes")
- a page's own ingredient field, keywords, cuisine, category and yield
- ingredient names, searches and tags in the AI's answer
- emoji and arrows in front of headings and lines are ignored, so "🛒 INGREDIENTS" is now found

Migration `0006` deletes cached pages, videos and library AI answers; the extraction `prompt_version` is now 3.

Tested with my own lines both ways (`tests/unit/ingredient-lines.test.ts`).

**What can still get through**
- With an amount and unit, an unknown word before the food is allowed for brands ("Kewpie mayonnaise"), so a contrived "1 tbsp sizzle garlic" would pass.
- A single word alone on a line in a list ("Wilt").
- A phrase made only of food words, such as "Quarter mushrooms".

**What can be lost** (the card is then `partial`)
- A real ingredient whose words aren't listed, written without a unit, or a long brand name ("2 tbsp Lao Gan Ma").
- Tags of two or more unlisted words.
- Anything not in English. Add missing words to `food-words.ts`.

## Optional seeding: not built
Terms read 2026-12-10. Spoonacular allows caching for 1 hour at most. TheMealDB (updated 2025-07-01) allows copying data from its API, but its free key is for development or educational use. Noted in `USER_TODO.md`. An importer would also need OpenAI's Batch API (§2a).

## For phase 5
- Read cards with `listCards()`.
- **Hard rules are not applied in the library.** The planner must check each card's title, ingredient names and `source_lines`.
- **Never auto-plan a card with no ingredients, and treat `partial` cards as unsafe for anyone with a hard rule.**
- Text read without recipe data can lose an ingredient written without an amount that starts like a verb ("roast beef"), and the names without amounts that follow it. The card is then `partial`.
- Cards without `dinner` in `meal_types` (including blank ones) should not be planned as dinner.

## Mocked
The AI reader, FDC, and in tests the fetcher and YouTube. No real page, video or AI answer was run through the library.

## USER_TODO additions
Re-paste links after adding the OpenAI key; check real links; thin video cards without a YouTube key; YouTube's 30-day data rule; optional starter recipes.

## Checks
- After the second fix, in a clean copy of the working tree (existing `node_modules`), empty environment, outbound network blocked (`sandbox-exec`): `typecheck`, `lint` pass; `test` 548 passed; `e2e` 51 passed (both include the verifier's tests); `smoke:live` skips all six services.
- `npm run build` with canary values in the secrets: none, and none of the key names searched, in `.next/static`.
- Screenshots at 375x812: `library-1-empty.png` to `library-5-edit.png`. The fixes changed no screens.
