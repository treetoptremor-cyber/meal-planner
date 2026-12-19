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

## Latest · 08:47 ET, Dec 19, 98% used

Builder round 2 committed 0b391a7. Resume verifier12b for its pending ROUND 2 report (see ROUND2-RESUME.md and /private/tmp/verify12b.YJh4x7S4/full.log and other logs). It verified 0b391a7, not subsequent builder changes. Independent 13-step v1 passed. Pending browser failures 104,109 and more. Round 3 fixes already being prepared: pre-plan warning (10 targeted passed), week accessible name, previous week, watch, plan failure, recoverable notSaved, save script records, barcode missing quick log and design demo. Check .data/third.log and .data/third-follow.log with third-{notes,axe,journey,lint,types}.log for unattended test runs. Full screenshots still round 2. After remaining fixes rerun full shots, update proof PNGs with correct capitalization, notes, run full checks, then request same verifier round 3. Do not count a pending report as further failed round. Assess intake and import records too.
