VERDICT: FAIL

Phase 4 recheck after fix round 1. Checked commit `527596f` in a fresh clone (temp folder). Clean env: `env -i PATH HOME TMPDIR MOCK_EXTERNAL=1` under `sandbox-exec` with outbound network denied (probe `curl https://example.com` gives `000 curl_exit=7`). My new test file is `tests/verifier/phase4-fix1.test.ts` (11 tests, 5 fail). It was committed with fresh screenshots as `e523e50 verify phase-4: FAIL`. The builder did not change any earlier verifier test (`git diff 11fe127 527596f -- tests/verifier` is empty).

## Done when (Phase 4)

| Item | PASS/FAIL | Evidence |
|---|---|---|
| Fresh clone: `npm ci`, typecheck, lint, test, e2e (clean env) | PASS | `NPMCI_EXIT=0`, `typecheck exit=0`, `lint exit=0`, `Tests 444 passed (444)`, `e2e exit=0`, `51 passed`. With the new file: `Tests 5 failed / 450 passed (455)` |
| Blog with JSON-LD becomes a correct card | PASS | `npx vitest run tests/verifier/phase4-library.test.ts` gives `60 passed (60)`, including the yield-6 `@graph` fixture with a lying AI |
| Blog without JSON-LD becomes a card through AI extraction | PASS (a related defect is in fix item 3) | `phase4-fix1` "becomes a card through 1 AI call" passes: a realistic blog (intro, "Why you'll love it", a process section, recipe card, notes, nutrition, comments) gives `ai=1` and `readProblem null`. But that page loses 2 of 10 ingredients and the card is marked partial (fix item 3) |
| YouTube fixture becomes a card in both modes | PASS | `phase4-library` Data API test: `[videos.list,oembed,ai]=[1,0,1]`. oEmbed test: `[0,1]`, `partial:true` |
| `file://`, localhost, `169.254.169.254` and a 10 MB page are rejected | PASS | `phase4-library` "refused links" (27 variants), plus the live-transport tests, pass |
| No stored record contains instruction text | **FAIL** | Round-1 cases now pass (the `comma-separated keywords` and `common page-text layouts` tests pass). Realistic blog layouts (recipe card, strong+br, plugin spans, table, unknown step heading) store no steps. But video descriptions still leak steps (see fix items 1 and 2): `npx vitest run tests/verifier/phase4-fix1.test.ts -t "realistic YouTube"` gives `["Pile aromatics on noodles","Pour hot oil over aromatics","Toss noodles with soy"]`, `["Smash garlic and slice onions","Fry aromatics in oil","Toss noodles with sauce"]` and `["Sizzle garlic in oil"]`. The live Data API transport (fetch stubbed) returns `description` containing `Pour hot oil over aromatics`, and that value is what `api_cache` stores for 30 days |
| 5 links = 1 AI call; 3 YouTube = 1 `videos.list`; re-paste = 0 | PASS | `phase4-library` "call budgets" (6 tests) pass: `ai=1`, `foods` batches `[20,5]`, `videos.list=1`, repeat makes all counters 0 |
| Failed extraction gives a blank editable card that keeps the link | PASS | Unit tests pass. Spec `phase4-library.spec.ts` gives `3 passed` |
| Library list: search, filters, edit, delete | PASS | Same spec, `3 passed`. Screenshots in `verification/phase-4/verifier-library-*.png` |
| Optional seeding | PASS | No importer. The terms note is in `USER_TODO.md` |

## Global invariants

| Item | PASS/FAIL | Evidence |
|---|---|---|
| 1. typecheck, lint, test and e2e pass offline with no keys | PASS (builder suite) / FAIL with new tests | Builder suite: all exit 0. With `phase4-fix1`: `test exit=1` (5 failures) |
| 2. No hard-rule-breaking meal reaches the UI | PASS | No meals yet. The `compound ingredients` test (pesto, fish sauce, Worcestershire, ghee, tahini kept in `source_lines`) passes |
| 3. No secret in the browser | PASS | `npm run build` with `VERIFCANARY_p4r1` in all 8 secrets gives `build exit=0`. `grep -rIl` in `.next/static`: canary 0, each key name 0, `googleapis.com/youtube` 0, `sk-` pattern 0 |
| 4. AI answers validated, one retry, clear error | PASS | `phase4-library` "invalid AI answers" passes (`ai=2`, then a blank card) |
| 5. 375×812: no horizontal scroll, tap targets ≥44 px | PASS | `VERIFIER_SCREENSHOTS=… npx playwright test tests/verifier/phase4-library.spec.ts` gives `3 passed`. 7 screens in `verification/phase-4/verifier-library-*.png`. The fix changed no UI |
| 6. Full instructions never stored | **FAIL** | Same evidence as "No stored record" above: a chapter list is a step outline, and it is cached whole |
| 7. Call budgets; identical repeat makes 0 calls | PASS | See the call-budget row |
| Auth on pages and routes | PASS | Spec: every `/api/library*` method gives 401, `/library` gives 307, a forged cookie gives 401 |
| Migration 0005 purges old cached text | PASS | `DELETE FROM "api_cache" WHERE "service" IN ('fetcher', 'youtube');` |
| Regressions (phases 0–3) | PASS | All earlier tests are among the 450 passing tests and 51 e2e passes |

## Builder's stated gaps and deviations
- AI reads only the filtered lines, not the page text: acceptable. It serves §3.6, and the "becomes a card" items still hold.
- Ingredients written only in sentences give a blank card: acceptable. The plan says a failed extraction opens a blank editable card.
- Descriptions are no longer read or stored: acceptable.
- "Not airtight: a short step with no article or known verb can pass": not acceptable. It is not limited to odd tables. It happens in ordinary YouTube descriptions (chapter timestamps, terse steps after the list); see fix items 1 and 2.
- Cards are "partial more often": partly acceptable. One very common ingredient line ends the list early; see fix item 3.

## Fix list
1. **Chapter timestamps are read as amounts, so chapter titles (a step outline) are stored.** Reproduce: `npx vitest run tests/verifier/phase4-fix1.test.ts -t "chapter"` (3 tests). `0:20 Pile aromatics on noodles` and `02:30 Fry aromatics in oil` are kept, because `AMOUNT` matches the leading `0`/`02`. Fix in `ingredient-text.ts`: drop any line starting with a timestamp (`^\(?\d{1,2}:\d{2}(?::\d{2})?\)?\s`), and treat a short "Chapters"/"Timestamps" line as a section that is skipped. Passing: all 3 tests pass, and the live Data API test's `description` no longer contains `Pour hot oil over aromatics`.
2. **A terse step right after an ingredient list is kept as a bare name.** Reproduce: `-t "terse unnumbered"`. In `Ingredients:` + 6 amount lines + `Sizzle garlic in oil`, the step line is kept. Fix: inside a list where the lines have amounts, keep a bare line with no amount only if it doesn't contain a preposition used in steps (`in|into|onto|on|over|with|from|off|till|through`) other than in `to taste` / `for serving|garnish` / `of`. Or keep a bare line only when the line after it is also an ingredient line. Passing: the test passes, and the builder's `tests/unit/instructions.test.ts` and all `phase4-library` tests still pass.
3. **One ordinary ingredient line ends the list and loses what follows.** Reproduce: `-t "keeps every ingredient line"`. `Salt and freshly ground black pepper, to taste` (8 words) is refused by the 7-word bare-name limit. The list then closes, so `Fresh basil, to serve` is lost too and the card is marked partial. Fix: allow bare names of up to about 12 words when they have no sentence punctuation or step words, and don't end the list on a refused line that doesn't read as prose or a direction. Passing: the test passes (all 10 ingredients kept, no step text), with items 1–2 still passing.
