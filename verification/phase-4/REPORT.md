VERDICT: PASS

Phase 4 recheck after fix round 2. I checked commit `89a8235` in a fresh clone in a temp folder. Clean environment: `env -i PATH HOME TMPDIR MOCK_EXTERNAL=1`, run under `sandbox-exec` with outbound network denied (probe gives `000 curl_exit=7`). My new test file is `tests/verifier/phase4-fix2.test.ts` (61 tests, all pass), committed as `e7dbbc6 verify phase-4: PASS`. The builder changed no verifier test: `git diff 1daa241 89a8235 -- tests/verifier` is empty. I regenerated the screenshots and they came out byte-identical to the committed ones, so no new image was committed.

## Done when (Phase 4)

| Item | PASS/FAIL | Evidence |
|---|---|---|
| Fresh clone: `npm ci`, typecheck, lint, test, e2e (clean env, offline) | PASS | `NPMCI_EXIT=0`, `typecheck exit=0`, `lint exit=0`, `test exit=0` with `Tests 548 passed (548)`, `e2e exit=0` with `51 passed`. With `phase4-fix2` added: `Tests 609 passed (609)`, and lint still exits 0 |
| Blog with JSON-LD becomes a correct card | PASS | `npx vitest run tests/verifier/phase4-fix1.test.ts tests/verifier/phase4-library.test.ts` gives `71 passed`. This includes the yield-6 `@graph` fixture with a lying AI |
| Blog without JSON-LD becomes a card through AI extraction | PASS | `phase4-fix1` "keeps every ingredient line" passes: all 10 lines kept, `readProblem null`, `ai=1`. `phase4-fix2` "a 35-line ordinary list is kept whole" gives `lost: []` and `partial false` |
| YouTube fixture becomes a card in both modes | PASS | `phase4-library`: Data API gives `[videos.list,oembed,ai]=[1,0,1]`. oEmbed gives `[0,1]` |
| `file://`, localhost, `169.254.169.254` and a 10 MB page are rejected | PASS | `phase4-library` "refused links" (27 variants) pass. Screenshot shows `Not added: file:///etc/passwd` |
| No stored record contains instruction text | PASS | All 3 round-2 fix items pass (`phase4-fix1` 11/11: chapters, terse steps, long lines). `phase4-fix2`: 3 realistic step sets (terse, verb-led, numbered) under 19 step headings, including none, "How I make it:", "Recipe 👇", "Let's cook!", "Prep:" and "Process", leak 0 steps (57 tests). Step notes are cut and the food is kept ("2 lb potatoes, peel and boil" becomes "2 lb potatoes"). The live Data API transport (fetch stubbed) caches no step. A blog with steps under "How I make it" plus a `<br>` terse list gives `ai=1`, and neither the whole-database dump nor the prompt contains any step. |
| No stored record (continued): what still gets through | PASS | A probe of about 170 lines (my own wording) found only a phrase that reads exactly as a quantity ("Quarter mushrooms", parsed as ¼ mushrooms) and lone words placed inside an ingredient list ("Deglaze"). I don't count these as instruction text: neither gives a cooking method. |
| 5 links = 1 AI call; 3 YouTube = 1 `videos.list`; re-paste = 0 | PASS | `phase4-library` "call budgets" (6 tests): `ai=1`, `foods` batches `[20,5]`, `videos.list=1`, and a repeat leaves every counter at 0. `phase4-fix2`: re-adding a link makes `ai+fetcher+nutrition=0` |
| Failed extraction gives a blank editable card that keeps the link | PASS | `phase4-library.spec.ts` gives `3 passed`. See `verification/phase-4/verifier-library-blank-open.png` |
| Library list: search, filters, edit, delete | PASS | Same spec. See `verification/phase-4/verifier-library-filtered.png`, `-edit.png` and `-after-delete.png` |
| Optional seeding | PASS | No importer was built. The terms note is in `USER_TODO.md` |

## Global invariants

| Item | PASS/FAIL | Evidence |
|---|---|---|
| 1. typecheck, lint, test and e2e pass offline with no keys | PASS | All exit 0 under `sandbox-exec` (see the first table) |
| 2. No hard-rule-breaking meal reaches the UI | PASS | No meals exist yet. The `phase4-library` compound-ingredient test (pesto, fish sauce, Worcestershire, ghee, tahini kept in `source_lines`) passes |
| 3. No secret in the browser | PASS | `npm run build` with canary `VERIFCANARY_p4r2` in all 8 secrets gives `build exit=0`. `grep -rIlE` in `.next/static` finds 0 hits for the canary, for each key name and for `googleapis.com/youtube`. The only `sk-` hit is CSS `mask-type`, a false positive |
| 4. AI answers validated, one retry, clear error | PASS | `phase4-library` "invalid AI answers": `ai=2`, then a blank card |
| 5. 375×812: no horizontal scroll, tap targets ≥44 px | PASS | `VERIFIER_SCREENSHOTS=verification/phase-4 npx playwright test tests/verifier/phase4-library.spec.ts` gives `3 passed`, including the overflow and 44 px checks. 7 screens in `verification/phase-4/verifier-library-*.png` |
| 6. Full instructions never stored | PASS | Same evidence as the "No stored record" rows. Migration `0006` purges old cache entries: `DELETE FROM "api_cache" WHERE "service" IN ('fetcher','youtube') OR "purpose" = 'library-extract';`. `PROMPT_VERSION = "3"` |
| 7. Call budgets; identical repeat makes 0 calls | PASS | See the call-budget row |
| Auth on pages and routes | PASS | e2e "no session": every `/api/library*` method gives 401, `/library` gives 307, a forged cookie gives 401 |
| Regressions (phases 0–3) | PASS | All earlier verifier and builder tests are among the 609 unit passes and 51 e2e passes |

## Builder's stated limits
- **"1 tbsp sizzle garlic", "Wilt", "Quarter mushrooms" can pass.** Acceptable. My probe confirmed these are the only kind of residue: lone words, or phrases that read the same as an ingredient quantity. None of them gives a cooking method, and realistic step lists under 19 heading styles leaked nothing.
- **Ingredients with unlisted words, or in other languages, can be lost, and the card is marked partial.** Acceptable. The plan's fallback is an editable card, and a 35-line ordinary English list lost nothing.
