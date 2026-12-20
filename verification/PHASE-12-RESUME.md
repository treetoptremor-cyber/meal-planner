# Phase 12 checkpoint · December 19

Read PHASE-12-HANDOFF.md in full, then the applicable part of Phase 12 in V1_BUILD_PLAN.md. Use the worktree /Volumes/Dev/meal-planner/.claude/worktrees/phase-12-dejeuner on the local phase-12-dejeuner branch. Never modify the parent checkout. No push or merge.

The user asked to continue across usage resets. There is a recurring follow-up in this chat. Check actual Codex usage before starting a long run. The prior handoff's usage figures are historical. Claude models are unavailable, so keep Codex builders separate from the independent Codex verifier. Resume an interrupted agent when possible.

## Preview

The user has the local loopback link on port 3120. Leave the running preview and user edits in its ignored .data/preview/db alone. It uses a production snapshot from before the final camera, planning and cooking sheet changes, plus mock services and sample data. The command for a stopped preview is bash .data/preview/serve.sh in the worktree. Do not run the seed again. Browser tests must use separate in-memory stores and ports.

## Progress at 14:04 ET, December 19

The first automatic continuation worked after the usage reset. 12a passed at 95b665f. 12b passed its third independent review at 3d38e58 on builder commit a7969d0. The verifier ran the full 164 browser tests, 2,443 unit tests (one skipped), builder journey, both independent journeys, fresh startup and two more failure checks. All 210 applicable phone proofs are present. See verification/phase-12b/REPORT.md. No further 12b work is pending.

12c passed second independent review at 6b0334b. Its first four issues were fixed at c08530a. See verification/phase-12c/REPORT.md. The clean check passed 2,459 unit tests with one skipped, 168/168 browser tests, the builder journey and both independent acceptance configs. The earlier isolated preview on 3121 does not include these four fixes.

Phase 12d passed independent round 2 at fed3fee. Builder fix 722844e removed all incidental nutrition requests when swapping or generating a replacement. All 2,479 unit cases passed with one conditional skip. All 168 browser tests, three journeys, 19 screenshot checks and 50 randomized safety cases passed. See verification/phase-12d/REPORT.md.

Builder12e finished at 7c2c868. The next task after usage resets is independent round 1 verification of Phase 12e on a clean branch clone on 3113. Read verification/phase-12e/BUILD_NOTES.md. Builder reports 2,487 active unit passes, 170 browser passes, journey and additional shopping test pass. Rerun all on final tree because the full suite preceded refinements to partial dry demand, mixed lots and missing weights. Use builder12e for fixes. Each failure returns to the same builder and verifier, up to three failures per part. After 12e passes, run the separate final independent §5 journey through step 14 with screenshots and a PASS/FAIL table under verification/final. Use mock services. Never touch the parent checkout. Do not push or merge. The two previews predate these changes.

## Second preview

The updated local test link is http://localhost:3121/today using a separate sample database in ignored .data/preview12c and a snapshot of 91583a4. Login and the dinner portion dialog were verified. Preserve both test databases. Restart this second preview only if needed with bash .data/preview12c/serve.sh. Do not seed it twice.

## Local checks

Use E2E_PORT=3112 for builder browser tests. The screenshot suite and pages-first test use 3113 briefly. Do not overlap with the verifier’s fresh clone on 3113. All external services mocked, including in the test server. Local test sockets and Git operations using the worktree's external index need appropriate permissions. Unit suite uses MOCK_EXTERNAL=1 npm test -- --maxWorkers=3. If a quota interrupts a long run, check the saved logs before restarting anything.
