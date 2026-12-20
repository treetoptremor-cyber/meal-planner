# Phase 12e · Builder checkpoint

The make preview now supplies separate cooked and raw cup weights and the native pantry weight. Request IDs recover a lost response without another deduction. Planning still looks up nutrition, while making a batch stays local.

Next steps are to wire these values into the sheet, track allocation and explain dry weights, check the ferment states, then add tests and capture phone evidence. No verifier files changed.

Checkpoint 2 adds the native-unit conversion controls, keeps unrounded edits when switching units and calculates disclosures from shopping allocation. Typecheck passed. The first unit run lacked local socket access, so a new run is in progress. Remaining work is shopping UI and unknown editing, ferment status, tests, screenshots and checks.

Checkpoint 3 adds dry-weight disclosure and purchase editing for unknown amounts, ferment date notes, browser checks and eight passing focused unit checks. Full suite with sockets passed 2,479 before the eight new tests. Phone suite and journey are queued on 3112 in /private/tmp/mp12e-e2e.log and /private/tmp/mp12e-j.log. Remaining work is to check results, add shopping states to the evidence, review any failures, and rerun final checks.

Checkpoint 4 covers partial dry demand, the most recent supplying lot and the shopping UI test. Typecheck, lint, diff whitespace, client secret scan and all 2,487 active unit tests pass with this code. Six new batch screenshots are captured. Full browser run passed the batch tests and continues in session 21721. Once the full run and its queued journey finish, run PREP_SHOTS=verification/phase-12e/screens E2E_PORT=3112 npm run e2e -- tests/e2e/household.spec.ts tests/e2e/prep.spec.ts for shopping captures. Review evidence, replace these checkpoints with final notes and commit.
