# Phase 12d — swap from the library

In progress. The ranked list and save endpoint share one eligibility check. POST accepts a choice key, a cardId, or no body for the first eligible recipe. The UI sends the displayed key even for Choose for me. A stale selection returns 409. A transaction covers replacement, linked portions, swap history and shopping refresh. The dinner=1 option explicitly targets the dinner from a leftover lunch, returning the viewed week even across a Sunday.

Next: finish the sheet and stale state, adapt builder fixtures for library-only swaps, run mock suites, capture both layouts and inventory obsolete verifier expectations. No changes to tests/verifier.

Checkpoint — sheet and builder fixture updates. Typed My breakfasts have no time input and stay available with “Time unknown”. Other missing cooking times are excluded. Stored weekly card and bowl picks lead, losing priority after being shown. Matching titles with different ingredients remain distinct. The previous week's AI-written spare dishes are not library recipes. The “Find a meal” retry on a missing pick still requests a fresh idea through /new.

Verifier updates expected: phase5-planner.test.ts AI-slot swap, phase8-security.test.ts swap 429, phase9-prep.test.ts empty-swap message, phase10-breakfast.test.ts empty-library AI spares, phase11-library.test.ts AI-written dinner call count, phase12c-portions.test.ts two apple swap cases (seed a matching library card), and final-acceptance.journey.ts plus final-v1-acceptance.journey.ts (click Choose for me in Swap). The pre-existing phase8-final.journey.ts has the old selector too. No verifier edits made.

Next: add ranked safety fixtures and screenshot coverage, confirm typecheck/lint/test and collect /private/tmp/12d-{e2e,journey}.log.

Checkpoint — five new unit tests pass, including the 50 seeded selections with a renamed dressing and a forced shopping insert error. Linked dinner “Something new” now targets the dinner, and the sheet ignores closing during save. Pending checks: /private/tmp/12d-{types3,lint3,test3,e2e,journey}.log. Once both browser runs finish, run SHOTS_DIR=verification/phase-12d E2E_PORT=3112 npx playwright test -c playwright.shots.config.ts phase12d. Verify phone, spread, list, stale, loading, empty, busy, failed and success captures. The first broad unit rerun passed all but one builder AI nutrition allowance (adjusted since) and 7 obsolete verifier cases. No key names or fixture secrets found in .next/static.
