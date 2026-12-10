# Phase 7 build notes: Nutrition tracking

## Built
- Migration `0009`: table `intake_logs` (the plan's fields, plus `dish`: a meal as eaten, and `parts`: a quick log's breakdown).
- **Cooked** logs one serving for each person eating; **Ate it** does the same for a leftover lunch (`src/lib/plan/eat.ts`). Both have an undo that removes the entries.
- **Who ate** on a cooked or eaten meal: servings per person in half steps; 0 means they didn't.
- **Quick log:** `src/lib/intake/quick.ts` (AI purpose `quick-log`: ingredients, grams, searches and a fallback estimate in one answer), FDC values through `matchFoods`.
- **Diary** (`/diary`, new nav link): person switcher (primary first), day totals against targets, entries with servings and Remove, 7-day summary with an average.
- API: `GET`/`POST /api/intake`, `PATCH`/`DELETE /api/intake/[id]`, `POST /api/intake/nutrition`, `POST`/`DELETE /api/plan/meals/[id]/eat`, `PUT /api/plan/meals/[id]/ate`.
- Mock quick log (`mock-quick-log.ts`); `smoke:live` checks the new schema.

## Done when
All in `tests/unit/intake.test.ts`; the screens in `tests/e2e/week-diary.spec.ts`.

| Item | Test |
|---|---|
| Daily totals equal the sum of the entries | `expectSums` in the quick log tests; the e2e adds up the screen |
| Editing servings updates the totals | "updates the totals when servings change", "lets who ate and how much be changed" |
| Estimates are clearly labeled | "labels the estimate", "marks only the parts that are estimates"; e2e |
| No targets: totals only | "shows targets only to people who have them"; e2e |
| 1 AI call when the match fails; same text again 0 | "makes 1 AI call when the match fails..." (and when FDC is unreachable) |

## Choices
- **Estimate or USDA, per food named.** If any ingredient of one can't be matched, that whole food uses the AI's estimate and is labeled; the other foods in the same entry keep USDA values.
- **Entries are worked out when read,** from the ingredients and the current matches, so correcting a match on Foods updates the diary. A meal's missing values are listed as "Not counted", never zero, with "Look up nutrition".
- **`macros` is per serving.** Totals are rounded per entry (whole kcal, 0.1 g), and a day adds the rounded figures, so it matches what is listed.
- **A meal is logged on its planned date,** whenever the button is tapped. The quick log goes on the day being viewed.
- **Cooking and eating make no external calls.**
- **Guests** have no diary.
- **Ate it doesn't require the dinner to be marked cooked.** A dinner whose leftovers were eaten can't be swapped, skipped or re-planned.
- **Hard rules:** someone can't be added to "Who ate" for a meal that breaks their rules. If their rules change afterwards, the entry stays but the meal's name and ingredients are hidden.
- **No recipes:** quick log text is capped at 200 characters, two or more step-like sentences are refused, and step-like names from the AI are dropped before caching.
- **Cooked foods get their own name** ("cooked rice"), so they don't reuse the raw food's match.
- "7-day summary" means the seven days ending on the day shown; the average counts only days with entries.

## Limits
- Meals cooked before this update have no entries; add them with "Who ate".
- Meal ingredient weights are planning estimates, not what was on the plate.
- Real quick log quality (grams, searches, estimates) is untested: no keys.
- A diary lookup covers only the seven days shown.

## Mocked
OpenAI (knows seven plain foods; everything else gets a 600 kcal example) and FoodData Central. Nothing live was called. The diary says so on screen.

## Added to USER_TODO.md
Run `db:migrate`; replace placeholder quick log entries once keys exist; run `smoke:live` and look up earlier days.

## Checks
In a copy of the working tree (copied `node_modules`), empty environment, outbound network blocked (`sandbox-exec`):
- `typecheck`, `lint` pass; `test` 1728 passed; `e2e` 65 passed (both include the verifier's tests); `smoke:live` skips all six services.
- Build with canary values in the secrets: no values or key names in `.next/static`.
- Screenshots at 375x812: `diary-1-who-ate.png` to `diary-4-no-targets.png`; `week-diary.spec.ts` checks sideways scrolling and 44 px targets.
