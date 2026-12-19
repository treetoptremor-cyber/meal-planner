# Phase 12 checkpoint · December 19

Read PHASE-12-HANDOFF.md in full, then the applicable part of Phase 12 in V1_BUILD_PLAN.md. Use the worktree /Volumes/Dev/meal-planner/.claude/worktrees/phase-12-dejeuner on the local phase-12-dejeuner branch. Never modify the parent checkout. No push or merge.

The user asked to continue across usage resets. There is a recurring follow-up in this chat. Check actual Codex usage before starting a long run. The prior handoff's usage figures are historical. Claude models are unavailable, so keep Codex builders separate from the independent Codex verifier. Resume an interrupted agent when possible.

## Preview

The user has the local loopback link on port 3120. Leave the running preview and user edits in its ignored .data/preview/db alone. It uses a production snapshot from before the final camera, planning and cooking sheet changes, plus mock services and sample data. The command for a stopped preview is bash .data/preview/serve.sh in the worktree. Do not run the seed again. Browser tests must use separate in-memory stores and ports.

## Progress

12a passed. 12b round one failed at 43724d8. Round two fixes are in the branch. See verification/phase-12b/BUILD_NOTES.md for changes and the list of old verifier navigation that needs updating. Builders cannot edit tests/verifier. The independent verifier must update navigation only, retain coverage, and run all checks in a fresh clone on port 3113. Read REPORT.md and git log to see whether a newer verdict is present. Do not start 12c–e until 12b passes.

## Local checks

Port 3112 is for builder runs. The screenshot suite uses a second server on 3113 for the missing-password case, so coordinate it with the verifier. Ignored .data/browser-final.log records shots, app specs and journey exits. See .data/{shots,app,journey}-final.log for details. Browser work after the full capture is logged in .data/recheck-selected.log and .data/plan-check.log. The latter runs the planning screenshots and week-hardening checks against the latest journey build. .data/proofs-final is the current capture set. node .data/check-final.mjs checks dimensions, duplicates and missing selectors. 210 phone selectors in scope and one additional product-label source make 211 screenshots. Retain the uppercase E on Extras.png in Git.

Typecheck and lint passed. The mocked unit suite passed 2443 with one skipped. The worktree uses an external Git index, so stage and commit with explicit paths and appropriate permissions. Read the latest logs and git status before retrying anything.

## Latest · December 19, 13:36 ET

Automatic continuation worked after the reset. The complete round 2 FAIL report is at a85dedd. Builder round 3 covers all numbered findings, with local commits 991b8ce, a2c3122, fcbb0b5 and the updated evidence. All 164 browser tests, 16 capture groups and the builder journey passed. The last examples and retry changes passed another seven capture groups and six focused checks. See .data/r3-*.log, .data/round3-shots, verification/phase-12b/BUILD_NOTES.md. The independent verifier12b must complete round 3 in a clean clone using port 3113. Check REPORT.md and git log for the verdict. If PASS move to 12c, 12d and 12e, and verify each independently. If the third verdict is FAIL log the blocker per §0. Only 12a has passed so far.
