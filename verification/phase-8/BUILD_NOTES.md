# Phase 8 build notes: hardening and deploy-ready

Nothing was deployed.

## Built

- **Loading states.** Every wait shows a spinner and its label, and after 8 seconds how
  long it has been. Planning and re-planning also show a progress bar and the current step
  (5 steps). The server streams them: with `Accept: application/x-ndjson`, `POST /api/plan`
  and `/api/plan/replan` send one JSON object per line (`step`, then `done` or `error`).
  Without that header they answer as before.
- **Errors with a retry.** A stream that ends early counts as an error with "Try again".
  New `error.tsx` pages for a page that fails to render, and a "Load again" button when the
  plan or diary never arrived.
- **Empty states.** Library filters that match nothing (with a clear button), an empty
  people list, and a 404 page. The others already existed.
- **AI rate limit.** 20 a minute and 300 a day (`AI_LIMIT_PER_MINUTE`, `AI_LIMIT_PER_DAY`),
  counted in a new `rate_limits` table (migration `0010`). It sits in the AI adapter, so it
  covers every route that reaches the AI, and only real calls count: cached answers are
  free, and the one schema retry isn't counted twice. Over the limit: HTTP 429 with
  `Retry-After`. On a streaming request the 429 is in the final `error` line instead, as the
  response has already started. Over the limit, pasted links save no blank cards.
- **Login rate limit** (deferred from phase 0). 10 attempts per address per 15 minutes and
  100 failures overall per hour. A successful login clears the address and isn't counted
  overall. Addresses are stored hashed. If attempts can't be counted, login is refused.
- **Size limits.** Bodies are now read with a byte ceiling, not trusted to `Content-Length`:
  photos about 4 MB (as before), JSON 256 KB, the login form 8 KB.
- **Headers.** `X-Frame-Options: DENY`, `nosniff`, a `Referrer-Policy`, a small CSP
  (`frame-ancestors`, `base-uri`, `form-action`, `object-src`), and `no-store` on API
  answers.
- **README.md**, `.env.example`, `USER_TODO.md`.
- **Vercel.** No `vercel.json`: each slow route exports `maxDuration`. Raised
  `rules/expand` from 60 to 120 and added 120 to `PUT /api/library/[id]`, which can call
  the AI. Checked against Vercel's current docs: 300 s is allowed on Hobby, request bodies
  stop at 4.5 MB, and `engines.node >=22` deploys the newest Node (26.x).
- **Smaller fixes.** An idle Postgres connection closing no longer ends the process.
  Household text now drops NUL and lone surrogates instead of giving a generic error
  (phase 2 note). The wizard's rename "Save" button no longer wraps (phase 2 verifier note).
  `smoke:live`'s database check now looks for the newest table.

## npm audit recheck

Before: 12 advisories (4 high). After: 8, all moderate (4 with `--omit=dev`). None for
Next.js.

- Fixed the 4 high ones with an `overrides` entry that makes `@vercel/cli-config` (under
  `@vercel/blob`) use this project's zod 4.6.7 instead of 4.1.11.
- Left: `css-what` under `cheerio`. The fix is two majors up and cheerio doesn't use it
  yet. The advisories are about hostile *selectors*; every selector here is a constant.
- Left: an old `esbuild` under `drizzle-kit`. A development tool, and the advisory is about
  esbuild's dev server, which is never started.

## Security pass

- **Auth.** `proxy.ts` blocks every page and route but login. A unit test also calls every
  API handler directly without a session: all but login answer 401. There are no server
  actions.
- **Fetcher.** 28 hostile URLs (odd IP spellings, IPv6 forms, metadata, internal names,
  other schemes, credentials) were all refused. Addresses are checked again on connect and
  on each redirect.
- **Secrets.** Built with `VERCEL=1`, no database and canary values for every key: no
  value or variable name in `.next/static`, and no value anywhere in the build output.
- **Uploads.** Type by first bytes, at most 5 photos, size ceiling enforced while reading.

## Deviations and choices

- The §5 journey is `tests/journey/final.journey.ts`, run by `npm run e2e:journey`, not by
  `npm run e2e`: it needs an empty database and so its own server.
- Tests raise the AI limits (`tests/setup.ts`, `tests/e2e/env.ts`). The limit's own tests
  lower them again.
- For a verifier test that fails many logins: send its own `x-forwarded-for`, or it blocks
  the address the other tests log in from. `page.setExtraHTTPHeaders` does not apply to
  `page.request`, so pass the header there too.

## Known limits

- The overall login ceiling means someone using 10 or more addresses can stop new logins
  for up to an hour. Phones already logged in are unaffected.
- Logging out only clears that phone's cookie. A copied cookie works until it expires
  (30 days) or `APP_PASSWORD` or `SESSION_SECRET` changes.
- The CSP does not restrict scripts or styles.
- In the worst case (a slow AI that times out and is retried) a call can outlast a 120 s
  route. The screen then shows an error with a retry.

## Mocked, and not checked

- AI, nutrition, fetcher, YouTube and storage were mocked throughout; `smoke:live` skipped
  everything (no keys).
- Not checked: a real Vercel deploy (including that progress lines arrive one by one
  there), a real Postgres server (tests use PGlite), and how long a real plan takes.

## Checks

`typecheck`, `lint`, `test` (1768), `e2e` (75), `e2e:journey` and `build` pass, here and
in a clean copy after `npm ci` with an empty environment and outbound network blocked.

Screenshots here are at 375 px wide: `journey-*` are the ten §5 steps, `hardening-*` the
new states. `hardening-8-database-down` was taken by hand, against a server pointed at a
database that wasn't there.

## Added to USER_TODO.md

Deploy; run `db:migrate` first (login needs the new table); use a long password and set an
OpenAI spending limit; the AI limits.

## Fix round 1

**Fixed: adding recipe links returned 500 if Library (or Foods) was opened first.** A
production build holds two copies of the server modules, one for pages and one for API
routes. The shared cache ran the page copy's code, whose `instanceof` didn't recognize the
API copy's `exact()` and `ordered()` values. They now carry a `Symbol.for` tag, which both
copies agree on (`src/lib/cache/normalize.ts`). Cache keys are unchanged.

**Everything else kept on `globalThis`**, checked for the same pattern; no change needed:

| What | Why it is safe across copies |
|---|---|
| Database connection | Drizzle tells its own classes apart with `Symbol.for`, not only `instanceof`. The new browser test writes and runs transactions through a connection a page opened |
| Plan queue | Holds only a built-in `Promise` |
| Call counters | Methods use only their own list of strings |
| Mock AI state | A plain object of built-in maps and arrays |

The shared cache also passes a failed load's error to any identical request waiting on it,
so that error's class comes from the first caller's copy. Only API routes load through the
cache (pages read modes, not data), and they share one copy.

**Tests added.** `tests/e2e/pages-first.spec.ts` (part of `npm run e2e`) starts its own
server from the same build on port 3101, opens every page, then calls the APIs.
`tests/unit/cache.test.ts` loads two copies of the module. Both failed before the fix with
the reported error.

**A note on the verifier's journeys.** `phase8-library-first` passes run on its own, as its
header says. Run in one go with `phase8-final`, it fails on its last line only: the add
returns 200, but the shared database already holds that journey's three cards, so it finds
3 where it expects 1. Left as it is.

**Checks** (clean copy of the files with the installed packages, empty environment,
outbound network blocked): `typecheck`, `lint`, `test` (1822), `e2e` (76), `e2e:journey`,
`phase8-library-first` and `build` pass. `smoke:live` skipped everything. Nothing added to
`USER_TODO.md`.
