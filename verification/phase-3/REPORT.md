VERDICT: PASS

Phase 3 (Nutrition engine) was checked on 2026-12-10 against commit `5c5d435`, using a fresh clone in a temp folder. "Clean env" means `env -i PATH HOME TMPDIR MOCK_EXTERNAL=1` run under `sandbox-exec` with outbound network denied (probe: `curl https://example.com` -> `000 curl_exit=7`). My tests and screenshots are committed as `c5ef42c verify phase-3: PASS`.

New verifier tests:
- `tests/verifier/phase3-nutrition.test.ts`: 17 unit tests. Expected macros are worked out by hand from the fixture table. Covers batch sizes (via a spy), Foundation energy IDs, unmatched handling and adversarial AI answers.
- `tests/verifier/phase3-nutrition.spec.ts`: 3 Playwright tests covering auth on the foods routes, the Foods screen at 375×812, and API input checks.

## Done when (Phase 3)

| Item | PASS/FAIL | Evidence |
|---|---|---|
| Fresh clone: `npm ci`, then typecheck, lint, test and e2e in the clean env | PASS | `NPMCI_EXIT=0`. Builder plus earlier verifier tests: `typecheck exit=0`, `lint exit=0`, `Tests 302 passed (302)`, `e2e exit=0 43 passed (25.4s)`. With the new tests: `Tests 319 passed (319)`, `46 passed (22.2s)` |
| Computed macros are within 1% of the fixture FDC values | PASS | New test: 200 g chicken breast (Foundation), 8 oz salmon, 2 cups rice (AI says 370 g) and 1 kg potatoes. All 5 macros match the hand-worked sums (kcal = 212 + 471.74 + 1350.5 + 770) within 1%. `complete:true`, 1 AI call. The builder's "match the fixture FDC values" test also passes |
| The cache stops repeat lookups; 25 uncached ingredients -> one search each, details in 2 batches | PASS | New test, with 25 names plus duplicate spellings ("Carrot ", "CARROTS", "Egg", "Onion"): `[ai,search,foods]=[0,25,2]`, transport spy `search` called 25 times, `foods` batch sizes `[20,5]`. The repeat with re-spelled names -> `[0,0,0]`. AI path -> `[1,25,2]`. A later recipe with 10 old and 2 new ingredients -> `[1,2,1]`, and the AI prompt lists only `["banana","apples"]`. 5 identical requests at once -> `[1,25,2]`. A no-match repeat -> `[0,0,0]` |
| Energy is found for Foundation foods that use another nutrient ID | PASS | New test with a fake live FDC: Foundation foods with energy only as 2047, only as 2048, or only as kJ 1062 are all matched, and kcal = 350 + 185 + 3138/4.184 within 1%. Foundation is chosen over a Survey food in the same results. Builder tests also pass |
| Ingredients with no match are flagged, never counted as zero | PASS | New test: a Foundation food with no energy value and a food with no results -> `no_match`, `unmatched:["walnut oil","yuzu kosho"]`, `complete:false`, kcal = 41 (carrots only). Unmatched only -> all totals `null`. "Nothing fits" -> `no_match`, kcal `null`. UI (spec): "Dragon fruit powder" shows "No match · left out of macros" and no "0 kcal"; the API gives `fdcId:null, per100g:null`. Screenshot `verification/phase-3/verifier-foods-list.png` |
| A screen to see and correct a match | PASS | Spec at 375×812: look up 4 pantry foods, then search "banana" -> "Banana, raw", pick it -> "Checked by you". The broccoli search "zzqx unobtainium" -> "No foods found…", then "Nothing fits" -> moves to "Needs a match". Both survive a reload. Screenshots `verification/phase-3/verifier-foods-{before-lookup,list,editor,search-results,no-results,after-corrections}.png` |

## Global invariants

| Item | PASS/FAIL | Evidence |
|---|---|---|
| 1. typecheck, lint, test and e2e pass with no network and no keys | PASS | Clean env: all four exit 0, `319 passed` and `46 passed` |
| 2. No hard-rule-breaking meal reaches the UI | PASS | No meals exist yet. Earlier adversarial hard-rule and pantry tests are still in the passing suite |
| 3. No secret reaches the browser | PASS | `npm run build` with `VERIFCANARY_p3z` in all 8 secret/env vars -> `build exit=0`. `grep -rIl VERIFCANARY .next/static` -> 0 files. Every key name -> 0, `api.nal.usda.gov` -> 0, `sk-[A-Za-z0-9]{20}` -> 0 |
| 4. AI answers are validated: one retry, then a clear error, no crash | PASS | 7 new adversarial `ingredient-match` answers: negative, zero, string or 1e12 grams; a blank query; a wrong index; a non-object. Each -> `AiError`, `[ai,search,foods]=[2,0,0]`, `ai_calls.success=[false,false]`, `ingredient_foods` empty. A hostile query (`" OR description:* AND (+carrots) <script>`) reaches FDC with none of `"*()+<>:` |
| 5. At 375×812: no horizontal scroll, tap targets ≥44 px | PASS | The `phoneLayout` check passes on 6 Foods screens (overflow ≤0, no targets under 44 px). See the screenshots above |
| 6. Full instructions are never stored | PASS | `ingredient_foods` holds only the name, search, FDC id, description and per-100 g values. No new text fields from outside |
| 7. Call budgets; an identical repeat makes 0 calls | PASS | See the cache row: repeats -> `[0,0,0]`, details 20 per request or fewer, and concurrent requests are deduplicated |
| Auth on pages and routes | PASS | Spec: `/api/foods`, `/api/foods/match`, `/api/foods/search`, `/api/foods/1`, `/api/foods/abc` × GET/POST/PUT/PATCH/DELETE -> 401 with no data in the body. `/foods` and `/foods?x=1` (also with RSC) -> 307. A forged cookie -> 401 |
| API input checks | PASS | Spec: 14 bad requests all return 4xx, never 500. They cover a negative, fractional, 2^40 or string fdcId; client-sent nutrients; id 0; an id overflow; an unknown id; an unknown food; a NUL, 101-character or punctuation-only search; an extra field; and a non-JSON body. The stored row is unchanged afterwards |

## Regressions (Phase 0–2)

| Item | PASS/FAIL | Evidence |
|---|---|---|
| Phase 0–2 builder and verifier tests | PASS | Included in `319 passed` and `46 passed` |
