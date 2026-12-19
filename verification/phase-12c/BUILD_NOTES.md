# Phase 12c · Portion size

Checkpoint — implementing a nullable portion on each scheduled meal. Scale unrounded amounts before cooking and shopping. Keep the original logged dish and scale nutrition separately after eating, so corrections and undo cannot touch stock. Next steps are the API, portion sheet, regression tests and phone evidence. Builder works in phase-12-dejeuner only, with mock services on port 3112.

Checkpoint 2 — API, migration, planning, cooking and diary changes complete. Five tests in tests/unit/portion.test.ts and typecheck passed. Next build the form, test it in Playwright, capture evidence and run full suites. Existing shopping rounds the uncovered purchase up to the next 5 g, so 192 g needed less 160 g checked shows another 35 g to buy.

Checkpoint 3 — phone sheet and browser test added. Full mock unit suite passed (2449 passed, 1 skipped), local sockets enabled. Running full browser suite on port 3112 with PORTION_SHOTS=verification/phase-12c, then journey, notes and visual review.
