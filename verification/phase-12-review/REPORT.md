VERDICT: FAIL

# Phase 12 production review · December 21, 2026

An independent review of `phase-12-dejeuner` at `fc4e519`, after the final acceptance PASS. Typecheck, lint, 2,502 unit tests, 174 e2e tests and the 14-step journey all pass. Driving a fresh mocked app by hand found the problems below. Fix every item. The user asked for all of them.

Commit as `phase-12-review fix: …` (and `phase-12-review wip: …` as you go). Write `verification/phase-12-review/BUILD_NOTES.md`. Each item needs a test of its own (unit or e2e) that fails before the fix.

## Fix list

1. **"1,000" is read as 1.** `src/lib/number-input.ts` treats a lone comma as a decimal comma, so "1,000", "2,500" or "12,000" become 1, 2.5 and 12. The app defaults to US units, where a comma groups thousands. Reproduced: a portion of "1,000" g saved as 1 g and the meal dropped to 2 kcal. The same reader serves Made it takes and yields (up to 100,000 g), pantry amounts, Edit purchase on the shopping list and every other number field.
   **Fix:** a number whose only separator is one comma followed by exactly three digits ("1,000", "12,500") is ambiguous. Refuse it under the field with a message such as "Write 1000 without the comma, or 1.5 with a point." Keep "1,5" and "1,25" as decimal commas, and keep refusing mixed separators. Cover it in `tests/unit/number-input.test.ts`.

2. **Login can land on a blank 405 page.** `src/components/shell/LoginForm.tsx:36` calls `window.location.assign(response.url)` whatever the response. A 303 to `/login?error=…` or `/` works. A 400, 413, 500 or a platform timeout leaves `response.url` at `/api/auth/login`, and the browser then GETs that route and shows an empty 405.
   **Fix:** follow the response only when it was redirected to a page (`response.redirected` and not an `/api/` path). Otherwise show "Login unavailable" and put focus back in Password, as the network-failure path already does.

3. **The dry-weight explanation ignores US units.** In US units the farro row says "1.4 oz", but every step in `src/components/plan/DryWeight.tsx` says grams, and the "Rounded up to …" note appears only when the row is in grams. `EditPurchase` asks for "Weight in grams" whatever the units.
   **Fix:** write every step in the household's units (ounces or pounds in US units, the same formatting the row uses), compute from unrounded grams, and show the rounding note in both unit systems. The 12e check (480 g cooked ÷ 2.4 = 200 g dry, 160 g on hand, 40 g more) must still pass in metric. Edit purchase takes the household's weight unit and stores grams.

4. **Swap puts meals already in the week first.** For Tuesday dinner on a fresh week, all four eligible recipes were dinners on other days. Choosing the top one gave Vegetable stew four times in the week (two dinners and their leftover lunches). In `src/lib/plan/swap.ts`, variety is the last sort key, below pantry cover.
   **Fix:** rank by whether the recipe is already planned this week straight after the stored AI picks: recipes not yet in the week first, then the rest, each group in the existing order. They stay eligible. The reason for a recipe already planned says so, for example "Also on Friday". The plan's 12d **Order** line has been updated to match. Ordering must stay deterministic.

5. **Swap's de-duplication can hide an eligible recipe.** `rankSwaps` records each title and ingredient signature before checking exclusion, so an excluded copy (unread, on Check these, an extra) can hide an eligible copy with the same signature.
   **Fix:** when copies share a signature, keep an eligible one if there is one.

6. **Choose for me through the API fails.** `POST /api/plan/meals/[id]/swap` with no body returns 400 "Expected a JSON body", because `request.body` isn't null for an empty POST. The store supports no choice as "take the first eligible".
   **Fix:** treat an empty body as Choose for me. Cover it in a test.

7. **Shopping units for counted and solid foods.** In US units the list showed eggs as "2.87 lb" (and "500 g" in metric, `verification/final/14f-dry-farro.png`) and green beans as "355 ml" (`verification/final/14h-pantry-shopping.png`). It may predate Phase 12, but the restyled list makes it prominent.
   **Fix:** foods normally bought by count (eggs, lemons, onions and the like, when every need has a count or a known weight per item) are listed by count, rounded up to whole items. Solid foods are never listed in volume units: convert to weight in the household's units. Pantry cover and rounding stay as built. Garlic in cloves is fine.

8. **Only the first invalid field shows an error.** On setup step 5, with "1,2.5" in the weekday limit and "-3" in the weekend limit, only the first field gets a message, and the second appears only on the next try.
   **Fix:** every form following the guide's "Validation" shows a message under every invalid field at once and moves focus to the first. Check setup, Kitchen and units, the portion sheet, Made it, pantry item fields and the card editor.

9. **The portion sheet ignores US units.** In US units it starts on grams and says "One serving is 170 g".
   **Fix:** start on ounces in US units and grams in metric, unless the meal already has a portion, which keeps its unit. Show the base serving in the starting unit, with grams alongside in US units ("One serving is 6 oz (170 g)").

10. **Number-field messages suggest decimals for whole numbers.** The cooking-limit message says "such as 1.5 or 1,5" for minutes.
    **Fix:** where `whole` is set, the examples are whole numbers.

11. **Made it fails outside a secure context.** `src/components/prep/MakePanel.tsx:193` calls `crypto.randomUUID()`, which doesn't exist over plain http at a network address (testing on a phone at the Mac's LAN address, as `USER_TODO.md` suggests). The tap throws.
    **Fix:** fall back to `crypto.getRandomValues` when `randomUUID` is missing. Check every other `randomUUID` call in `src/`.

12. **Two-page redundancy.** With Pantry and Shopping List side by side, the Pantry page's bar still offers "Shopping List" and the shopping page offers "View pantry". In the Recipe library two-page view the record shows "Back to Library" beside the list. The left Pantry page has no page label, while the shopping page has its "SHOPPING LIST" eyebrow.
    **Fix:** in the two-page layout, hide a link whose destination is the page already showing beside it, and give the Pantry page its label as the other pages have. The phone layout is unchanged.

## Not in this round

- **Migration numbering** (`0017_meal_portion` here, `0017_meal_method` and `0018_basics_asked` uncommitted in the parent checkout) is reconciled at merge. Don't rename migrations.
- **Barcode scanning** in Notes came from the user's own commit (1e6b39f) and stays. §7 of the plan is out of date on this point.
