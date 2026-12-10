# Phase 1 build notes: Household and onboarding

## Built
- Tables `people` and `settings` (migration `0001`). A partial unique index allows at most one primary person; the household code keeps it at exactly one.
- Setup wizard (`/onboarding`): people, hard rules, review of blocked foods, tastes and targets, kitchen. Profile page (`/profile`) edits all of it afterwards. Home links to setup until it is finished.
- Built-in term lists (`src/lib/household/starter-terms.ts`) for the 9 major US allergens and 8 diets.
- Reading typed rules (`rules.ts`): "no peanuts", "dairy-free", "pork or beef", "severe peanut allergy" and similar map to built-in rules.
- AI suggestions (`expand.ts`, purpose `rule-terms`): one call for every uncached rule in the household, cached per rule label with no expiry. New adapter method `getAi().generatePerItem` does the per-label caching.
- API: `/api/household`, `/api/people[/id[/rules]]`, `/api/rules/expand`, `/api/settings`, `/api/onboarding/complete`. Each checks the session and validates its body.

## Done when
| Item | Where it is tested |
|---|---|
| Wizard completes at phone size | `tests/e2e/household.spec.ts` |
| Every value survives a reload and is editable | e2e (reload and Back), `tests/unit/household.test.ts` |
| "sesame" includes tahini | unit and e2e |
| Deleting a person removes their rules from future plans | unit, through `hardRulesForEaters` (see below) |
| 3 people, 6 rules: 1 AI call; cached rules: 0 | unit (mock call counter) |

## Deviations and choices
- **Rules apply before any AI call.** Built-in terms are saved as soon as a rule is added. AI suggestions only add terms. If the AI fails, the app says so and offers a retry.
- **When the AI is asked:** the wizard asks once, on leaving the rules step. Profile asks after each added rule (0 calls if cached).
- **Lists exclude generously.** For example, vegetarian blocks pesto and parmesan (animal rennet), gluten-free blocks oats, and a peanut rule blocks the bare word "nut". The user can remove terms.
- A typed allergy or never-eat food cannot be removed from its own list. A typed strict diet starts empty and shows a warning until it has foods.
- `week_start` is stored (Monday) with no control, since the plan fixes Monday to Sunday.
- Home does not force a redirect to setup; it keeps the "Your week" heading with a setup button.
- API routes rather than server actions, so the proxy covers every write.
- Pages re-read saved values when shown, because Back could show old ones.

## For phase 5 (matcher not built here)
- Get rules from `hardRulesForEaters(people, eaterIds)` on the current household. It ignores deleted people's ids.
- Pass ingredient names through `normalizeTerm` and match whole words or phrases, so "egg" does not match "eggplant".
- Expect safe-food false positives: "coconut milk" (milk), "peanut butter" (butter), "rice noodle" and "gluten-free pasta" (wheat), "wine vinegar" (alcohol). Handle them with explicit safe phrases, never by deleting terms.
- Handle hyphen and space variants ("half-and-half").
- Rules of kind `allergy` should trigger "always check labels" (§8).

## Mocked
The AI. The mock's `rule-terms` fixture adds a few example terms. Rules marked as mock-suggested are asked again once a real key exists. The live request shape is tested with stubbed HTTP only; no real OpenAI call has been made.

## Known limits
- Typed phrasing the parser does not recognize becomes a rule for that exact phrase. The food count on each rule shows this.
- Term lists belong to each person: editing one person's sesame list does not change another's. A meal uses everyone's combined.

## USER_TODO additions
Review the blocked-food lists; get real AI suggestions after adding the OpenAI key.
