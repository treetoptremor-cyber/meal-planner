# Phase 6 build notes: Cooking and pantry auto-update

## Built
- Migration `0008`: table `cook_events` (`plan_meal_id`, `deductions`, `undone_at`); `shopping_items` gains `grams` and `pantry_change`, and its unique key now covers only unticked lines.
- **Cooked** (dinners and meals with their own idea): preview, edit, confirm. `src/lib/plan/deduct.ts` (arithmetic), `cook.ts` (preview, cook, undo), `components/plan/CookPanel.tsx`.
- **Skipped / Not skipped** on any planned meal, as `PATCH /api/plan/meals/[id]` with `status`.
- **Ticking off** the shopping list: `src/lib/plan/checkoff.ts`, `PATCH /api/plan/shopping/[id]`.
- New routes: `GET`/`POST`/`DELETE /api/plan/meals/[id]/cook`.
- Unit conversion (`amountIn` in `pantry/amounts.ts`) and shelf life (`pantry/shelf-life.ts`).

## Done when
All in `tests/unit/cooking.test.ts`; the screen in `tests/e2e/week-cooking.spec.ts`.

| Item | Test |
|---|---|
| Cooking leaves exactly the expected amounts | "previews, then leaves exactly the expected amounts, leftovers included" |
| Undo restores them exactly | "undo restores everything exactly", and the any-order undo test |
| Mixed units deduct correctly | "takes mixed units: cups from grams, grams from cups, and more" |
| Ticking off "2 lb chicken thighs" adds it | 'adds "2 lb chicken thighs" to the pantry with grams and a use-by date' |

## Checks
In a copy of the working tree (existing `node_modules`), empty environment, outbound network blocked (`sandbox-exec`):
- `typecheck`, `lint` pass; `test` 1681 passed; `e2e` 60 passed (both include the verifier's tests); `smoke:live` skips all six services.
- Build with canary values in every secret: no values or key names in `.next/static`.
- After that run, one wording change in `MealCard.tsx` (no "Makes leftovers" on a skipped meal); `typecheck`, `lint` and the phase 6 e2e were run again.
- Screenshots at 375x812: `cook-1-preview.png` to `cook-4-shopping-ticked.png`.

## Choices
- **Ticking off makes no external call.** The weight comes from the recipes' own grams, and the use-by date from a built-in table. No call budget is given for it in §2a.
- **Which entries are taken from:** the same food (as the shopping list decides it), earliest use-by first. Same unit, two weights or two volumes convert directly; otherwise through grams. If neither works, the entry is listed with 0 for the user to fill in.
- **Editing the preview:** amounts are in each pantry entry's own unit, not the household's US/metric setting. 0 takes nothing, and another pantry item can be added.
- **Staples** are never deducted. "Running low?" offers In / Low / Out for each one the meal uses.
- **Undo** gives an untouched entry its old amount exactly. An entry changed since keeps the change and gets back what was taken. A staple set to something else since is left alone.
- **Unticking** takes the food out again (or restores the staple's level). It is refused if that entry has been used or edited since.
- **More of a ticked food** (extra guests, say) appears as a new line beside the ticked one. The list's count is of unticked lines.
- **Skipping Sunday dinner** gives next Monday's planned lunch its own idea: library or stored alternate first, otherwise one AI call (plus the usual retry). If the AI fails, the skip stands and the lunch needs a pick. "Not skipped" turns it back into leftovers.
- Skipping a dinner earlier in the week leaves the next lunch saying so, with "Give it its own meal" (as before).
- **A skipped lunch** is no longer cooked for, so its dinner's servings drop.
- **Switching a lunch back to leftovers** of a cooked dinner is refused if it didn't make enough (a phase 5 note).

## Limits
- Food is matched by name: "chicken" in the pantry is not "chicken thighs" in a recipe. It shows as "Not in your pantry", and the user can add it to the list by hand.
- A counted food with no weight in the recipe goes into the pantry with unknown grams.
- Adding eaters to a leftover lunch after its dinner is cooked is not checked against how much was made.

## For phase 7
- Status `cooked` is set in `cook.ts` and cleared by `undoCook`; log and remove intake at those two points. Skipping goes through `updateMeal`.
- A leftover lunch has no "Ate it" yet; status `eaten` is unused so far.
- A cooked dinner's `servings` is fixed at cooking time.

## Mocked
Unchanged (OpenAI and FoodData Central). Nothing in this phase calls either, apart from the Monday lunch case above.

## Added to USER_TODO.md
Run `db:migrate`; check the rough use-by dates on bought food.
