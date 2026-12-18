# Phase 11: saving recipes, importing a file, planning from the library, lunches and extras

## Fixes after the first verification (report in 39955a9)

1. **An invalid answer inside a batch job now gets its one retry** (invariant 4). `collect()` in
   `src/lib/library/import.ts` marks such a request `invalid` instead of `failed`. Once every
   answer of the job is in, the recipes of all invalid requests go off again by themselves, as one
   follow-up batch job with up to 10 recipes per request. Only if that answer is invalid too are
   they left unread with **Read again**, and a Read again gets a retry of its own.
   - Until then they count as waiting: the import screen keeps polling, the Library keeps
     collecting, and Read again isn't offered.
   - "Invalid" means an answer came back and doesn't match the schema (the adapter flags it). A
     request the provider didn't answer, or a whole job that failed, goes straight to Read again as
     before.
   - Two screens looking at once send one retry job. A retry held up by the rate limit waits, one
     the provider won't take is offered as Read again, and one whose server request died is sent
     by a later look after five minutes.
   - With every answer valid it is still 1 job of 3 requests for 25 recipes.
2. **Switching a lunch to an AI-written lunch is 1 call.** `fillLunch` no longer asks again when
   nothing in the answer is safe for the people eating: the lunch shows "Needs a pick", with
   **Find a meal** and **Something new**, and nothing from the answer is shown. The same goes for
   Monday's lunch when Sunday's dinner is skipped. An answer that doesn't match the schema still
   gets the adapter's one retry. The retry option on `writeMeal` had no other user and is gone.
3. **`npm run e2e` failed on 4 Phase 9 specs as of 39955a9**, before either fix. The cause is the
   new `tests/verifier/phase11-screens.spec.ts`: it plans the current week and leaves it planned,
   every spec shares one database, and alphabetically it ran before `phase9-*.spec.ts`, whose prep
   batches are sized from the week's needs (expected a 185 g batch, got 832.5 g). Checked on clean
   exports: 39955a9 as it is, 4 fail; 39955a9 without that spec, all pass; 9bcbea9 (before the USDA
   commits), all pass; 9bcbea9 plus that spec, the same 4 fail. So it isn't the USDA or barcode
   work. The spec is not edited. `playwright.config.ts` now runs it last, in a project of its own.
   If the spec is changed to clean up after itself, that ordering can go.

New tests: `tests/unit/import.test.ts` ("an invalid answer inside a batch job"; one older test
there asserted the old behavior and now fails its request with a provider error) and
`tests/unit/library-planning.test.ts` (the lunch switch). Nothing new is mocked and nothing was
added to `USER_TODO.md`.

## What was built

### Saving while browsing
- **The script** (`src/lib/library/save-script.ts`) reads the first schema.org Recipe (top level,
  array or `@graph`), keeps the allowed fields, or the selected text if there is no Recipe data,
  and opens `/save#<data>`. It is self-contained and under 4 KB as a bookmark. One builder makes
  the bookmark and the Shortcut version (which calls `completion(url)`).
- **Set up the save button**: `/library/save-button`, with steps for iPhone/iPad (Shortcut, and a
  Safari bookmark), Mac/PC and Android Chrome, copy buttons, and **New save key**.
- **`/save`** is a static shell with no library data, open without a login. It reads the fragment,
  clears it from the address bar, keeps it in the browser through login, and posts it to
  `POST /api/save` (guarded). States: Saved (ingredients, meal types, Undo, Edit, back to the
  recipe), Already saved, Save this recipe? (no key or a wrong one), and select-the-ingredients.
- **Server side** (`save.ts`, `fields.ts`): zod, 16 KB, directions stripped again by the same code
  as a fetched page, no fetch, one AI call through the existing recipe reader. A blank card for
  the link is filled in, and Undo makes it blank again. A failed call leaves the lines and
  **Read again** reads them.
- **Pasted links** that a site blocks become a blank card with "This site blocks the app" and a
  link to open the page. Links are compared by one normalized form (`links.ts`).

### Importing a file
- `/library/import`. The browser reads JSON Lines or a JSON array and uploads chunks of 300 lines
  (under 4 MB each); the server parses each line, keeps only the allowed fields and accounts for
  every line (`import.ts`, `import-file.ts`). Skipped lines download as a text file.
- **One job for the AI read**: unread recipes are grouped up to 10 per request (fewer if long).
  With batch mode it is one submission, collected whenever the import screen or the Library is
  open. Without it, the same requests run as ordinary calls while the screen is open, and resume.
  Answers are cached per recipe (content + prompt version + model), so how recipes happen to be
  grouped never matters and a recipe is never sent twice.
- Each ingredient read from a recipe's lines keeps its original line (`ingredients[].line`; the
  open card shows them under "As the recipe lists them").
- If the request that closes an upload dies before it asks for the read, the import shows the
  recipes as waiting and asks again after five minutes.
- Batch mode lives in the provider code (`adapters/ai/openai.ts`, behind `AI_PROVIDER`), written
  against OpenAI's Batch API guide with the Responses endpoint. No vendor or model defaults, no
  new vendor-named settings. The mock has batch mode, with a switch to turn it off.

### Keywords, courses, Check these
- `keywords.ts` is the one table, used for imports, saves and pasted links. Every kept keyword is
  also a tag (up to 60 keywords and 80 tags), and stays searchable in a big library.
- Cards have `course`, `check` and a read state (read, unread, blank). Check these is a filter in
  the Library with both answers and a pick for each.
- Unread cards are checked against hard rules on their whole lines, are never shortlisted, and are
  read with one call when added to a week by hand.

### Planning
- `shortlist.ts` drops what no slot can safely take, scores the rest and keeps up to 40 dinner and
  15 lunch cards. `fill.ts` makes one `plan-meals` call for the week (plus the one batched retry),
  checks every ID and every written meal, and fills from code's scores, with a note, if the call
  fails.
- Library dinners store 3 alternates. AI-written lunches and dinners store none; a swap asks for
  one meal. **Something new** is on every slot.
- **Lunches** (`lunch.ts`, `bowl.ts`): stored picks, prep bowls, quick cards, and only then an
  AI-written lunch. A bowl made of preps that were cooked or added after the week was planned is
  offered ahead of the stored picks, since it wasn't on offer when they were made (this is what
  journey step 12 needs). Bowl portions are rough figures on each template, editable in Prep.
- **Packed lunch days** are in Profile. **Doesn't keep** and **Packs well** are switches in the
  card editor and are also set by the AI read.

### Extras
- `extras.ts`, `extra-actions.ts`, `/api/plan/extras/*`, `components/plan/Extras.tsx`: add to a
  meal, a day or the week, with the hard-rule check for the right people, servings, shopping,
  made/eaten with pantry deduction and undo, and macros.

### Schema
- `drizzle/0014_phase11.sql`: new tables for imports, deleted links and extras, and new columns
  with defaults. Cards from before this phase are read mains.

## Deviations and choices
- **Link normalization** also treats `http` and `https` as one, and keeps the query on a link with
  no path (`https://example.com/?p=123`), where the query is the only thing that says which recipe
  it is.
- **The 16 KB limit on an imported line is on the raw line**, dropped fields included. A line made
  big by instructions or raw page data is skipped as too big rather than trimmed.
- **A big library is listed short.** Past 300 cards, the list carries what search and a closed card
  need and a card is fetched when opened. API answers over 1 MB are streamed, because Vercel
  refuses an unstreamed response over 4.5 MB (checked against its Functions limits page).
- **FoodData Central on swaps**: none, per the budget, except for an imported recipe that has never
  been looked up, which is looked up when it is first planned.
- **An extra that is already made or eaten** and later breaks someone's rule is no longer shown for
  them, but its record is kept, since it has already come out of the pantry.
- **On a packed day the AI is told** that a lunch it writes must travel. Code can check the tag or
  the stored pick of a library card; it has no way to check a written meal for that.
- **Prompt versions** went up for the recipe reader (5) and `plan-meals` (6).

## What's mocked
- All AI (including batch mode), FoodData Central, YouTube and page fetching in every test and in
  the journey. The mock planner picks the top-scored IDs.
- Not tried against the real services or on real devices: the OpenAI Batch API, the new structured
  output schemas against a live model, the iPhone Shortcut, the bookmarks in Safari and Android
  Chrome, and streamed responses on Vercel. The first four are in `USER_TODO.md`.

## Added to USER_TODO.md
Run the migration before deploying; install the save button on each device; import the recipe file
(a small slice first) and again as it grows; go through Check these; set the kind of older cards
that are really extras; choose packed lunch days; time a real week's plan; check the rough bowl
portions.

## Tests under `tests/verifier/` that this phase makes out of date
Not edited by the builder; the verifier updated them in 39955a9. All 11 failed for the reasons the
plan lists under "Earlier checks this phase changes".

| File | Test | What it expects | Now |
|---|---|---|---|
| `phase5-planner.test.ts` | 8 safe library dinners with rules in the household: 0 AI calls, every meal from the library | 0 calls | 1 call that writes nothing |
| `phase5-planner.test.ts` | library path: cards holding the 3 urgent foods are added last and still used by Wednesday | 0 calls | 1 call |
| `phase5-planner.test.ts` | nothing already in the pantry (in other units, other case, plural) is on the list | 0 calls | 1 call |
| `phase5-planner.test.ts` | one bad option in a slot: still at most 2 calls, and two swaps of every AI slot then cost 0 calls | AI-written slots have 2 alternates | no alternates; each swap is 1 call |
| `phase5-fix1.test.ts` | end to end: a pork-free person and 8 'beef meatballs' cards: the plan shows the cards, no AI call | 0 calls | 1 call |
| `phase5-fix1.test.ts` | Done when (>=7 library dinners, 0 AI calls) still holds for a household with vegan, gluten-free, pork-free and nut rules | 0 calls | 1 call |
| `phase10-breakfast.test.ts` | with 2 in My breakfasts the week alternates them exactly and the AI isn't asked for breakfasts | 0 calls once dinners exist | 1 call (no breakfasts asked for) |
| `phase10-breakfast.test.ts` | one My breakfast plus a made baked-oatmeal batch plus 7 library dinners: no AI call | 0 calls | 1 call |
| `phase10-breakfast.test.ts` | 12 My breakfasts, a locked morning: plan and re-plan each finish in under 5 s, 0 AI calls, no consecutive repeat | 0 calls | 1 call |
| `phase10-breakfast.test.ts` | a planned (not made) batch puts its inputs on the list once, not once per morning | 0 calls (asserted before the list is looked at) | 1 call |
| `phase10-breakfast.test.ts` | lunch and dinner rows equal the phase-9 golden output across 8 states and 2 weeks | a lunch of its own may be any library dinner ("Bean tacos") | only a bowl, a lunch-tagged or 20-minute recipe, or a written lunch ("Black bean rice bowl") |

## Checks on the final code
- `npm run typecheck`: pass
- `npm run lint`: pass
- `npm test`: 2389 pass, 1 skipped, 0 fail (verifier tests included)
- `E2E_PORT=3217 npm run e2e`: 111/111 pass. It rewrites the verifier's `verifier-*.png`
  screenshots in this folder; those rewrites are not committed.
- `E2E_PORT=3217 npm run e2e:journey`: pass, steps 1 to 13
- Invariant 3: `npm run build` with placeholder values in the secret variables, then a grep of
  `.next/static` for those values and for the key names: no hits
- Invariant 5: screenshots at 375x812 in this folder (`save-*`, `import-*`, `week11-*`,
  `journey-12*`, `journey-13*`); the Phase 11 specs and the journey check width and tap targets
- Invariants 2, 4, 6 and 7 are covered by `tests/unit/{save,import,sorting,library-planning,extras}.test.ts`
  (hard rules over 50 randomized plans, invalid answers, planted directions, call counters)
