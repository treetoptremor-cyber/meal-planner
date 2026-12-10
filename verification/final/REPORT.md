VERDICT: PASS

Final acceptance (§5) was run from a fresh clone of `d1c4c03` in `/private/tmp/claude-501/s/423284280821/scratchpad/clone`. It used an empty in-memory PGlite database at 375×812 with all services mocked. Every command ran under `sandbox-exec`, which denies outbound network except localhost, and `env -i PATH HOME TMPDIR MOCK_EXTERNAL=1`. Network probe: `000 curl_exit=7`. Key vars in env: `0`. No app code was changed. The new test is `tests/verifier/final-acceptance.journey.ts` (config `tests/verifier/final-journey.config.ts`). It is committed with the screenshots as `f0ddfc4 verify final acceptance: PASS`.

## Fresh clone and global checks
| Item | PASS/FAIL | Evidence |
|---|---|---|
| `npm ci` | PASS | `ci exit 0` |
| typecheck / lint | PASS | `TC=0`, `LINT=0` |
| Unit tests | PASS | `Test Files 33 passed (33)`, `Tests 1822 passed (1822)` |
| e2e (all specs, phone viewport) | PASS | `E2E=0`, `76 passed (50.1s)` |
| Builder journey, phase-8 verifier journeys | PASS | `npm run e2e:journey`: `BJ=0 1 passed`. `phase8-journey.config.ts`: `P8=0 2 passed` |
| Final journey (§5) | PASS | `npx playwright test --config tests/verifier/final-journey.config.ts`: `J=0`, `✓ §5 final acceptance journey (mocked, phone size) (4.6s)`, `1 passed` |
| Inv. 2: hard rules in UI | PASS | Every step asserts that the page text and all 14 meals' titles and ingredients don't match `sesame\|tahin\|za'atar\|hummus\|halva\|gomasio\|benne`. Adversarial sneak-in unit tests (pesto, fish sauce, Worcestershire, ghee, tahini) are in the 1822 passed |
| Inv. 3: no secrets in client | PASS | Built with canary values for all 6 secrets: `BUILD=0`. `canary in static: 0`. `canary anywhere in .next excl cache: 0`. `OPENAI_API_KEY=0 FDC_API_KEY=0 YOUTUBE_API_KEY=0 BLOB_READ_WRITE_TOKEN=0 APP_PASSWORD=0 SESSION_SECRET=0 DATABASE_URL=0 api.openai.com=0 api.nal.usda.gov=0`. Journey HTML contains no test password or session secret |
| Auth on every route | PASS | `next start` with no cookie and with a forged cookie, 5 methods each: `routes=41 (excl 3 auth) requests=380 unexpected=0`, giving `310× 401`, `70× 307` (pages → /login) |
| Inv. 4, 6, 7: AI validation, no instructions, call budgets | PASS | Covered by the unit suite (1822 passed), which includes the budget tests that use mock call counters and the "repeat = 0 calls" tests |
| Inv. 5: 375×812 layout | PASS | At every step: `scrollWidth - innerWidth ≤ 0` and no visible tap target under 44 px. Both asserted, both passed |
| `npm run build` | PASS | `BUILD=0`, offline |

## §5 journey steps (screenshots in `verification/final/`)
| Step | PASS/FAIL | Evidence |
|---|---|---|
| 1. Onboard 2 people, one with a sesame allergy | PASS | `/api/household`: people `[Alex, Sam]`, exactly 1 primary. Sam's sesame terms include `tahini`; Alex has no rules. Survives reload. `01-onboarded.png` |
| 2. Pantry from a photo and a typed list | PASS | Pantry is empty before the photo review is confirmed. After that, the typed list adds exactly 5 items (carrot, spinach, turkey, rice, cumin). `02a-photo-review.png`, `02b-pantry.png` |
| 3. Add 3 library links | PASS | 3 cards, each linking back to its source URL. `03-library.png` |
| 4. Generate a week | PASS | 14 meals. Every idea is labelled `library` or `ai`. Library meals link to the added URLs. First-week Monday lunch is `idea`. No sesame. `04-week.png` |
| 5. Swap a dinner, switch a lunch off leftovers, take a person off a dinner | PASS | Thursday dinner title changes (4 servings). Friday lunch becomes `idea`, Thursday dinner drops to 2 servings, and the shopping list changes. Taking Alex off Saturday dinner drops servings by 1 and removes Alex from its eaters. `05-changes.png` |
| 6. Shopping list, check off 3 | PASS | 3 checked. Pantry +3 items, each with grams or qty > 0. `06-shopping.png` |
| 7. Mark 2 meals cooked, pantry updated | PASS | Monday and Tuesday dinners: the pantry preview shows, it changes after confirming, and no qty goes below 0. `07a-cook-preview.png`, `07b-cooked.png` |
| 8. Day view shows macros | PASS | `total-kcal` shows `596 kcal`. Entry totals include protein. `08-day-macros.png` |
| 9. Quick-log a snack | PASS | "a banana" appears; 2 entries. Each day total equals the sum of entries (within 0.1), and kcal goes up. `09-snack.png` |
| 10. Undo one cooked meal | PASS | The pantry snapshot exactly equals its state before Tuesday was cooked. Monday stays "Cooked". The diary drops Tuesday's dinner log and keeps the snack. No page errors. `10-undone.png` |

## Live smoke
Skipped: no live API keys (`OPENAI_API_KEY`, `FDC_API_KEY`, `YOUTUBE_API_KEY`, `BLOB_READ_WRITE_TOKEN`) are set in the environment. The live run of the journey with `npm run smoke:live` and real photos waits on `USER_TODO.md`.
