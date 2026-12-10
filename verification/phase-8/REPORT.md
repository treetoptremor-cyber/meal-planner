VERDICT: FAIL

Phase 8 fails. In a production build, opening the Library page first on a fresh server breaks adding recipe links: every add returns a 500 error until the server restarts. Everything else passes, including the full §5 journey, the security pass and `npm run build`. There is 1 fix item.

I checked commit `8c419cc` in a fresh clone in the scratchpad. All commands ran with `env -i PATH HOME TMPDIR MOCK_EXTERNAL=1` under `sandbox-exec`, with outbound network blocked except localhost (probe: `000 curl_exit=7`). No app code was changed. My tests and screenshots are committed as `37e6f0b verify phase-8: FAIL`:
- `tests/verifier/phase8-security.test.ts` (53 tests)
- `tests/verifier/phase8-final.journey.ts`
- `tests/verifier/phase8-library-first.journey.ts`
- `tests/verifier/phase8-journey.config.ts`
- `verification/phase-8/verifier-*.png`

## Done when (Phase 8)
| Item | PASS/FAIL | Evidence |
|---|---|---|
| Fresh clone: `npm ci`, typecheck, lint, test, e2e (offline, no keys) | PASS | `NPMCI_EXIT=0`; `TC=0`; `LINT=0`; `Tests 1768 passed`; `e2e 75 passed`; `e2e:journey 1 passed`. With my files added: `Tests 1821 passed (1821)`, TC=0, LINT=0 |
| Final acceptance §5 with mocks | FAIL | The builder's journey and my stricter journey (`phase8-final`) both pass: `1 passed (10.0s)`. They cover 2 people (sesame terms include tahini); pantry from a photo and from 5 typed items; 3 cards with source links; 14 slots with no sesame anywhere; a swap; Friday lunch switched off leftovers (Thursday dinner servings 4→2); Alex taken off Saturday dinner (servings 4→3, amounts scaled); 3 items checked off and added to the pantry; 2 dinners cooked with suggested deductions; the diary shows kcal and protein; a banana quick-logged; undo puts the pantry back exactly as it was. **But** the same journey fails if the Library page is opened before links are added (see fix 1). `phase8-library-first`: `Expected: 200 Received: 500`. Server log: `API error: TypeError: Unsupported cache input of type object at fetchPage` |
| Loading states for every AI call, with progress during planning | PASS | My journey holds each AI request (pantry photo, library, plan, quick log). The spinner and status are visible each time: `verifier-loading-*.png`. The builder's e2e checks "Step 2 of 5" and the progress bar. The server streams ≥3 step lines |
| Friendly errors with a retry button | PASS | Each of the 4 AI actions gets a 502 first: an alert appears, "Try again" re-sends, and it then succeeds (`calls=2` each) |
| Empty states | PASS | `verifier-empty-pantry.png`, `verifier-empty-library.png`. The builder's e2e covers "No cards match.", the 404 page and "Load again" |
| Basic rate limit on AI routes | PASS | 10 concurrent parses with a limit of 3: exactly 3 return 200, 7 return 429 with Retry-After, and `ai=3`. With the limit used up, rules/expand, swap and library each return 429, replan streams `{type:error,status:429}`, and `ai=0`. Login over HTTP: 10 wrong passwords lead to `error=wait`, and the right password is then refused too |
| Security: auth on every route | PASS | HTTP with no cookie and with a forged cookie: `routes=33 requests=330 non-401(excluding login)=0`. All 7 pages and `/nonexistent` redirect 307 to /login. `/%2e%2e/api/status` and `/login/../api/status` return 401. Calling each handler directly with 8 bad tokens (forged, tampered expiry, expired, old password) gives 401 for all of them, with 0 external calls |
| Security: fetcher address blocking | PASS | 36 hostile URLs refused (file:, `127.1`, `0x7f000001`, `017700000001`, `[::ffff:127.0.0.1]`, `[64:ff9b::7f00:1]`, `169.254.169.254`, `.internal`, credentials). Redirects to metadata, file: and a name resolving to 10.x are refused (`reason: blocked`). DNS answers that resolve to private addresses, or mix public and private, are refused at connect. The library route saves no card for them: `fetcher+ai=0` |
| Security: no secrets in client code | PASS | Built with `VERCEL=1` and canary values for every key: `BUILD=0`. In `.next/static`: `VERIFCANARY:0`, and 0 for every key name, `api.openai.com` and `api.nal.usda.gov`. The single `sk-` hit is `mask-type` in the CSS. No canary anywhere in `.next` (excluding the cache) |
| Security: upload type and size limits | PASS | Over HTTP: SVG named `.png` gives 400; 6 MB gives 413; 7 photos give 400; 300 KB of JSON gives 413. Unit tests: HTML labelled as JPEG, PDF, an empty file, a truncated PNG signature and HEIC each give 400 with `ai=0`; two files over 4 MB together give 413. Real PNG bytes are accepted whatever type the browser claims |
| `npm run build` succeeds | PASS | `BUILD=0`, offline, with an empty environment and canary values |
| README covering setup, env vars and going live | PASS | `README.md` has Setup, an Environment variables table, and Going live (Vercel) |

## Global invariants
| Item | PASS/FAIL | Evidence |
|---|---|---|
| 1. Offline, no keys | PASS | See row 1 |
| 2. Hard rules | PASS | Sesame allergy against a mock AI that sneaks in tahini, sesame oil, za'atar, hummus, halva, gomasio, furikake, benne seeds, baba ghanoush and "Tahina sauce": the plan JSON matches none of them, with `ai≤2`. The phase 5 tests with 50 random plans (pesto, fish sauce, Worcestershire, ghee) still pass. The journey UI and JSON show no sesame or tahini |
| 3. No secrets in the browser | PASS | See the secrets row. The page HTML during the journey contains no password or secret |
| 4. AI validation, retry, clear error | PASS | Earlier phases' tests still pass. The builder's progress test returns a 502 error line on an invalid answer and saves nothing |
| 5. 375×812 layout | PASS | No horizontal overflow and no tap target under 44 px on 12 screens (`verification/phase-8/verifier-journey-01..10`, `verifier-empty-pantry.png`) |
| 6. No recipe instructions stored | PASS | Earlier phases' tests still pass |
| 7. Call budgets | PASS | Earlier phases' budget tests still pass. Rate-limited, refused and cached requests make 0 calls (see above) |
| Regressions (phases 0–7) | PASS | 1821 unit tests and 75 e2e tests pass |

## Fix list
1. **Adding recipe links returns 500 in production if the Library page was opened first.**
   - **Cause:** `getCache()` keeps one `Cache` instance on `globalThis` (`src/lib/cache/index.ts:215`). In a `next build`, the page-rendering code and the API routes each get their own copy of `src/lib/cache/normalize.ts`. When the Library page creates the cache first, `canonicalize` later checks `value instanceof Exact` against the page copy's class. The `exact(url.href)` passed in by `fetchPage` is from the API copy, so the check fails and it throws `Unsupported cache input of type object`.
   - **What it breaks:** every later link add (fetcher, YouTube, extraction) until the server restarts. `ordered()` in `pantry/parse.ts` goes through the same check.
   - **Reproduce:** `npx playwright test --config tests/verifier/phase8-journey.config.ts phase8-library-first`. Or by hand: `next start` on a fresh server, log in, GET `/library`, then POST `/api/library` with `{"links":"https://recipes.example.com/lemon-chickpea-skillet"}`. The response is `{"error":"Something went wrong. Please try again."} [500]`. Without the GET it returns 200.
   - **Passing looks like:** that spec passes (200, then 1 card shown). Possible fixes:
     - mark `Exact` and `Ordered` with something that works across module copies, such as `Symbol.for(...)` or a plain tagged object, instead of `instanceof`;
     - or keep only state that doesn't depend on a class on `globalThis`.

     A test should cover "page first, then API" against a production build.
