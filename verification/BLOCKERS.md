# Blockers

## Phase 9 (batch prep): still FAIL after 3 fix rounds

Reports: `verification/phase-9/REPORT.md` (round 4, the latest). Fix commits: b04c525, 54371d1, 89044d2. Verifier probes: `tests/verifier/phase9-fix3.test.ts` (9 of 56 fail).

Everything else passes: every gate, the journey and §5 steps 1–11, auth, secrets, call budgets, phone layout, and the hard-rule checks on what went into prepped food.

Open items (all in one area: working out whether a pantry item taken into a batch is dry or already cooked, from its name and unit):

1. "can of black beans" and "chickpeas (15 oz can)" are counted as dry beans.
2. Dried beans or lentils stored with unit `jar` are counted as ready to eat.
3. "par-boiled rice" is counted as cooked (parboiled rice is sold dry).
4. "microwave rice pouch" isn't accepted as a stand-in for rice, so the recipe's dry amount is used.

Effect: for a batch made with such an item, the cooked-to-dry ratio is wrong, so shopping, pantry cover and nutrition for that batch are off. Nothing else is affected.

Note: `npm test` in this repo is red because of these 9 verifier probes. The builder's own suite (1948 tests) passes.

Why it keeps recurring: each round fixes the reported wordings and the next probe finds others, because the classification reads item names. Fixing it by wording again is likely to repeat this.
