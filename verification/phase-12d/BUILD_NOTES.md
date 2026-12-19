# Phase 12d — swap from the library

In progress. The ranked list and save endpoint share one eligibility check. POST accepts a choice key, a cardId, or no body for the first eligible recipe. The UI sends the displayed key even for Choose for me. A stale selection returns 409. A transaction covers replacement, linked portions, swap history and shopping refresh. The dinner=1 option explicitly targets the dinner from a leftover lunch, returning the viewed week even across a Sunday.

Next: finish the sheet and stale state, adapt builder fixtures for library-only swaps, run mock suites, capture both layouts and inventory obsolete verifier expectations. No changes to tests/verifier.
