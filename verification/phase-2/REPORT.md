VERDICT: FAIL

Phase 2 (Pantry) was verified on 2026-12-09 against commit `3296b8c`, from a fresh clone in a temp folder. "Clean env" means `env -i PATH HOME TMPDIR MOCK_EXTERNAL=1` under `sandbox-exec` with outbound network denied (probe: `curl https://example.com` -> `000 curl_exit=7`). My tests and screenshots are committed as `9779d8f verify phase-2: FAIL`.

Verifier tests added:
- `tests/verifier/phase2-pantry.test.ts`: 37 unit tests. 1 fails on purpose (fix 2).
- `tests/verifier/phase2-pantry.spec.ts`: 7 Playwright tests at 375×812. 1 fails on purpose (fix 1).

## Done when (Phase 2)

| Item | PASS/FAIL | Evidence |
|---|---|---|
| Fresh clone: `npm ci`, then typecheck, lint, test and e2e in a clean env (builder suite plus phase 0/1 verifier tests) | PASS | `NPMCI_EXIT=0`; `typecheck exit=0`; `lint exit=0`; `test exit=0`, `Tests 222 passed (222)`; `e2e exit=0`, `27 passed (15.7s)` |
| "3 carrots, bunch of kale, 1 lb ground turkey, cumin" gives 4 correct items, cumin a staple | PASS | Unit: `[carrots,produce,tracked,3,item] [kale,produce,tracked,1,bunch] [ground turkey,meat_seafood,tracked,1,lb] [cumin,spices,staple,null,null]`, ai count 1, turkey grams 453.6. Also passes through `readPantryUpload`. E2E: review shows 4 rows; saved kinds/sources match. Mock AI, so this checks handling, not model accuracy |
| A photo fixture gives a list the user can edit | PASS | E2E: 3 photos at 2000×1500 -> 1 upload, `cached:false`, 4 review rows. Renamed greek yogurt -> skyr, set use-by 2030-02-02, removed eggs, saved 3. `/api/pantry` -> `["baby spinach","olive oil","skyr"]`, skyr `useBy 2030-02-02, source photo`. Screens: `verification/phase-2/verifier-pantry-review-photo.png`, `verifier-pantry-review-photo-edit.png` |
| Cancelling the review saves nothing | PASS | E2E: typed review, then Cancel -> `/api/pantry` items `[]`, still `[]` after a reload. Photo-review Cancel leaves the count at 3. Unit: `parsePantry` alone leaves `listPantry()` = `[]` |
| Editing and deleting items work | PASS | E2E: add by hand "v-parsnips" ×4, then edit to "v-golden parsnips" ×6 (survives reload). Delete takes two taps and the item is gone from the API. Staple Low tap -> `status low`. Unit: update and delete work; a missing id -> `status 404` |
| Items sort by use-by date | PASS | Unit: `["early","middle","late","none"]`. E2E: API dates ascending with nulls last, and the Produce group in the UI shows `["v-early","v-mid","v-late","v-none"]`. Screenshot `verifier-pantry-list.png` shows Kale (Dec 14) before Carrots (Dec 30) |
| 20-item typed list: 1 AI call; 3 photos together: 1; the same photo again: 0 | PASS | Unit mock counters: 20 items -> `ai 1, others 0, prompts 1`. Reordered and uppercased again -> `ai 0, cached true`. 3 photos -> `ai 1`, prompt has 3 images. Same bytes, different filename and MIME through `readPantryUpload` -> `ai 0`. 5 concurrent identical -> `ai 1`. `ai_calls` logs `[pantry-parse,false],[pantry-parse,true]`. E2E: the same 3 photos in another order -> `cached:true` |

## Global invariants

| Item | PASS/FAIL | Evidence |
|---|---|---|
| 1. typecheck, lint, test, e2e pass with no network and no keys | FAIL | Builder suite passes (row 1). With verifier tests: `test exit=1`, `Tests 1 failed / 258 passed` (NUL test, fix 2); `e2e exit=1`, `1 failed / 33 passed` (phase-1 retry test, fix 1) |
| 2. No hard-rule-breaking meal reaches the UI | PASS | No meals exist yet. Pantry items such as fish sauce are allowed. The AI tagging fish sauce/cumin as `tracked` is forced to `staple` in code |
| 3. No secret reaches the browser | PASS | `npm run build` with `VERIFCANARY` in all 9 secret/env vars -> `build exit=0`; `grep -rIl VERIFCANARY .next/static` -> 0; key names -> 0; `sk-…` -> 0 |
| 4. AI answers validated: one retry, then a clear error, no crash | FAIL | Pass: null, a string, missing/0/negative grams, a bad category, fractional days, a blank name and a bad unit each -> `AiError /try again/`, 2 calls per attempt, `api_cache` empty, nothing saved. Invalid then valid -> succeeds in 2 calls. Over 200 items is refused. Fail: a schema-valid answer whose name contains `\u0000` -> `Failed query: insert into "api_cache" … detail: '\u0000 cannot be converted to text.'`. That is a DB error with no retry, which the API returns as a generic 500 (fix 2) |
| 5. 375×812: no horizontal scroll, tap targets ≥ 44 px | PASS | Checked on every pantry screen, all pass: `verification/phase-2/verifier-pantry-empty.png`, `verifier-pantry-review-typed.png`, `verifier-pantry-list.png`, `verifier-pantry-review-photo.png`, `verifier-pantry-review-photo-edit.png`, `verifier-pantry-by-hand.png`, `verifier-pantry-edit.png`, `verifier-pantry-error.png` (inspected) |
| 6. Instructions never stored | PASS | Unit: the pantry-parse `api_cache` row is `{v:{items}}` only, with no prompt text. Photos are not stored |
| 7. Call budgets; an identical repeat makes 0 calls | PASS | See the budget row. Different amounts ("2 lb chicken, 1 lb turkey" vs "1 lb …, 2 lb …") -> 2 calls with correct qtys, so there is no false cache hit |
| Auth on new pages and routes | PASS | No session: `/api/pantry`, `/api/pantry/parse`, `/api/pantry/1`, `/api/pantry/abc` × GET/POST/PUT/PATCH/DELETE -> `401`, with no pantry data in the body. A forged cookie -> 401. `/pantry` with and without `RSC:1` -> `307` |
| Uploads refused safely | PASS | Unit: text plus photos, an empty form, 6 photos, HTML named .jpg, a PDF claiming image/png, text over 4000 characters and photos over 4 MB are each refused with 0 AI calls. `content-length: 9000000` -> `status 413` before reading |

## Regressions (Phase 0–1)

| Item | PASS/FAIL | Evidence |
|---|---|---|
| Phase 0/1 builder and verifier tests | PASS | Included in `222 passed` / `27 passed` above |
| Reported bug: after a successful "Try again", Add person skips the follow-up | FAIL | Real. `phase2-pantry.spec.ts` "phase 1 regression": aborting the first `POST /api/people`, then Add -> alert "Couldn't reach the app", then Try again -> person created, but the box still holds the name (`Expected: "" Received: "Retry Person 64089"`). A second tap on Add -> `the person was added more than once: Expected 1, Received 2`. A duplicate person is a wrong household, and later phases would count the extra eater in servings. Pantry screens are not affected: they pass follow-ups through `send(..., then)` |

## Fix list

1. **Phase-1 screens: a successful "Try again" must finish the action.** In `src/components/household/PersonBasics.tsx` `AddPerson`, the box is cleared only when the first `send` succeeds. "Try again" re-runs just the request, so after it succeeds the name stays and a second "Add" creates a duplicate person.
   - Repro: run `npx playwright test tests/verifier/phase2-pantry.spec.ts -g "phase 1 regression"` (it aborts the first `POST /api/people` once).
   - Fix: move every follow-up into `send`'s `then` callback (or into the `run` task), as the pantry screens do. Sites with this pattern:
     - `AddPerson`, used by Profile and Wizard
     - `Wizard.savePeople` (`setNewName("")`, plus the rest of the step)
     - `Wizard.saveRules` (clearing the draft)
     - `AddRules.add` (`onAdded`, so Profile requests AI suggestions after a retried rule)
     - `PersonBasics` rename
     - Profile `saveTastes` and kitchen save
   - Passing: that test passes. After the retry succeeds the box is empty, and `/api/household` lists the person exactly once.

2. **An AI answer containing `\u0000` causes a database error instead of a clean result or an `AiError`.** `pantryParseSchema` accepts the string, `Cache.write` then fails on the jsonb insert (`22P05 \u0000 cannot be converted to text`), and the API returns a generic 500 with no retry. The `\p{Cc}` cleanup in `parse.ts` runs only after caching, which is too late.
   - Repro: run `npx vitest run tests/verifier/phase2-pantry.test.ts -t "NUL character"`.
   - Fix: reject (schema refine, so it counts as invalid and gets the one retry) or strip NUL/control characters before the answer is cached, ideally in the shared AI adapter so `rule-terms` is covered too.
   - Passing: that test passes. The result has no `\u0000`, or the error is an `AiError` after at most 2 calls. Nothing is left half-written in `api_cache`.
