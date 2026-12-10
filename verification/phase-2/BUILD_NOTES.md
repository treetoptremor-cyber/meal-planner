# Phase 2 build notes: Pantry

## Built
- Table `pantry_items` (migration `0002`), with the columns in plan §2.
- `/pantry`: items grouped by category, each group sorted by use-by date (undated last). Tap an item to edit or delete it; staples have In / Low / Out buttons on the card.
- Three ways to add: **Type** and **Photo** (up to 5 together) go to a review screen where each item can be edited or removed; **By hand** saves directly.
- AI reading (`src/lib/pantry/parse.ts`, purpose `pantry-parse`): one call per submission, returning category, staple flag, amount, grams and days until use-by for every item.
- API: `GET`/`POST /api/pantry`, `PATCH`/`DELETE /api/pantry/[id]`, `POST /api/pantry/parse` (saves nothing).
- Navigation row (Pantry, Profile) under the header. Home offers "Fill your pantry" while it is empty.
- `smoke:live`'s AI check now also reads a two-item list, to prove OpenAI accepts the schema.

## Done when
| Item | Where it is tested |
|---|---|
| The example sentence gives 4 items, cumin a staple | `tests/unit/pantry.test.ts`, `tests/e2e/pantry.spec.ts` (with the mock AI) |
| A photo fixture gives an editable list | e2e "photo: an editable list…" |
| Cancelling the review saves nothing | unit, e2e (typed and photo) |
| Editing and deleting work | unit, e2e "adds by hand, edits…" |
| Items sort by use-by date | unit (whole list), e2e (within a category, and after an edit) |
| 20 items: 1 call; 3 photos: 1 call; same photo again: 0 | unit (mock counters); e2e checks the `cached` flag through the real browser upload |

Photo fixtures are drawn in code (`tests/fixtures/photos.ts`).

## Deviations and choices
- **Photos are not stored.** They go to the server, are read by the AI and dropped. §2a gives "add to pantry" no other external calls, and nothing in v1 shows a photo again. The `storage` adapter is therefore still unused.
- **Photos are shrunk on the phone** (1600 px JPEG), which keeps 5 of them under Vercel's body limit and drops location data. The server checks type by file contents, count (5) and total size (4 MB).
- **The AI returns days until use-by, not a date,** so a cached answer never gives stale dates. The phone sends its own date.
- **Cache key for typed lists:** split into items and sorted, so order, case and plurals don't matter. Order is kept when a piece is only an amount ("chicken, 2 lb") or a heading ("freezer:"), so amounts are never swapped between foods.
- **Staples** are enforced in code for the spices and oils/condiments categories; the user can switch any item either way.
- **Re-adding a staple updates it.** Tracked food is added as a separate entry each time, so each batch keeps its own use-by date.
- **Weights:** weight units set grams exactly; otherwise the estimate scales with the amount, and becomes unknown (never 0) if the unit changes.
- Amounts are shown in the household's units (US or metric); the edit form shows what was entered, and grams.
- "At onboarding" is the home-page prompt; the setup wizard is unchanged.
- Shared refactor: `useServerState` (from `useHousehold`), `components/Status.tsx` (moved), and `UserError` as the base of `HouseholdError`.

## For later phases
- Phase 3/5/6: `grams` may be null for tracked items. Staples keep a grams estimate that should be ignored. Several entries can share a `normalized_name`.
- Phase 5: `components/pantry/Intake.tsx` is the "anything new?" step; `listPantry()` is sorted by use-by.
- Phase 6: add shopping items with `addItems(drafts, "shopping")`.

## Mocked
The AI. The mock reads typed lists with a small built-in food table (unknown foods become "other", 200 g each, 14 days) and returns the same four items for any photo. So the "correct items" results show the app's handling, not the model's accuracy. No real OpenAI call has been made.

## Known limits
- "By hand" makes no AI call, so it has no weight or use-by estimate unless typed.
- Leaving the page during a review drops it; reading the same input again is free.
- Typed household fields (names, rules, foods, preferences) don't reject control characters as pantry names do, so a pasted or hand-made NUL there gets the generic error and nothing is saved. Not in the fix list; not changed.

## USER_TODO additions
Placeholder pantry reading until the key is set; check real photos and estimates afterwards. Updated the Blob store note.

## Fix round 1 (after `REPORT.md`)

1. **"Try again" now finishes the action.**
   - Profile and setup components: what follows a save (clearing a box or draft, "Saved.", asking for AI suggestions) is in `send`'s `then` callback. This also covers the "Add food" box on a rule's list, which had the same fault and was not in the report.
   - Setup wizard: a step can take several requests, so its "Try again" presses Next again, using what is on screen now. What already saved has left its box, so nothing is added twice. Back drops a pending "Try again".
   - Profile tastes and kitchen: anything changed between the failure and "Try again" stays in the form and is not shown as saved.
2. **NUL characters in AI answers.** `src/lib/storable.ts` removes control characters (not tabs or line breaks) and unpaired surrogates, which failed the same way. The AI adapter applies it before schema validation, so it covers `rule-terms` too, and a name with nothing else in it gets the one retry and then `AiError`. The cache layer also applies it, because fetched pages and video text go into the same column.

Tests added in `tests/unit/{pantry,household,cache}.test.ts` and `tests/e2e/household.spec.ts`. No verifier test was edited.

## Checks
- In a clean copy with an empty environment and outbound network blocked (`sandbox-exec`): `typecheck`, `lint` pass; `test` 263 passed; `e2e` 36 passed (both include the verifier's tests); `smoke:live` skips all six services
- `npm run build` with canary values in every secret: none, and no key names, in `.next/static`
- Screenshots at 375×812: `pantry-1-type.png` to `pantry-7-error.png`; the other images are earlier screens re-captured with the new header. This fix changes no layout
