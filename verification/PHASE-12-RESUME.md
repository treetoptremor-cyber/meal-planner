# Phase 12 checkpoint · December 19

Read PHASE-12-HANDOFF.md in full, then the applicable part of Phase 12 in V1_BUILD_PLAN.md. Use the worktree /Volumes/Dev/meal-planner/.claude/worktrees/phase-12-dejeuner on the local phase-12-dejeuner branch. Never modify the parent checkout. No push or merge.

The user asked to continue across usage resets. There is a recurring follow-up in this chat. Check actual Codex usage before starting a long run. The prior handoff's usage figures are historical. Claude models are unavailable, so keep Codex builders separate from the independent Codex verifier. Resume an interrupted agent when possible.

## Preview

The user has the local loopback link on port 3120. Leave the running preview and user edits in its ignored .data/preview/db alone. It uses a production snapshot from before the final camera, planning and cooking sheet changes, plus mock services and sample data. The command for a stopped preview is bash .data/preview/serve.sh in the worktree. Do not run the seed again. Browser tests must use separate in-memory stores and ports.

## Progress at 13:47 ET, December 19

The first automatic continuation worked after the usage reset. 12a passed at 95b665f. 12b passed its third independent review at 3d38e58 on builder commit a7969d0. The verifier ran the full 164 browser tests, 2,443 unit tests (one skipped), builder journey, both independent journeys, fresh startup and two more failure checks. All 210 applicable phone proofs are present. See verification/phase-12b/REPORT.md. No further 12b work is pending.

The active builder is builder12c. Resume that agent if its build is unfinished at the usage limit. Check git status, recent log, agent list and verification/phase-12c/BUILD_NOTES.md before proceeding. The next step after its build is a separate independent verifier for 12c. Continue with 12d, 12e, and then final §5 with step 14. Each of 12c–e depends on 12b only. Follow the three-failure stopping rule per part, continuing to any independent work. Always tell agents to follow the handoff and avoid the parent checkout. Never edit tests/verifier as a builder. No push or merge.

## Local checks

Use E2E_PORT=3112 for builder browser tests. The screenshot suite and pages-first test use 3113 briefly. Do not overlap with the verifier’s fresh clone on 3113. All external services mocked, including in the test server. Local test sockets and Git operations using the worktree's external index need appropriate permissions. Unit suite uses MOCK_EXTERNAL=1 npm test -- --maxWorkers=3. If a quota interrupts a long run, check the saved logs before restarting anything.
