# Phase 12 checkpoint · December 19

Read PHASE-12-HANDOFF.md in full, then the applicable part of Phase 12 in V1_BUILD_PLAN.md. Use the worktree /Volumes/Dev/meal-planner/.claude/worktrees/phase-12-dejeuner on the local phase-12-dejeuner branch. Never modify the parent checkout. No push or merge.

The user asked to continue across usage resets. There is a recurring follow-up in this chat. Check actual Codex usage before starting a long run. The prior handoff's usage figures are historical. Claude models are unavailable, so keep Codex builders separate from the independent Codex verifier. Resume an interrupted agent when possible.

## Preview

The user has the local loopback link on port 3120. Leave the running preview and user edits in its ignored .data/preview/db alone. It uses a production snapshot from before the final camera, planning and cooking sheet changes, plus mock services and sample data. The command for a stopped preview is bash .data/preview/serve.sh in the worktree. Do not run the seed again. Browser tests must use separate in-memory stores and ports.

## Progress at 14:04 ET, December 19

The first automatic continuation worked after the usage reset. 12a passed at 95b665f. 12b passed its third independent review at 3d38e58 on builder commit a7969d0. The verifier ran the full 164 browser tests, 2,443 unit tests (one skipped), builder journey, both independent journeys, fresh startup and two more failure checks. All 210 applicable phone proofs are present. See verification/phase-12b/REPORT.md. No further 12b work is pending.

12c passed second independent review at 6b0334b. Its first four issues were fixed at c08530a. See verification/phase-12c/REPORT.md. The clean check passed 2,459 unit tests with one skipped, 168/168 browser tests, the builder journey and both independent acceptance configs. The earlier isolated preview on 3121 does not include these four fixes.

Phase 12d passed independent round 2 at fed3fee. Builder fix 722844e removed all incidental nutrition requests when swapping or generating a replacement. All 2,479 unit cases passed with one conditional skip. All 168 browser tests, three journeys, 19 screenshot checks and 50 randomized safety cases passed. See verification/phase-12d/REPORT.md.

Phase 12e reached independent round 2. The first review found six real calculation errors on 7c2c868 and recorded them in 74dce49 and 9f39c42. The fixes in 3c1f0ae passed 22 focused unit tests, 28 browser checks and the builder journey. Verifier12e is running round 2 in isolation. Check git log, agent status, verification/phase-12e/REPORT.md and BUILD_NOTES.md. On failure reuse builder12e and verifier12e. If three failures, record the blocker under §0. After 12e passes, run the separate final independent §5 journey through step 14 with screenshots and a PASS/FAIL table under verification/final. Mock services only. Never touch the parent checkout. Do not push or merge.

## Updated local test link

The user has a third browser preview at http://127.0.0.1:3122/today using the corrected 3c1f0ae snapshot. Login, two 21-meal sample weeks, dinner portions, sesame exclusions and 480 g cooked farro → 40 g to buy were verified in Chromium. The earlier localhost:3121/today link has the initial 12c build. Leave all sample databases untouched. If port 3122 is stopped, restart using bash .data/phase12-preview/serve.sh in the worktree. Do not reseed.

## Local checks

Use E2E_PORT=3112 for builder browser tests. The screenshot suite and pages-first test use 3113 briefly. Do not overlap with the verifier’s fresh clone on 3113. All external services mocked, including in the test server. Local test sockets and Git operations using the worktree's external index need appropriate permissions. Unit suite uses MOCK_EXTERNAL=1 npm test -- --maxWorkers=3. If a quota interrupts a long run, check the saved logs before restarting anything.
