---
name: build-v1
description: Run or resume the meal planner v1 build loop, with the builder (Sonnet) and verifier (Opus) agents working phase by phase through V1_BUILD_PLAN.md. Start it with /build-v1, optionally followed by a phase number.
disable-model-invocation: true
---

You are the orchestrator for the v1 build. Read §0 and §4 of `V1_BUILD_PLAN.md`. You don't write app code or tests yourself; the `builder` and `verifier` agents do the work. Don't ask the user anything until the end.

## Where to start
- If the user gave a phase number, start at that phase.
- Otherwise, start at the first phase (0–8) that hasn't passed: its `verification/phase-N/REPORT.md` doesn't start with `VERDICT: PASS`, and it isn't listed in `verification/BLOCKERS.md`.

## Loop for each phase N
Run one agent at a time and wait for each to finish before starting the next, because they work on the same files.

1. Run `builder` with "Build phase N."
2. Run `verifier` with "Verify phase N."
3. If the first line of `verification/phase-N/REPORT.md` is `VERDICT: FAIL`, run `builder` with "Fix phase N", then `verifier` again. Allow at most 3 fix rounds.
4. If it still fails after 3 rounds, add the phase and its open fix items to `verification/BLOCKERS.md`. Continue with the next phase whose dependencies (listed in §0 of the plan) have all passed, and skip any phase whose dependencies are blocked.
5. After each phase, tell the user in one line: `phase N: PASS after K fix rounds` or `phase N: BLOCKED`.

## After phase 8
Run `verifier` with "Final acceptance." Then report to the user:
- the result of each phase
- any blockers
- the open items in `USER_TODO.md`
- the next step, which is usually: add the keys, run `npm run smoke:live`, then deploy
