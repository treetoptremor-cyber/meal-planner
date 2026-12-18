VERDICT: PASS

Phase 11 re-check after fix round 1 (fix commit 0d1b1d2; the first report is in 39955a9). Checked from a fresh clone of 0d1b1d2 with `npm ci`, every API key unset, `MOCK_EXTERNAL=1` and `E2E_PORT=3219`. New verifier tests this round: `tests/verifier/phase11-fix1.test.ts`. `tests/verifier/phase11-screens.spec.ts` was changed so it no longer depends on the order specs run in (see "Test isolation" below).

| Item | PASS/FAIL | Evidence |
|---|---|---|
| Inv 1: typecheck, lint, test, e2e with no keys | PASS | `npm run typecheck` `TC=0`; `npm run lint` `LINT=0`; `npm test`: `Test Files 54 passed \| 1 skipped (55)`, `Tests 2393 passed \| 1 skipped (2394)`; `npm run e2e`: `111 passed (1.4m)`, `E2E=0`; `npm run e2e:journey`: `✓ the whole week, from an empty app`, `1 passed` |
| Fix 1 / Inv 4: an invalid batch answer gets one retry, then a clear error | PASS | `phase11-import.test.ts`: `VERIFIER batch invalid answer: 2 batch job(s), 4 requests answered, 0 cards left unread, failed=0`. New `phase11-fix1.test.ts`: every answer invalid gives `jobs=2 sizes=3,3 failed=25 waiting=0 problem="The AI didn't return a usable answer for these recipes."`, and another look sends no third job; then Read again gives `requests=3 fetch=0 unread=0`. Two of three invalid: `jobs=2 retry request sizes=10,10 unread=0` (the valid request isn't sent again). A transport error (not an invalid answer) isn't retried automatically: `jobs=1 failed=10`. All-valid path unchanged: 1 job of 3 requests, and re-importing makes 0 calls |
| Fix 2 / Inv 7: switching a lunch to an AI-written lunch makes ≤1 call | PASS | `phase11-library.test.ts`: `VERIFIER lunch switch after a rule-breaking answer: 1 AI calls, state=needs_pick, title=null`; nothing with tahini in the switched lunch |
| Inv 2: no rule-breaking meal reaches the UI | PASS | `VERIFIER 50 hostile plans: 7792 ready meals checked against eaters' rules, 126 AI calls answered by the hostile mock`, violations `[]` (pesto, fish sauce, Worcestershire, ghee, tahini, prawns, trap IDs and made-up IDs) |
| Inv 3: no secret in `.next/static` | PASS | `npm run build` with placeholder values in every secret: `BUILD=0`; grep of `.next/static` for the values and for AI_API_KEY, FDC_API_KEY, YOUTUBE_API_KEY, BLOB_READ_WRITE_TOKEN, SESSION_SECRET and APP_PASSWORD: `GREP_HITS= 0` |
| Inv 5: 375×812, no horizontal scroll, tap targets ≥44 px | PASS | `VERIFY_SHOTS=1 npm run e2e`: `overflow 0px, small targets 0` on save-button-setup, save-saved, save-logged-out, save-ask, import-done, library, check-these, week-with-extra and profile-packed-days. Screenshots: `verification/phase-11/verifier-*.png` |
| Inv 6: no instructions stored | PASS | `phase11-import.test.ts` "no instructions from any field reach a stored record or a prompt" passes |
| Inv 7: other call budgets; exact repeats make 0 calls | PASS | save: 1 call, then 0 and "already"; import: 1 job of 3, re-import 0; 45 cards: 1 call, 3 swaps 0; AI-written swap 1; quick-card lunch switch 0; exact repeat of a library week 0 (all in `phase11-*.test.ts`) |
| Auth: every page and API route without a session | PASS | `VERIFIER auth sweep: 65 API routes x 5 methods, open: []`; every page but /login and /save redirects to /login; /save is a shell with no library data |
| All other phase 11 Done-when items | PASS | Unchanged since the first report and still passing in this run: the save script (plain, `@graph`, array; CSP-locked page), selected text, the save key, logged-out save, Read again, setup page, 600-line and ~10 MB imports, re-imports, link spellings, keywords and Check these, unread whole-line checks, extras (shopping, 0 calls, rule refusals, staying put, make/undo, macros), prep bowls, packed days, "doesn't keep", pick-call failure |
| §5 journey | PASS | `npm run e2e:journey`: `1 passed`, steps 1–13 |
| Regressions (phases 0–10) | PASS | full vitest and e2e above |

## Test isolation: the phase 9 failures after `phase11-screens.spec.ts`

Every e2e spec shares one in-memory database. On 39955a9 my screens spec planned **this** week and left it planned. With the specs in plain file-name order (a copy of the config with `projects: undefined`, 0d1b1d2 app code), 4 phase 9 specs fail after it:

- `phase9-fix2.spec.ts`: `Expected substring: "...less white rice than this batch takes (185 g)"`, received `(832.5 g)`
- `phase9-fix3.spec.ts`: the short-dressing note isn't found
- `phase9-fix4.spec.ts`: `VERIFIER rice guessed dry: take 832.5, field 2498`; ratio `3.0006006006006007`, expected 3
- `phase9-prep.spec.ts`: `'Made it' resolved to 3 elements`

It is a test-isolation problem, not an app bug. Phase 9 says "When this week's plan uses what the template makes, offer the amount those meals need", so with a planned week the batch is offered at 4.5× (832.5 g of rice instead of 185 g), and the specs written for a 1× batch see other figures. The ratio 3.0006 comes from rounding the weight field to whole grams on a 4.5× batch (184.96 g of dry rice stands for 555 g cooked), which is within the plan's "amounts are approximate". Running my spec first breaks other specs too (the setup wizard and others expect an empty app), so order coupling isn't specific to phase 11.

The spec is mine, and it now cleans up after itself in the only way the API allows (there's no route to delete a plan): it plans and shows **next** week, so this week stays as it found it. Evidence: with plain file-name order and the changed spec, `111 passed (1.4m)`; with the builder's two-project config, `111 passed (1.4m)`. The builder's change to `playwright.config.ts` and `playwright.journey.config.ts` is no longer needed but does no harm. Dropping it is the builder's call.

**Screenshots:** confirmed that each e2e run rewrote the 5 committed `verifier-*.png` files (`git status` after `npm run e2e`: `M verification/phase-11/verifier-check-these.png` and 4 more). The spec now writes to `test-results/verifier-phase-11/` (git-ignored) unless `VERIFY_SHOTS=1` is set. After the plain run, `git status` showed only the spec and the new test file as changed.

## Commits from another session (1e6b39f, fbdeeb1)

No failure in this run comes from them. Their new API routes are guarded (65 routes in the auth sweep, up from 62, all closed without a session). For the record only, not a phase 11 fix item: micronutrients and barcode scanning are listed in §7 "Not in v1".
