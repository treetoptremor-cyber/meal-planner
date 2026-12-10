VERDICT: PASS

I rechecked phase 5 after fix round 3, at commit `ff9a487`, in a fresh clone in a temp folder. "Clean env" means `env -i PATH HOME TMPDIR MOCK_EXTERNAL=1` under `sandbox-exec` with outbound network blocked. The network probe gave `000 curl_exit=7`. My new test file is `tests/verifier/phase5-fix3.test.ts` (52 tests), committed as `21be906 verify phase-5: PASS`. Run against the round-2 commit `656283f`, the same file gives `26 failed | 26 passed`, so it catches the old holes. This round changed no screen (only `match.ts` and `safe-foods.ts`), so there are no new screenshots.

## Done when (Phase 5) and the round-2 fix list
| Item | PASS/FAIL | Evidence |
|---|---|---|
| Fresh clone: `npm ci`, typecheck, lint, test, e2e (clean env, offline) | PASS | `NPMCI_EXIT=0`; `TC=0`; `LINT=0`; `TEST=0`, `Tests 1595 passed (1595)`; `E2E=0`, `57 passed`. With my new file: `Tests 1647 passed (1647)`, and typecheck and lint still exit 0 |
| Fix 1: clearing fails closed | PASS | All of `phase5-fix2.test.ts` passes (83 failed last round). Probe: an unknown word ("zorbl") before each exception that clears a word blocked on its own, for all 17 built-in rules, in 10 forms (and, or, n, &, +, /, -, —, glued, "fresh zorbl"): `checked >5000`, `leaks: []` |
| Fix 1: a listed food stays blocked beside every exception | PASS | 7,099,296 wordings (every listed term and alias × every exception × 12 forms, all 17 rules): no leaks. The only allowed cases are terms that are part of the exception itself ("almond milk latte", "corn tortilla wrap"). The committed test covers the 4 meat rules: `monotone … ✓ pork-free / beef-free / red-meat-free / vegetarian` |
| Fix 2: long dash | PASS | `hot—dog`, `beef—meatballs`, `pork—free sausage` are blocked; `beef — pork meatballs` splits and is blocked; the `long dash` tests in fix2 pass |
| Fix 3: plain animal names | PASS | `plain names` tests in fix2 pass (66 failed last round). Also blocked: `Boar ragu`, `picanha`, `osso buco`, `deer stew`, `yak stew`, `camel burger`. Still allowed: `cow's milk`, `yak butter`, `camel milk` |
| New code: slashes, "w/", "free" labels, "vegan X" | PASS | Blocked: `cow/chicken meatballs` (beef), `boar/beef meatballs`, `chicken w/ boar`, `beef meatballs and/or pork sausage`, `not pork free sausages`, `non pork-free sausage`, `vegan pork and chicken`, `vegan bacon chicken`, `regular and dairy free cheese`, `whole and coconut milk`, `egg and rice noodles` (wheat) |
| ≥7 library dinners: 0 AI calls; empty library: 1 call (2 with a retry); first two swaps: 0 calls; 50 randomized plans (peanut, shellfish, vegetarian, with pesto, fish sauce, Worcestershire, ghee); use-by by Wednesday; lunch switching; week 2 Monday; pantry items not on the list; locks survive a re-plan | PASS | `phase5-planner.test.ts` and `tests/unit/plan.test.ts` all pass (part of the 1595), including `50 randomized plans with hostile AI answers and hostile library cards ✓` |

## Global invariants
| Item | PASS/FAIL | Evidence |
|---|---|---|
| 1. typecheck, lint, test, e2e offline with no keys | PASS | See row 1 |
| 2. No meal breaking a hard rule reaches the UI | PASS | The rows above, plus the hostile-AI tests. Spot check of the hidden ingredients from the role file: pesto (peanut), fish sauce and Worcestershire (fish, vegetarian), ghee (milk), tahini (sesame) are all blocked |
| 3. No secret in the browser | PASS | Build with canary `VERIFCANARY_p5f3` in every env var: `build=0`. In `.next/static`: `VERIFCANARY:0`, every key name `:0`, `api.openai.com:0`, `api.nal.usda.gov:0` |
| 4. AI answers validated, one retry, clear error | PASS | `phase5-planner` retry tests pass |
| 5. 375×812: no sideways scroll, tap targets ≥44 px | PASS | `phase5-week.spec.ts` and `phase5-fix1.spec.ts` pass. No screen changed this round. Earlier screenshots are in `verification/phase-5/` |
| 6. Full instructions never stored | PASS | `phase5-planner` invariant 6 test passes |
| 7. Call budgets; an identical repeat makes 0 calls | PASS | Repeat test `{ai:0, nutrition:0}`; planner budget tests pass |
| Auth | PASS | `phase5-week.spec.ts:47 no session: the home page and every plan route and method are blocked ✓` |
| smoke:live | PASS | `Skipped: database, ai, nutrition, storage, youtube, fetcher` / `Ran: 0, failed: 0` |
| Regressions (phases 0–4) | PASS | All earlier verifier and builder tests are among the 1647 passes and the 57 e2e passes |

## Builder's deviations and limits: my judgement
| Item | PASS/FAIL | Evidence |
|---|---|---|
| New animal names kept in `ALSO_KNOWN`, not in a new list layer (they don't show in the review list; removing "pork" removes them too) | PASS | This uses the same alias mechanism accepted since round 1. Saved rules get the names at once (fix2 end-to-end tests pass). Removing the parent food matches what the user asked for |
| New over-blocks ("spaghetti and beef meatballs", "buffalo chicken meatballs", "roasted pigeon peas", …) | PASS | These err toward safety and don't break any Done-when test (planner tests pass) |
| Remaining limit: foods the lists don't name | PASS, under §8 | The matching mechanism has no leak I could find (rows above). What still gets through is only words missing from the lists: rare animal names (for vegetarian: `water buffalo curry`, `horse stew`, `rooster curry`, `bear stew`; for no red meat: `llama`, `wapiti`) and dish names that often hide an ingredient (`bolognese`, `pho`, `pozole` for vegetarian; `maafe` for peanut; `gomadare` for sesame). The plan accepts this in §8 ("only as good as the term lists"), and these meals carry "always check labels". The ingredient lines are checked too, so a bolognese listing beef mince is still blocked. Another round of adding names would never finish, so this is not a defect. The user may still want to add these names to the lists. |

No fix items.
