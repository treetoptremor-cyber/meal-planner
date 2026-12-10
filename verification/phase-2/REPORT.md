VERDICT: PASS

Phase 2 (Pantry) fix round 1 was rechecked on 2026-12-10 against commit `08d3313`, using a fresh clone in a temp folder. "Clean env" means `env -i PATH HOME TMPDIR MOCK_EXTERNAL=1` run under `sandbox-exec`, with outbound network denied (probe: `curl https://example.com` -> `000 curl_exit=7`). My tests and screenshots are committed as `29aa8cb verify phase-2: PASS`.

New verifier tests, added this round:
- `tests/verifier/phase2-fix1.test.ts`: 10 unit tests covering characters the database refuses (NUL, DEL/C1, lone surrogates, user input, the cache layer)
- `tests/verifier/phase2-fix1.spec.ts`: 5 Playwright tests covering setup-wizard "Try again" paths the builder's tests don't take, plus NUL sent through the API

## Fixes from the previous report

| Item | PASS/FAIL | Evidence |
|---|---|---|
| Fix 1: a successful "Try again" finishes the action | PASS | Previously failing `phase2-pantry.spec.ts` "phase 1 regression" -> `✓ 36 … Add person clears the box and adds the person once`. New tests, all passing. (a) In setup step 1, the new person's POST is dropped while a rename is pending; Try again -> step "Hard rules", the person exists once, the rename is applied; Back shows an empty box, and Next again adds nobody. (b) Enter in "Add a person", with the POST dropped, then Try again -> box `""`, person exists once. (c) In setup, the tastes PATCH is dropped, then Try again -> "Your kitchen" opens and `diet = "verifier diet"`. The settings PUT on "Finish setup" is dropped, then Try again -> "Your week" opens. The builder's profile and wizard retry tests also pass. Screenshot: `verification/phase-2/verifier-setup-retry-alert.png` (no overflow; Try again is ≥44 px) |
| Fix 2: NUL in an AI answer | PASS | Previously failing `-t "NUL character"` passes. New tests: NUL, a lone high or low surrogate, and DEL/C1 inside a name -> clean name, 1 AI call, `api_cache` has no `\u0000`/surrogate, and the repeat -> `cached:true`, 0 new calls, identical items. NUL in every string field -> no DB error. A name made only of NULs -> `AiError` after 2 calls, `ai_calls` success `[false,false]`, `api_cache` `[]`, pantry `[]`. A generic `getAi().generate` with any purpose -> `{text:"ab"}`. Typed text `"kale\u0000, 3 carrots"` through `readPantryUpload` -> clean items that include carrots. The fetcher cache with NUL plus a surrogate -> stored, served identically, loaded once |

## Done when (Phase 2)

| Item | PASS/FAIL | Evidence |
|---|---|---|
| Fresh clone: `npm ci`, then typecheck, lint, test and e2e in the clean env | PASS | `NPMCI_EXIT=0`. Builder plus earlier verifier tests: `typecheck exit=0`, `lint exit=0`, `test exit=0 Tests 263 passed (263)`, `e2e exit=0 36 passed`. With the new tests: `Tests 273 passed (273)`, `e2e exit=0 41 passed (20.6s)` |
| The example sentence gives 4 correct items, with cumin as a staple | PASS | `phase2-pantry.test.ts` and `.spec.ts` rerun inside the 273/41 passed. Screenshot `verification/phase-2/verifier-pantry-list.png` shows Kale, Carrots, Ground turkey and Cumin (Staple · Low) |
| A photo fixture gives an editable list | PASS | `.spec.ts` "photos: 3 large photos … editable list" ✓. Screenshots `verifier-pantry-review-photo.png` and `verifier-pantry-review-photo-edit.png` |
| Cancelling the review saves nothing | PASS | `.spec.ts` "typed list: review, cancel saves nothing…" ✓ |
| Editing and deleting items work | PASS | `.spec.ts` "by hand, edit and delete through the UI" ✓. Screenshot `verifier-pantry-edit.png` |
| Items sort by use-by date | PASS | `.spec.ts` "items sort by use-by date…" ✓. Screenshot `verifier-pantry-list.png`: Kale (Dec 15) before Carrots (Dec 31) |
| Budgets: 20 typed items -> 1 AI call; 3 photos -> 1; the same photo again -> 0 | PASS | Mock-counter tests in `phase2-pantry.test.ts` pass (inside the 273). The photo repeat in e2e -> `cached:true` |

## Global invariants

| Item | PASS/FAIL | Evidence |
|---|---|---|
| 1. typecheck, lint, test and e2e pass with no network and no keys | PASS | Clean env: all four exit 0, `273 passed` and `41 passed` |
| 2. No hard-rule-breaking meal reaches the UI | PASS | No meals exist yet. Earlier adversarial pantry tests (for example fish sauce forced to `staple`) still pass |
| 3. No secret reaches the browser | PASS | `npm run build` with `VERIFCANARY_x9` in all 8 secret/env vars -> `build exit=0`. `grep -rIl VERIFCANARY .next/static` -> 0 files; each key name -> 0; `sk-[A-Za-z0-9]{20}` -> 0 |
| 4. AI answers validated: one retry, then a clear error, no crash | PASS | The earlier invalid-answer tests pass. Unstorable characters are now cleaned before the schema check, and a name that is empty after cleaning -> `AiError` after 2 calls (fix 2 row) |
| 5. At 375×812: no horizontal scroll, tap targets ≥44 px | PASS | `phase2-pantry.spec.ts` layout checks pass. Pantry screenshots were refreshed: `verification/phase-2/verifier-pantry-{empty,review-typed,list,review-photo,review-photo-edit,by-hand,edit,error}.png`, plus `verifier-setup-retry-alert.png` |
| 6. Instructions are never stored | PASS | The `api_cache` pantry row holds only `{v:{items}}` (test passes) |
| 7. Call budgets; an identical repeat makes 0 calls | PASS | Budget tests pass. After a cleaned answer, the repeat -> 0 calls (fix 2 row) |
| Auth on pages and routes | PASS | The "no session" spec passes: every `/api/pantry*` route and method -> 401, `/pantry` -> 307, a forged cookie -> 401 |
| Uploads refused safely; NUL from users | PASS | The upload-refusal tests pass. Through the API: `/api/pantry/parse` with typed NUL -> under 500; manual `/api/pantry` with a NUL name -> refused, under 500. `/api/people` with a NUL name -> generic error, nothing saved, no SQL in the body, and the next request works |

## Regressions (Phase 0–1)

| Item | PASS/FAIL | Evidence |
|---|---|---|
| Phase 0/1 builder and verifier tests | PASS | Included in `273 passed` and `41 passed` |

Note, not a plan item: on the wizard's step 1 at 375 px, the "Save" button next to a long pending rename wraps as "Sa / ve" (see `verifier-setup-retry-alert.png`). Its tap target is still ≥44 px.
