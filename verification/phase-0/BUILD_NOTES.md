# Phase 0 build notes: Foundation

## Built
- Git repo; Next.js 16 (App Router, TypeScript strict) and Tailwind 4.
- Drizzle with PGlite locally and Postgres (`pg`) when `DATABASE_URL` is set. One migration: `api_cache`, `ai_calls`.
- Cache layer (`src/lib/cache`): sha256 keys over service, purpose, model, prompt version and normalized input; TTLs from §2a; in-flight dedupe; per-item batch caching for FDC (20) and YouTube (50).
- Five adapters (`src/lib/adapters`), each with `live` and `mock` and a call counter (`callCounters`, `resetCallCounters`).
- AI adapter: zod validation, one retry, `AiError`, `ai_calls` rows (including `cached`), `store: false`. Default model `gpt-6.1-terra`.
- Password gate: `src/proxy.ts` (Next 16's name for middleware), plus a second session check in pages and API handlers. Signed httpOnly cookie, 30 days. Fails closed when unconfigured.
- Pages: login and a placeholder home. API: login, logout, status (adapter modes and a database check).
- Scripts: `dev`, `typecheck`, `lint`, `test`, `e2e`, `smoke:live`, plus `build`, `start`, `db:generate`, `db:migrate`.
- `.env.example`, `USER_TODO.md`.

## For later phases
- Unit tests are `tests/**/*.test.ts` (Vitest). Browser tests are `tests/**/*.spec.ts` (Playwright). Both include `tests/verifier/`.
- `tests/setup.ts` forces mocks, removes keys, uses an in-memory database and makes `fetch` throw.
- Control the mock AI with `mockAi.setResponse` / `queueResponses` / `prompts`. Add default fixtures per purpose in `ai/mock.ts`; the e2e server can only use those defaults.
- Cache keys lowercase and singularize every plain string and sort every plain array. Wrap case-sensitive values (URLs, IDs) in `exact()` and order-sensitive lists in `ordered()`. Because arrays are sorted, match batched AI results to their inputs by name or ID, not position.
- Phase 1 rule terms ("keyed by label", one call for uncached labels): `getCache().fetchBatch` with a large `batchSize` does this.
- Add new tables to `src/lib/db/schema.ts`, then `npm run db:generate`.
- Cache keys include `mock`/`live`, so mock results are never served in live mode. Phase 3's `ingredient_foods` table needs the same care.
- `SCREENSHOTS_DIR=verification/phase-N npm run e2e` saves screens at 375×812.

## Deviations and choices
- **Instructions are stripped before caching** (§3.6 against "fetched pages are cached"). The fetcher keeps only whitelisted JSON-LD Recipe fields; page text is kept only when there are no ingredients in JSON-LD, with directions removed. YouTube descriptions get the same treatment. The free-text filter is a heuristic: directions phrased unusually can survive, so Phase 4 should test it harder.
- `smoke:live` with no keys skips everything, including the keyless fetcher, so it needs no network. FDC's `DEMO_KEY` is opt-in: `SMOKE_FDC_DEMO=1`.
- Fetcher and YouTube have no required key, so outside tests they are live unless `MOCK_EXTERNAL=1`.
- `@playwright/test` is pinned to 1.63.0 (matches the Chromium already installed). `pree2e` runs `playwright install chromium`, which downloads only if it is missing.
- TypeScript 5.9 and ESLint 9, because the Next lint plugins don't support TypeScript 7 or ESLint 10 yet.
- `agentRules: false` and `experimental.agentUpgrade: false` in `next.config.ts` stop Next.js writing an `AGENTS.md` of agent instructions into the project. The second also silences its upgrade reminders, so check for Next.js security releases by hand.
- Extra dependencies: `cheerio` (HTML parsing), `pg`, `@next/env`.

## Mocked
All external services. Nothing has run against OpenAI, Vercel Blob, Neon/Postgres or the YouTube Data API; their request shapes are covered by stubbed-HTTP tests (AI, FDC, YouTube) or not at all (Blob, Postgres).
Checked once against real services during the build: FDC search and details with `DEMO_KEY`, the live fetcher against `example.com`, and YouTube oEmbed.

## Known gaps
- No login rate limit (Phase 8 covers rate limiting).
- `npm audit --omit=dev` reports advisories in transitive packages (zod inside `@vercel/blob`'s OIDC helper; `css-what` under `cheerio`). Neither path receives user input, and the offered fixes are downgrades. Recheck in Phase 8.

## USER_TODO additions
Local login settings, confirming `OPENAI_MODEL`, a private Blob store, and running `db:migrate` before deploying.

## Checks
- `npm run typecheck`, `lint`: pass
- `npm test`: 76 passed
- `npm run e2e`: 4 passed
- `npm run build`: pass; no env var names or test values in `.next/static`
- `npm run smoke:live` with no keys: all six services skipped and named
- Fresh clone with an empty environment: `npm i`, `test`, `e2e`, `typecheck`, `lint`, `smoke:live` all pass
- `typecheck`, `lint`, `test`, `e2e` also pass with all non-localhost outbound traffic blocked (`sandbox-exec`)
- Screenshots: `login.png`, `login-wrong-password.png`, `home.png`
