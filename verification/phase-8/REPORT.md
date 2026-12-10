VERDICT: PASS

Phase 8 passes on recheck. The fix-round-1 change (`5bfec39`, `Symbol.for` tags on `Exact`/`Ordered` in `src/lib/cache/normalize.ts`) fixes the 500 error when links are added after the Library page is opened first. Everything else still passes. 0 fix items.

I checked `5bfec39` in a fresh clone (`/private/tmp/claude-501/s/423284280821/scratchpad/v8r1/repo`). Every command ran under `sandbox-exec` with outbound network denied except localhost, and through `env -i PATH HOME TMPDIR MOCK_EXTERNAL=1`. The network probe gave `000 curl_exit=7`, and `env | grep -ci key` gave `0`. No app code was changed. My work is committed as `6f58ee5 verify phase-8: PASS`. It updates `tests/verifier/phase8-library-first.journey.ts`, which now finds its card by URL and so also passes when run after `phase8-final`, as the builder noted. It also opens /foods, adds a YouTube link and parses pantry text. The commit also refreshes 3 `verification/phase-8/verifier-*.png` screenshots.

## Done when (Phase 8)
| Item | PASS/FAIL | Evidence |
|---|---|---|
| Fresh clone: `npm ci`, typecheck, lint, test, e2e (offline, no keys) | PASS | `NPMCI_EXIT=0`; `TC=0`; `LINT=0`; `Tests 1822 passed (1822)`; `E2E=0 76 passed (53.7s)`, which includes `pages-first.spec.ts ✓`; `e2e:journey BJ=0 1 passed` |
| Fix 1: adding links after the Library page opens first | PASS | `phase8-library-first` alone: `LF=0 1 passed`. Same spec with `8c419cc`'s `normalize.ts` swapped in: `LF_OLD=1`, `Unsupported cache input of type object`, `Expected: 200 Received: 500`. So the test catches the bug and the fix clears it. Manual check on a fresh `next start`: `GET /library 200`, `GET /foods 200`, `POST /api/library 200`, `cards 2 [lemon-chickpea-skillet, youtube…fixtureVid3]`, `unsupported_errors=0` |
| Same pattern elsewhere | PASS | The `globalThis` singletons are the cache, the plan queue, counters, mock AI state and the db. App-class `instanceof` is used only for errors. No page imports the cache's loaders (pages import `*/store` readers only). Builder's unit test with two module copies passes |
| Final acceptance §5 with mocks | PASS | `phase8-journey.config.ts` (both journeys together): `VJ=0`, `phase8-final ✓ (5.0s)`, `phase8-library-first ✓`, `2 passed`. Builder's `e2e:journey`: `1 passed` |
| Loading states, friendly errors with retry, empty states, rate limit | PASS | Unchanged since the last report, which passed these. Covered by `npm run e2e` (76 passed) and `phase8-security.test.ts` (in the 1822 unit tests). Empty state: `verification/phase-8/verifier-empty-library.png` shows "Your library is empty" |
| Security: auth on every route | PASS | HTTP with no cookie and with a forged cookie, 5 methods per route: `routes=33 requests=330 non401_excl_login=0`. The 7 pages and `/nonexistent` return `307 → /login` |
| Security: fetcher blocking, upload limits | PASS | The `phase8-security.test.ts` hostile-URL and upload tests pass in the 1822 |
| Security: no secrets in client code | PASS | Built with `VERCEL=1` and canary values for every key: `BUILD=0`. `static VERIFCANARY: 0`; `anywhere excl cache: 0`; every key name, `api.openai.com` and `api.nal.usda.gov` are 0 in `.next/static`. The only `sk-` hit is `mask-type` |
| `npm run build` succeeds | PASS | `BUILD=0`, offline |
| README | PASS | Unchanged and passed last round |

## Global invariants
| Item | PASS/FAIL | Evidence |
|---|---|---|
| 1. Offline, no keys | PASS | See row 1 |
| 2. Hard rules | PASS | The sesame sneak-in tests (tahini, za'atar, hummus and so on) and the phase 5 tests (50 random plans with pesto, fish sauce, Worcestershire, ghee) pass in the 1822. The journey UI shows no sesame |
| 3. No secrets in the browser | PASS | See the secrets row |
| 4. AI validation, retry, clear error | PASS | Earlier phases' tests pass |
| 5. 375×812 layout | PASS | `phase8-final` checks `scrollWidth - innerWidth ≤ 0` and that no tap target is under 44 px on every screen: passed. `verification/phase-8/verifier-journey-01..10*.png` |
| 6. No recipe instructions stored | PASS | Earlier phases' tests pass |
| 7. Call budgets | PASS | Budget tests pass in the 1822 |
| Regressions (phases 0–7) | PASS | 1822 unit tests and 76 e2e tests pass |
