VERDICT: PASS

Phase 0 (Foundation), verified 2026-12-09 against commit `c86ba71` from a fresh clone in a temp folder. Node v26.10.0, npm 11.19.1. "Clean env" means `env -i PATH HOME TMPDIR MOCK_EXTERNAL=1` (every API key, password and secret unset).

Verifier tests added: `tests/verifier/phase0-cache-budgets.test.ts` (18 tests, adapters + call counters) and `tests/verifier/phase0-auth.spec.ts` (7 Playwright tests, adversarial auth + phone layout).

## Done when (Phase 0)

| Item | PASS/FAIL | Evidence |
|---|---|---|
| Fresh clone, no env vars: `npm i && npm test && npm run e2e` passes | PASS | Clone 1: `npm ci` then clean env: `npm test` -> `Test Files 7 passed (7)`, `Tests 76 passed (76)`; `npm run e2e` -> `4 passed (4.4s)`. Clone 2 with no env vars at all (`env -i PATH HOME TMPDIR`, no MOCK_EXTERNAL): `npm i exit 0`, `Tests 76 passed (76)`, e2e `4 passed (7.0s)`; `git status` clean afterwards. |
| typecheck and lint pass | PASS | Clean env: `npm run typecheck` -> `✓ Types generated successfully`, exit 0; `npm run lint` (`--max-warnings=0`) exit 0. |
| Login rejects a wrong password and accepts the right one | PASS | `phase0-auth.spec.ts`: passwords `wrong`, `""`, a missing field and the right password plus a trailing space all -> 303 `Location: /login?error=password`, no `set-cookie`; a JSON body sets no cookie. The right password via the UI -> "Your week", `/api/status` 200, and `/login` while signed in redirects to `/`. The builder's e2e checks that `mp_session` is httpOnly and SameSite=Lax. |
| Pages and API routes without a session are blocked | PASS | GET/POST/PUT/DELETE/PATCH on `/api/status`, `/api/auth/logout`, `/api/nope`, `/api` -> `401`; `/api/status/` -> `308` and `/API/status` -> `307` (no body leak). Pages `/`, `/profile`, `/pantry`, `/plan`, `/_not-found` and `/login/../` via GET/POST/HEAD -> `307`; `/%2e%2e/api/status` -> `401`. An RSC/prefetch request to `/?_rsc=` is not 200. Forged, expired, empty and wrong-signature cookies -> `401`. curl `--path-as-is` against `next start`: `/_next/static/../../api/status` 401, `/_next/static/%2e%2e/%2e%2e/api/status` 401, `/favicon.ico/../api/status` 401, `/api/auth/login/../../api/status` 401, `/_next/image?...` 307, `/_next/data/x/index.json` 307, `/api/status;login` 401, `/api/status%00` 401. With no APP_PASSWORD or SESSION_SECRET, `npm run dev` shows "Login isn't set up yet" and `/` -> 307 (fails closed). |
| `smoke:live` skips each keyless service and names them | PASS | `env -i PATH HOME npm run smoke:live` -> `SKIP  database: DATABASE_URL not set`, `SKIP  ai: OPENAI_API_KEY not set`, `SKIP  nutrition: FDC_API_KEY not set`, `SKIP  storage: BLOB_READ_WRITE_TOKEN / BLOB_STORE_ID not set`, `SKIP  youtube: YOUTUBE_API_KEY not set`, `SKIP  fetcher: no service keys set`, `Skipped: database, ai, nutrition, storage, youtube, fetcher`, `Ran: 0, failed: 0`, exit 0. With MOCK_EXTERNAL=1, every line reads `SKIP  <name>: MOCK_EXTERNAL=1`. |
| Cache: a repeated call is a hit | PASS | First run of ai + nutrition (search, foods) + fetcher + youtube = 6 counted calls; the identical second run = `0`. The builder's `cache.test.ts` checks hit_count = 1. |
| Cache: "Carrots " and "carrot" share one key | PASS | Via `getAi().generate`: ai count 1. Via `getNutrition().search`: `count("search") == 1`. Lists in a different order -> 1 call. |
| Cache: 5 concurrent identical calls make 1 underlying call | PASS | 5 concurrent `generate` calls -> ai count 1. Nutrition search, getFoods, fetcher and youtube -> 1 each. Concurrent failures are shared (count 2 = one call + one retry), not cached, and the next call retries (count 3). |
| Cache: bumping `prompt_version` misses | PASS | promptVersion "1", then "2" twice -> ai count `2`. |
| Cache: expired entries are refetched | PASS | Injected clock: FDC is still cached at 180 days minus 1 s, and both search and foods are refetched 2 s later. A fetched page is refetched after 30 days plus 1 ms. |
| Build list (repo, Next.js, Drizzle/PGlite/migrations, 5 adapters with mocks and counters, cache, gate, scripts, .env.example, USER_TODO.md) | PASS | Commit `c86ba71 phase-0: ...`. All 6 scripts exist. `drizzle-kit generate` -> `No schema changes, nothing to migrate`. Each adapter has `live.ts` and `mock.ts`; `callCounters` exists. USER_TODO.md has all 8 §6 items. `npm run dev` serves `/login` 200. |

## Global invariants (those that apply in Phase 0)

| Item | PASS/FAIL | Evidence |
|---|---|---|
| 1. Checks pass with no network and no keys | PASS | Run under `sandbox-exec` with all non-localhost outbound traffic denied (a `curl https://example.com` probe -> `000`, exit 7), clean env: typecheck exit 0, lint exit 0, test exit 0 (`Tests 94 passed`, including verifier tests), e2e exit 0 (`11 passed`). |
| 2. No hard-rule-breaking meal reaches the UI | N/A | Phase 0 has no meals, rules or meal UI. |
| 3. No secret reaches the browser | PASS | `npm run build` with canary values in every secret var -> exit 0. `grep -rI VERIFCANARY .next/static` -> count 0. Grepping for the key names and `sk-` patterns -> no matches. No canary in `.next/server` either. |
| 4. AI validation: one retry, clear error, no crash | PASS | Mock responses `undefined`, `null`, `"not json"`, `{items:"nope"}` and `{items:[1,2]}` each -> AiError "could not use", ai count 2, api_cache empty. A transport throw -> AiError "could not be reached", logged with success=false. Cache hits are logged with `cached=true`. |
| 5. 375x812: no horizontal scroll, targets >= 44 px | PASS | Viewport asserted as {375, 812}, no overflow, every visible control >= 44x44. Screenshots: `verification/phase-0/verifier-login.png`, `verifier-login-wrong.png`, `verifier-home.png` (inspected). |
| 6. Instructions never stored | PASS | Builder test: serialized api_cache has no `FIXTURE-STEP` or `recipeInstructions`, and the YouTube description has its steps stripped. Phase 4 must test this harder. |
| 7. Call budgets; an identical repeat makes 0 calls | PASS | Every cached adapter repeats with 0 calls. FDC details are batched by 20 (25 IDs -> 2 calls, then 0). |

## Regressions
This is the first phase. The full suite (builder 76 unit + 4 e2e, verifier 18 unit + 7 e2e) passes together.

## Notes (not failures)
- `npm ci` warns that the esbuild and fsevents install scripts were not run; everything still works.
- `npm audit` reports 12 advisories (8 moderate, 4 high), already listed in BUILD_NOTES as a Phase 8 recheck.
