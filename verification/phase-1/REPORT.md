VERDICT: PASS

Phase 1 (Household and onboarding) was verified on 2026-12-09 against commit `494e229` from a fresh clone in a temp folder. "Clean env" means `env -i PATH HOME TMPDIR MOCK_EXTERNAL=1`, so every API key, password and secret is unset. My tests, screenshots and this verdict are committed as `205bb3f verify phase-1: PASS`.

Verifier tests added:
- `tests/verifier/phase1-household.test.ts`: 31 unit tests covering term lists, adversarial AI answers, call budgets and household invariants.
- `tests/verifier/phase1-household.spec.ts`: 5 Playwright tests covering the wizard and Profile at 375×812, persistence, deletion, adversarial API input and auth.

## Done when (Phase 1)

| Item | PASS/FAIL | Evidence |
|---|---|---|
| Fresh clone: `npm ci`, then typecheck, lint, test and e2e in a clean env | PASS | `npm ci` -> `NPMCI_EXIT=0`. Builder suite: `typecheck exit=0`, `lint exit=0`, `test exit=0` (`Tests 151 passed (151)`), `e2e exit=0` (`17 passed (12.7s)`). With verifier tests added: `Tests 182 passed (182)`, e2e `22 passed (11.7s)`. |
| The wizard can be completed at phone size | PASS | Spec `wizard: two new people, rules, tastes, kitchen, at phone size` passes in the full suite and again alone on a fresh DB (`5 passed (7.9s)`). Viewport is asserted as {375, 812}. The run ends on "Cooking for … Vera, Wes." with `onboarded: true`. |
| Every value survives a reload and can be edited afterwards | PASS | Spec `profile: values survive a reload…`: after a reload, Profile shows every wizard value (name, eating style, dislikes, cuisines, other cuisines, kcal, fiber, units, both cook limits, equipment, other equipment, leftovers default, and an added term). It then edits each kind of value (rename, remove a term, add a kiwi allergy, clear targets, toggle a cuisine, units, cook limit, equipment, lunches). After a second reload all the edits are shown, and `/api/household` returns `macroTargets {kcal:2000}` and kiwi as `kind: allergy`. |
| A "sesame" rule produces terms that include tahini | PASS | Unit tests: "sesame", "Allergic to sesame seeds", "severe sesame allergy", "SESAME!" and "sesame-free" all block tahini with ai count 0. "sesame" also blocks sesame oil, hummus and halva. The e2e check on `/api/household` finds `tahini` in Vera's sesame terms. |
| Deleting a person removes their rules from future plans | PASS | Unit: after `removePerson(b)`, `hardRulesForEaters(people,[a,b])` returns `["sesame"]`, and re-adding a person with the same name does not bring the old rules back. E2E: removing Wes in two taps, then a reload, leaves no `durian` anywhere in `/api/household` and exactly 1 primary. |
| 3 people with 6 rules make 1 AI call; a person whose rules are cached makes 0 | PASS | Mock counter: 3 people with 6 distinct rules of mixed kinds and typed variants -> `pendingSuggestions 6`, `callCounters.ai.count() == 1`, and the single prompt has 6 labels. After the original holder is deleted, a new person with "Sesame seeds, PEANUTS, Cilantro, vegan" -> `0` calls, using the cached AI terms. Cached and new rules mixed -> 1 call asking only for `["celery","mustard"]`. 5 concurrent expansions -> 1 call. Repeats -> 0. Rule-term cache rows have `expiresAt === null`. |
| Build list: people (add, remove, rename, exactly one primary), rules, preferences, targets, units, cook limits, equipment, leftovers default; starter lists for the 9 allergens and diets; AI suggestions the user can review and edit | PASS | Exactly one primary holds through add, reassign and delete, and deleting the last person is refused (`/at least one person/`). `isPrimary:false` is rejected. A typed food can't be removed from its own rule, and a rule can't be emptied. Starter lists include vegetarian -> fish sauce, worcestershire, pesto, gelatin; vegan -> ghee, honey, mayonnaise; dairy -> ghee, pesto; fish -> fish sauce, worcestershire, dashi; shellfish -> oyster sauce, shrimp paste; peanuts -> satay; nuts -> pesto; gluten free -> worcestershire, soy sauce, barley; no pork -> lard, prosciutto. |

## Global invariants (those that apply in Phase 1)

| Item | PASS/FAIL | Evidence |
|---|---|---|
| 1. Checks pass with no network and no keys | PASS | Ran under `sandbox-exec` with outbound traffic denied except localhost; a `curl https://example.com` probe got `000`, exit 7. Clean env: `typecheck exit=0`, `lint exit=0`, `test exit=0` (`Test Files 10 passed`, `Tests 182 passed`), `e2e exit=0` (`22 passed`). |
| 2. No hard-rule-breaking meal reaches the UI | PASS | No meals exist yet. Adversarial AI answers can only widen a rule. An answer with label `"SESAME "`, junk terms (`""`, `"x"`, `"42"`, `"!!!"`, a 500-character string) and an unrequested `peanut` label keeps every built-in term. Junk is dropped and terms are capped at 60 characters. No peanut rule appears. 2000 suggested terms are capped at 400 per rule and tahini is kept. |
| 3. No secret reaches the browser | PASS | `npm run build` with `VERIFCANARY` values in all 9 secret and env vars -> `build exit=0`. `grep -rIl VERIFCANARY .next/static` -> `0`. The grep for key names and `sk-…` patterns -> `0`. |
| 4. AI validation: one retry, then a clear error, no crash | PASS | Mock answers of `null`, a string, wrongly typed terms, and an answer missing the requested label each -> `AiError` with "…try again", ai count `2`, `api_cache` empty, and tahini still blocked. Bad API input returns 4xx JSON, never 500: 22 cases, including non-JSON input, ids `abc`, `-1` and `99999999999` (400), a missing id (404), negative or string macros, cook minutes of 4 or 10000, `units:"imperial"`, and a `__proto__` key. |
| 5. 375×812: no horizontal scroll, tap targets ≥ 44 px | PASS | Every screen checked visible `a, button, input, select, textarea, [role=button]` for no overflow and at least 44×44 px; all passed. Screenshots (inspected): `verification/phase-1/verifier-wizard-1-people.png`, `verifier-wizard-2-rules.png`, `verifier-wizard-3-review.png`, `verifier-wizard-4-tastes.png`, `verifier-wizard-5-kitchen.png`, `verifier-home-after-setup.png`, `verifier-home.png`, `verifier-profile.png`, `verifier-profile-person.png`. |
| 6. Instructions never stored | PASS | Phase 1 stores no recipe content; the new tables are `people` and `settings` only. The phase-0 tests for this still pass. |
| 7. Call budgets; an identical repeat makes 0 calls | PASS | See the 1-call and 0-call rows above. A repeat expansion makes `0` calls, and concurrent expansions share 1 call. |
| Auth on the new pages and routes | PASS | Without a session, all 7 new API paths × GET/POST/PUT/PATCH/DELETE -> `401`, with no household data in the body. `/onboarding`, `/onboarding?step=3` and `/profile`, with and without RSC/prefetch headers -> `307`. |

## Regressions
The full suite passes together from a fresh clone, including the phase-0 builder and verifier tests: unit `182 passed`, e2e `22 passed`. This includes `tests/verifier/phase0-auth.spec.ts` and `phase0-cache-budgets.test.ts`.
