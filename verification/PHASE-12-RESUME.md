# Phase 12 checkpoint · December 19

Read PHASE-12-HANDOFF.md in full, then the applicable part of Phase 12 in V1_BUILD_PLAN.md. Use the worktree /Volumes/Dev/meal-planner/.claude/worktrees/phase-12-dejeuner on the local phase-12-dejeuner branch. Never modify the parent checkout. No push or merge.

The user asked to continue across usage resets. There is a recurring follow-up in this chat. Check actual Codex usage before starting a long run. The prior handoff's usage figures are historical. Claude models are unavailable, so keep Codex builders separate from the independent Codex verifier. Resume an interrupted agent when possible.

## Preview

The user has the local loopback link on port 3120. Leave the running preview and user edits in its ignored .data/preview/db alone. It uses a production snapshot from before the final camera, planning and cooking sheet changes, plus mock services and sample data. The command for a stopped preview is bash .data/preview/serve.sh in the worktree. Do not run the seed again. Browser tests must use separate in-memory stores and ports.

## Progress at 14:04 ET, December 19

The first automatic continuation worked after the usage reset. 12a passed at 95b665f. 12b passed its third independent review at 3d38e58 on builder commit a7969d0. The verifier ran the full 164 browser tests, 2,443 unit tests (one skipped), builder journey, both independent journeys, fresh startup and two more failure checks. All 210 applicable phone proofs are present. See verification/phase-12b/REPORT.md. No further 12b work is pending.

The builder12c agent completed 12c at 91583a4. All 167 browser tests and 2,449 unit tests passed with one skip, the fresh journey passed, and 13 phone captures are in verification/phase-12c. The implementation stores a measured per-serving yield on the scheduled meal. See the build notes. Next, start a separate independent verifier for phase 12c after the usage reset. It must check all Phase 12c requirements, adversarial cases, the hard rules, whole shopping amounts, after-eating undo and no new calls, and run the suites in a fresh clone. If it fails send the fixes to builder12c and use the same verifier to recheck. Continue with 12d, 12e, and then final §5 with step 14. Each of 12c–e depends on 12b only. Follow the three-failure stopping rule per part, continuing to any independent work. Always tell agents to follow the handoff and avoid the parent checkout. Never edit tests/verifier as a builder. No push or merge.

## Second preview

The updated local test link is http://localhost:3121/today using a separate sample database in ignored .data/preview12c and a snapshot of 91583a4. Login and the dinner portion dialog were verified. Preserve both test databases. Restart this second preview only if needed with bash .data/preview12c/serve.sh. Do not seed it twice.

## Local checks

Use E2E_PORT=3112 for builder browser tests. The screenshot suite and pages-first test use 3113 briefly. Do not overlap with the verifier’s fresh clone on 3113. All external services mocked, including in the test server. Local test sockets and Git operations using the worktree's external index need appropriate permissions. Unit suite uses MOCK_EXTERNAL=1 npm test -- --maxWorkers=3. If a quota interrupts a long run, check the saved logs before restarting anything.
