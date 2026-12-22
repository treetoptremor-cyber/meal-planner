# Weekly Meal Planner — v1 Build Plan

A personal web app built for phones first. You set up your household, dietary rules and pantry once. Each week you add new groceries, and the app plans breakfast, lunch and dinner for Monday to Sunday from what you have. It uses your saved recipe library first and AI to fill gaps, then gives you a shopping list, a pantry that updates as you cook, batch prep of basics such as grains, beans, stock and dressings, and basic macro tracking.

---

## 0. How this build runs

**Roles**
- **Builder (Sonnet):** writes the code, one phase at a time, in order.
- **Verifier (Opus):** checks each phase independently. It runs every command itself, adds tests (including adversarial ones), and never edits app code.

**Loop for each phase**
1. The builder builds and runs the phase's checks, commits as `phase-N: <summary>`, and writes `verification/phase-N/BUILD_NOTES.md` covering what was built, any deviations, and what is mocked.
2. The verifier checks every **Done when** item plus the global invariants (§3). It writes `verification/phase-N/REPORT.md` with PASS/FAIL for each item, evidence (command output, screenshot paths), and a numbered fix list for any FAIL.
3. On a FAIL, the builder fixes and the verifier checks again. After 3 failed rounds, log the problem in `verification/BLOCKERS.md` and move on to the next phase that doesn't depend on it.

**Phase dependencies:** every phase needs Phase 0. Phase 4 needs 3. Phase 5 needs 1–4. Phase 6 needs 5. Phase 7 needs 3, 5 and 6. Phase 8 needs 0–7. Phase 9 (batch prep, added after 0–8 passed) needs all of them. Phase 10 (breakfast) needs 0–9. Phase 11 (saving recipes while browsing, importing a recipe file, planning from the library, lunches and extras) needs 0–10. Phase 12 (the Déjeuner redesign) needs 0–11. Within it, 12a comes first and 12b needs it; 12c, 12d and 12e each need 12b, but not each other.

**Never wait for the user**
- No phase needs API keys, accounts or the user's source links to finish. Every external service sits behind an adapter with a mock (§2), and live mode turns on automatically when the env var is set.
- Anything that needs the user goes in `USER_TODO.md` (starting list in §6). Then keep going.
- Agents never create accounts, sign up for keys, or enter credentials.

---

## 1. Locked decisions

- **Users:** one user, one login behind a password gate. Hosted on Vercel and designed for phones first (375 px wide).
- **Household:** named people, each with their own hard rules, preferences and optional macro targets. For each meal you choose who is eating, plus a guest count.
- **Plan:** Monday to Sunday, breakfast, lunch and dinner, so 21 slots. Breakfast is always its own meal and rotates between a few options. By default lunch is leftovers from the previous dinner, and any day's lunch can switch to its own meal: a bowl from this week's preps, a quick library recipe, or an AI idea when neither fits (Phase 11). Some weekdays can be marked as packed lunches. Extras (sides, sauces, dressings, breads, snacks, desserts) can be added to a meal, a day or the week, but are never planned as a meal on their own (Phase 11). Monday lunch is leftovers from the previous week's Sunday dinner. It gets its own idea only in the very first week, or when that Sunday dinner was skipped.
- **Engine:** the recipe library comes first. Code narrows it to safe, well-scored cards, one AI call a week picks from them by ID, and the AI writes new meals only where the library has a gap (Phase 11). Every meal shows where it came from: a library link, or "AI".
- **Meal cards:** short ideas (name, 1–2 lines, key ingredients). Rough amounts are stored behind the scenes and shown when you tap a card.
- **Hard rules** (allergies, never-eat foods, strict diets) are enforced in code, not just in the AI prompt.
- **Library:** paste a blog or YouTube link to get a short idea card with a link back, or save the recipe you're reading with a save button in your own browser, or import a recipe file you've collected, which the app reads without fetching anything (Phase 11). Meal types come from the recipe's keywords first. Never store full cooking instructions.
- **Pantry:** filled at onboarding from photos or a typed list (AI parses, the user confirms). It updates itself when a meal is marked cooked, and shopping items you check off are added to it.
- **Nutrition:** USDA FoodData Central (FDC) values per 100 g, multiplied by AI-estimated grams. Tracking covers planned meals you ate, plus a quick log for other food.
- **AI:** OpenAI API, called only from the server.
- **Batch prep:** make food ahead (grains, legumes, stock, dressings, sauces, proteins, roasted vegetables, pickles, ferments). The week is planned around the preps you choose. Each prep is a template with swappable inputs, so rice can become farro and black beans can become chickpeas. What you make goes into the pantry, and the planner uses it.
- **API calls are batched and cached.** This is a requirement, not an optimization: every external call goes through the cache layer and must stay within the call budgets in §2a.

**Defaults** (easy to change later): the week starts Monday; US units with a metric toggle; macros are kcal, protein, carbs, fat and fiber; spices, oils and condiments are "staples" tracked as in/low/out rather than by amount, and cooking doesn't subtract from them.

---

## 2. Architecture

- **App:** Next.js (App Router, TypeScript strict) with Tailwind, deployed on Vercel.
- **Database:** Postgres through Drizzle ORM. Local dev and tests use PGlite (no Docker, no account). Production uses Neon from the Vercel Marketplace (`DATABASE_URL`).
- **Adapters:** each has a `live` and a `mock` version. The mock is used when the adapter's env var is missing or `MOCK_EXTERNAL=1`.
  - `ai`: structured output (JSON schema) from the provider named by `AI_PROVIDER`; only OpenAI, through its SDK, is built so far. Every response is validated with zod. The model comes from `AI_MODEL` and the key from `AI_API_KEY`; neither provider nor model has a default in code. The builder checks the provider's docs for a current model that accepts images. The mock returns fixtures.
  - `nutrition`: FDC food search and food details, with results cached in the database. The mock uses fixtures for about 30 common foods. If FDC still accepts api.data.gov's `DEMO_KEY`, `smoke:live` can use it until a real key exists.
  - `storage`: Vercel Blob for photos. The mock writes to local disk.
  - `fetcher`: fetches library links on the server. It allows only http/https, blocks private, localhost and metadata IPs, and caps requests at 10 s and 2 MB. The mock serves saved fixture pages.
  - `youtube`: YouTube Data API v3 (title and description) when `YOUTUBE_API_KEY` is set. Otherwise oEmbed (title and channel only).
- **Auth:** `APP_PASSWORD` is checked once, then a signed httpOnly cookie (`SESSION_SECRET`) keeps you logged in. Middleware guards every page and API route except login.
- **AI call log:** every AI call records its purpose, tokens, latency and whether it succeeded, in `ai_calls`.
- **Test fixtures** are written by us. Never copy content from real websites into them.

**Data model (minimum)**
- `people`: name, is_primary, hard_rules[{label, terms[]}], preferences {diet, dislikes, cuisines}, macro_targets (optional)
- `settings`: units, week_start, max cook minutes (weekday and weekend), equipment[], leftovers_default, my_breakfasts[card_id], packed_lunch_days[] and save_key (Phase 11)
- `pantry_items`: name, normalized_name, category, kind (tracked|staple), qty, unit, grams, status (in|low|out), added_at, use_by, source
- `ingredient_foods`: normalized_name → fdc_id, description, nutrients per 100 g, user_confirmed
- `library_cards`: title, summary, source_url, source_type (blog|youtube|seed|manual), creator, ingredients[{name, qty, unit, grams}] per serving, tags, cook_minutes, meal_types, note, macros_per_serving. From Phase 11 also: source_type import; whether it was saved from the browser; whether the AI has read it yet; the normalized link; the original ingredient lines; keywords and category as given; course (main|side|sauce|dressing|condiment|bread|baked|snack|dessert|drink|other); whether it's on Check these and why; whether the user has edited it; and a hash of the imported line
- `imports` (Phase 11): file name, started and finished, counts (new, already in the library, filled in, skipped), skipped lines with reasons, and the batch job's ID and status. Links the user deleted from imported cards are remembered, so a re-import doesn't bring them back
- `plan_extras` (Phase 11): plan_id, card_id, date (none for the whole week), slot (none for the whole day), attendees[], servings, status (planned|made|eaten|skipped), deductions, undone_at
- `plans`: week_start
- `plan_meals`: date, slot (breakfast|lunch|dinner), kind (idea|leftover), leftover_of, card_id or ai_idea, source, attendees[], guests, servings, locked, status (planned|cooked|eaten|skipped), macros_per_serving
- `shopping_items`: plan_id, name, qty, unit, section, checked
- `cook_events`: plan_meal_id, deductions, undone_at
- `intake_logs`: person_id, date, plan_meal_id (optional), text (optional), servings, macros, is_estimate
- `ai_calls` (including a `cached` flag)
- `prep_recipes`: name, kind (grain|legume|stock|dressing|sauce|protein|roasted_veg|pickle|ferment|other), method, inputs[{name, qty, unit, grams}] for one batch, main_input, yield_grams, minutes, fridge_days, freezer_days, note
- `prep_batches`: recipe snapshot, scale, status (planned|made), storage (fridge|freezer), made_at, pantry_item_id, deductions, undone_at
- `pantry_items` also records what a prepped item was made from (Phase 9)
- `api_cache`: key, service, purpose, response JSON, created_at, expires_at, hit_count

---

## 2a. API calls: batch and cache (required)

**Batching: one call per user action, not one per item**
- Each AI call does all the work for that action at once. For example, a pantry parse also returns category, staple flag, grams and use-by for every item. A library extraction also returns grams and FDC search queries for every ingredient.
- Several photos or several links submitted together go in one call (up to 5 links per call; split if the content is too big).
- When a plan is generated, each library dinner comes with 3 alternate card IDs and each lunch with 3 picks for a lunch of its own, so swaps and lunch switches need no new call. AI-written lunches and dinners come without alternates, because most would never be seen; swapping one makes a call for one meal (Phase 11). Breakfast options keep 2 alternates.
- Quick log returns a fallback estimate up front, so a failed FDC match never triggers a second AI call.
- Retries are batched too: all rejected plan slots go in one retry call.
- FDC: look up each unique ingredient once, and fetch food details in batches (the multi-ID `foods` endpoint, up to 20 per request).
- YouTube: one `videos.list` request for up to 50 video IDs.
- An import sends one batch job for all its recipes not already read, up to 10 recipes per request inside it, never one call per recipe (Phase 11).
- Background bulk work (reading imported recipes, library seeding, re-matching ingredients after a prompt change) may use the provider's batch mode where the AI adapter supports one, which is asynchronous and cheaper.

**Caching**
- Every external call (the `ai`, `nutrition`, `fetcher` and `youtube` adapters) goes through one cache layer backed by `api_cache`. The key is a sha256 of service + purpose + model + prompt_version + normalized input.
- Inputs are normalized before hashing: lowercase, trimmed, singular ingredient names, sorted lists. Images are keyed by the hash of their bytes.
- How long entries last:

  | What | Kept for |
  |---|---|
  | FDC foods and matches | 180 days |
  | Hard-rule terms (shared across people, keyed by the rule's label) | No expiry |
  | YouTube metadata | 30 days |
  | Fetched pages | 30 days |
  | AI parse and extraction results | Until `prompt_version` changes |

- Identical requests that arrive at the same time share one in-flight promise.
- Prompts put stable content (instructions, schema, household rules) first and changing content last, so OpenAI's automatic prompt caching can reuse the shared start of the prompt.

**Call budgets** (the verifier measures these with mock call counters)

| Action | OpenAI calls | Other calls |
|---|---|---|
| Add to pantry (any number of items or photos) | 1 | none |
| Expand hard rules (all people) | 1, only for rules not yet cached | none |
| Add library links (up to 5 at once) | 1 | FDC only for uncached ingredients; details in batches of 20 or fewer |
| Generate a plan | 1, plus 1 batched retry if needed | FDC only for new ingredients |
| Swap a meal (from the Swap list or Choose for me, Phase 12) | 0 | none |
| Something new on a slot | 1 (returns 1 meal) | none |
| Set a portion size (Phase 12) | 0 | none |
| Switch a lunch to its own meal | 0, or 1 when only an AI-written lunch fits | none |
| Save a recipe from the browser | 1 | FDC only for uncached ingredients; no page fetch |
| Import a recipe file (any size, any number of times) | 1 batch job for every recipe not already read with the same content and prompt version, up to 10 recipes per request inside it; none when nothing is new | no page fetch; FDC waits until a card is planned or opened |
| Read again after a failed request | 1 request per 10 unread recipes | none |
| Add an extra to a meal, day or week | 0, or 1 when the card is unread | FDC only for uncached ingredients |
| Quick log | 1 | FDC only for uncached ingredients |
| Type in breakfasts (any number at once) | 1 | FDC only for uncached ingredients |
| Add, swap, scale or make a batch prep | 0 | FDC only for uncached ingredients |
| Any exact repeat of an earlier input | 0 | 0 |

---

## 3. Global invariants (the verifier checks these every phase)

1. `npm run typecheck`, `lint`, `test` and `e2e` all pass with no network access and no keys.
2. No meal that breaks the hard rules of anyone eating it ever reaches the UI.
3. No secret reaches the browser. Grep the client build output (`.next/static`) for key names and values.
4. Every AI response is validated against its schema. An invalid response gets one retry, then a clear error state; the app doesn't crash.
5. At 375×812 there is no horizontal scrolling and tap targets are at least 44 px. Screenshots go in `verification/phase-N/`.
6. Full recipe instructions are never stored anywhere.
7. Every action stays within its call budget in §2a, and repeating an identical input makes zero new external calls. Measure this with the mock adapters' call counters.

---

## 4. Phases

### Phase 0: Foundation
**Build:** git repo; Next.js scaffold; Drizzle, PGlite and migrations; the five adapters with mocks, each exposing a call counter; the shared cache layer from §2a (`api_cache`, key normalization, in-flight dedupe); the password gate; scripts `dev`, `typecheck`, `lint`, `test` (Vitest), `e2e` (Playwright, phone viewport) and `smoke:live`; `.env.example`; and `USER_TODO.md` copied from §6.
**Done when:**
- From a fresh clone with no env vars, `npm i && npm test && npm run e2e` passes.
- Login rejects a wrong password and accepts the right one.
- Requests to pages and API routes without a session are blocked.
- `smoke:live` skips each service that has no key and says which ones it skipped.
- Cache layer tests pass: a repeated call is a cache hit; equivalent inputs ("Carrots " and "carrot") share one key; 5 concurrent identical calls make 1 underlying call; bumping `prompt_version` causes a miss; expired entries are refetched.

### Phase 1: Household and onboarding
**Build:** an onboarding wizard plus an editable Profile page covering:
- people (add, remove, rename; exactly one primary)
- hard rules, preferences and optional macro targets for each person
- units, cook-time limits, kitchen equipment, and the leftovers default

Each hard rule expands into a list of ingredient terms to match against. The code ships starter lists for the 9 major US allergens and common diets (vegetarian, vegan, gluten-free, pork-free and so on). AI suggests extra terms, and the user can review and edit the list.

**Done when:**
- The wizard can be completed at phone size.
- Every value survives a reload and can be edited afterwards.
- A "sesame" rule produces terms that include tahini.
- Deleting a person removes their rules from future plans.
- Expanding rules for 3 people with 6 rules makes 1 AI call; adding a person whose rules are already cached makes 0.

### Phase 2: Pantry
**Build:** a pantry list grouped by category. Items can be added three ways: typed free text (AI turns it into items), a photo (upload, then AI reads the image into items), or manually. Typed and photo results go to a review screen, and nothing is saved until the user confirms. AI estimates grams and a use-by date for each item. Staples use in/low/out.
**Done when:**
- "3 carrots, bunch of kale, 1 lb ground turkey, cumin" becomes 4 correct items, with cumin as a staple.
- A photo fixture produces a list the user can edit.
- Cancelling the review saves nothing.
- Editing and deleting items work.
- Items sort by use-by date.
- A 20-item typed list makes 1 AI call, 3 photos together make 1 AI call, and re-uploading the same photo makes 0.

### Phase 3: Nutrition engine
**Build:** matching each ingredient to an FDC food. AI suggests a search query and a gram amount; code searches FDC, prefers Foundation and SR Legacy foods, and caches the match in `ingredient_foods`. Macros are computed as the sum of grams ÷ 100 × each food's per-100 g values. A screen lets the user see and correct a match.
**Done when:**
- Computed macros match the fixture FDC values to within 1%.
- The cache prevents repeat lookups (check the mock's call count). A recipe with 25 uncached ingredients makes one search per unique ingredient and fetches details in 2 batched requests.
- Energy is still found for Foundation foods, which may report it under a different nutrient ID than usual.
- Ingredients with no match are flagged, never counted as zero.

### Phase 4: Recipe library
**Build:**
- **Blog links:** fetch the page and read its schema.org `Recipe` JSON-LD (ingredients, times, cuisine, category). If the page has none, AI extracts the same details from the page text.
- **YouTube links:** get the title and description (Data API) or the title only (oEmbed), and AI extracts the details.
- **Each link becomes a card** with: title, a summary of at most 2 sentences in our own words, ingredients with per-serving amounts and grams, tags, cook time, source link, creator, and macros from Phase 3.
- **If extraction fails**, open a blank, editable card that keeps the link.
- **Library list** with search and filters; cards can be edited and deleted.
- **Optional seeding:** read the terms of TheMealDB and Spoonacular. Build an importer only for a source whose terms allow storing its data; otherwise note it in `USER_TODO.md`.

**Done when:**
- A blog fixture with JSON-LD becomes a correct card.
- A blog fixture without JSON-LD becomes a card through AI extraction.
- A YouTube fixture becomes a card in both modes (Data API and oEmbed).
- `file://`, `http://localhost`, `169.254.169.254` and a 10 MB page are all rejected.
- No stored record contains instruction text.
- 5 links pasted together make 1 AI call, 3 YouTube links make 1 `videos.list` request, and pasting a link again makes 0 calls.

### Phase 5: Weekly planner and shopping list
**Build:**
1. **Plan my week** opens with a quick "anything new?" step that reuses Phase 2's typed and photo input, then generates the plan.
2. **Who a meal must be safe for:** the hard rules of everyone eating it. For a dinner whose leftovers make the next day's lunch, include that lunch's eaters too. For Sunday dinner, that lunch is next Monday's, so assume the usual eaters until next week is planned.
3. **Dinners come from the library first.** Code filters out cards that break the hard rules, then scores the rest on how much of the pantry they use, earliest use-by dates, preferences, cook time and variety (no repeat of the main protein or cuisine on back-to-back days).
4. **Lunches** are leftovers of the previous dinner, so that dinner's servings = dinner eaters + next lunch's eaters + guests. Every Sunday dinner is cooked with extra servings for next Monday's lunch. Monday lunch gets its own idea only when there's no previous week's plan or its Sunday dinner was skipped. Any lunch switched off leftovers gets its own idea, and if its source dinner hasn't been cooked yet, that dinner's servings drop to match.
5. **AI fills the gaps.** All empty slots go to one OpenAI call with the pantry, the rules and the meals already chosen. It returns structured meals with ingredient amounts, plus 2 alternates for each slot.
6. **AI meals are checked in code** against the hard rules, alternates included. Every rejected slot goes into one batched retry call; a slot that fails again is marked "needs a pick". Swaps use the next-best library card or a stored alternate before making any new call.
7. **Shopping list** = ingredients needed minus what's in the pantry (compared in grams when units differ), plus staples marked low or out, grouped by store section.
8. **UI:** a week view of day cards, each with lunch and dinner. Tapping a meal shows its amounts and macros. Each slot can be swapped, locked, switched between leftovers and its own idea, and have its eaters and guests changed. A "re-plan unlocked" button regenerates everything not locked. Any change to a meal recalculates servings and the shopping list.

**Done when** (with mocked AI):
- When the library fixtures cover at least 7 dinners, the AI is not called.
- With an empty library, the AI fills every slot in exactly 1 call (2 if a retry is needed).
- The first two swaps of an AI-filled slot make 0 calls.
- 50 randomized plans with peanut, shellfish and vegetarian rules contain zero violations. This includes mock AI responses that deliberately sneak in forbidden or compound ingredients (pesto, fish sauce, Worcestershire, ghee).
- The 3 pantry items with the earliest use-by dates are used by Wednesday.
- Switching a lunch between leftovers and its own idea updates the dinner's servings and the shopping list.
- Week 2's Monday lunch is leftovers of week 1's Sunday dinner, and that dinner's servings include it. In the first week, Monday lunch is its own idea.
- Nothing already in the pantry appears on the shopping list.
- Locked meals survive a re-plan.

### Phase 6: Cooking and pantry auto-update
**Build:**
- **Cooked**, on a dinner or any meal that is its own idea, shows a preview of what comes out of the pantry (scaled to the servings cooked, including leftovers). The user can edit it, then confirms, and the pantry updates.
- Leftover lunches deduct nothing, because their ingredients were counted at dinner.
- Cooking can be undone, and **Skipped** deducts nothing.
- Amounts never go below zero, and items that reach zero are removed. Staples are never deducted; instead the app asks "running low?".
- Checking off a shopping item adds it to the pantry with grams and a use-by date.

**Done when:**
- Cooking a meal leaves exactly the expected pantry amounts.
- Undo restores them exactly.
- Mixed units (cups and grams) deduct correctly.
- Checking off "2 lb chicken thighs" adds it to the pantry.

### Phase 7: Nutrition tracking
**Build:**
- Marking a meal **Cooked**, or a leftover lunch **Ate it**, logs one serving for each person eating it. Who ate and how many servings can be edited.
- **Quick log:** the user types food such as "2 eggs and toast" or "burrito bowl from a restaurant". AI breaks it into ingredients and grams, and FDC supplies the macros. Dishes that can't be matched get an AI estimate, labeled "estimate".
- A daily view for each person (with a switcher that defaults to the primary person) shows totals against their targets, plus a 7-day summary.

**Done when:**
- Daily totals equal the sum of the logged entries.
- Editing servings updates the totals.
- Estimates are clearly labeled.
- A person without targets sees totals only.
- A quick log entry makes 1 AI call even when the FDC match fails, and logging the same text again makes 0.

### Phase 8: Hardening and deploy-ready
**Build:** loading states for every AI call (with progress shown during plan generation), friendly errors with a retry button, empty states, a basic rate limit on AI routes, Vercel config if needed, and a README covering setup, env vars and going live.
**Done when:**
- The verifier runs the final acceptance test (§5) with mocks and it passes.
- A full security pass finds no problems: auth on every route, the fetcher's address blocking, no secrets in client code, and type and size limits on uploads.
- `npm run build` succeeds.

The deploy itself waits in `USER_TODO.md`.

### Phase 9: Batch prep
**Build:**
- **A Prep screen** with starter templates the user can copy, edit and delete: grains (white rice, brown rice, farro, quinoa, barley), legumes from dry (black beans, chickpeas, lentils, white beans), stocks (chicken, vegetable, beef) and dressings or sauces (vinaigrette, lemon tahini, yogurt herb).
- **Modular inputs.** Changing a template's main input (rice to farro, chickpeas to black beans) updates the water, yield, time and keeping time from a built-in table in code. Any other grain, legume or ingredient can be typed in: it gets the kind's defaults, which are marked as guesses and can be edited. Any other input can be added, removed or swapped, and the user can make a template from scratch.
- **Batch size** scales every input and the yield. When this week's plan uses what the template makes, offer the amount those meals need.
- **Plan a batch:** inputs the pantry lacks join this week's shopping list.
- **Made it:** preview and edit what comes out of the pantry (as in Phase 6), choose fridge or freezer, then add the result to the pantry with its weight, a use-by date and what it was made from. It can be undone.
- **The planner and shopping list use prepped food.** A prepped grain or legume covers the dry ingredient at the right ratio (cooked weight is not dry weight), stock covers stock or broth of the same kind, and a dressing or sauce covers its own name. Prepped food counts toward use-by scoring, and cooking a meal deducts it.
- **Hard rules follow the contents.** A meal that uses prepped food is also checked against everything that went into it, for everyone eating it, including the next day's leftover lunch. This applies to library meals, AI meals, alternates, swaps and meals already planned. A prepped item whose name hides an ingredient ("house dressing" made with tahini) must still be caught. The Prep screen warns when a batch breaks someone's rule.
- **Nutrition:** grains and legumes count as their dry equivalent, dressings and sauces as the sum of their inputs, and stock as the matching FDC food, not the sum of what was strained out.
- **No cooking instructions** are stored (invariant 6): inputs, amounts, yield, times, keeping days and a short note only.
- Keeping times follow current official US food-safety guidance (check the source and cite it in BUILD_NOTES). Dry kidney beans carry a visible warning that they must be fully boiled.

**Added from the user's answers** (these override anything above that differs):
- **Plan around my preps.** Preps are chosen first. **Plan my week** includes a step to pick this week's preps (new, already planned, or already made and in the pantry), and the week is built to use them up: library picks and the one AI plan call both favor them, each is placed on days before its use-by date, and a prep not yet made counts from the day it is planned for. The week view says which meals use which prep, and names any prep (or leftover amount) that no safe meal could use. "Re-plan unlocked" and swaps keep favoring them. Hard rules always win over using a prep. The call budget for generating a plan is unchanged.
- **Cooking method.** The user's equipment is stovetop, oven, pressure cooker and rice cooker. Each template has a method, limited to the ones that make sense for it, and changing the method updates water, time and yield from the table. Default to the household's equipment. No slow-cooker figures are needed.
- **More starter templates:** cooked proteins (chicken thighs or breast, baked tofu, hard-boiled eggs), roasted vegetables (sheet-pan mixes with swappable vegetables, in the oven), quick pickles (red onion, cucumber) and ferments (sauerkraut, with other vegetables swappable). These are modular in the same way.
- **Safety for the new kinds:** official keeping times and safe cooking temperatures for proteins, shown as a short note. Ferments keep their salt-to-vegetable ratio when scaled, warn when edited below the safe minimum, take days rather than minutes, and are not usable by the planner until ready. Quick pickles are refrigerator pickles only; nothing here is shelf-stable canning.
- **Directions:** amounts and times only. No steps.
- **"Already cooked" switch (added after three verification rounds kept finding misreadings of item names).** On Made it, every pantry item taken for a batch's main ingredient (including stand-ins from "Used something else?") shows a switch: "Already cooked" or "Dry / raw". The code guesses the starting position from the item's name and unit, but **the switch is what counts**: the ratio, pantry cover, shopping and nutrition follow it, and the code never overrides it. The guess is also fixed for the wordings the verifier found: "can of …" and "(15 oz can)" are canned; "dried", "dry" and "uncooked" stay dry whatever the unit (a jar of dried beans); "par-boiled", "par boiled" and "parboiled" are dry; "microwave rice pouch" counts as a ready-to-eat stand-in for rice. Batches made through the API without the switch use the guess.

**Done when:**
- A starter template can be switched from rice to farro, and from chickpeas to black beans, and the amounts, yield and keeping time update.
- A typed-in input that isn't in the table (for example, freekeh) can be saved, planned and made.
- A planned batch puts exactly the missing inputs on the shopping list, and removing it takes them off.
- Making a batch leaves exactly the expected pantry amounts and adds the result; undo restores them exactly.
- With enough cooked rice in the pantry, rice isn't on the shopping list; with too little, only the dry shortfall is.
- With a sesame rule, no planned meal, alternate or swap uses a tahini dressing, including one renamed to hide it.
- Batch prep makes 0 OpenAI calls, and repeating an action makes 0 new external calls.
- Every screen works at 375×812, and §5 still passes.
- With preps chosen and an empty or suitable library, every safe prep is used by at least one meal before its use-by date, still within 1 AI call (2 with a retry). A prep no one can safely eat is named as unused, and no meal uses it.
- On Made it, flipping the "Already cooked" switch on any taken main-ingredient item changes the ratio, the weight the field starts from, and later shopping, pantry cover and nutrition, whatever the item is named. A wrong guess can always be corrected with the switch.
- Switching beans or rice between stovetop and pressure cooker (or rice cooker) updates water and time.
- A protein, a roasted vegetable mix, a quick pickle and a ferment can each be planned and made; the ferment isn't used before it is ready.

---

### Phase 10: Breakfast
**Build:**
- **A breakfast slot on every day**, Monday to Sunday, so a week is 21 slots. The week view shows breakfast, lunch and dinner in that order.
- **Always its own meal.** Breakfast is never leftovers and can't be switched to leftovers. The dinner → next-day lunch rule is unchanged, so no dinner's servings include a breakfast.
- **Breakfasts rotate between a few options.** The week never repeats the same breakfast two mornings running while 2 or more safe options exist. Repeating across the week is expected (eggs and chicken links every other day, oatmeal in between). The main-protein and cuisine variety rule doesn't apply to breakfast, and breakfasts don't count against it for lunch or dinner. Locked breakfasts stay put and the rotation works around them.
- **My breakfasts:** a saved list of the options to rotate, kept from week to week and editable from the week view and during **Plan my week**. Add to it by **searching the library** (any card can be picked) or by **typing one in**. The same search-or-type picker can also set any single morning.
- **Typed breakfasts:** one OpenAI call turns everything typed at once into names, ingredients, amounts and grams. The user reviews and edits them, nothing is saved until confirmed, and each is saved as a manual library card tagged breakfast. It needs at least one ingredient, and it is checked against hard rules like any other card.
- **Order of filling:** the user's breakfasts and this week's prepped breakfasts come first. With 2 or more of those that are safe, rotate only them. With fewer, top up to 3 options from library cards tagged breakfast, and ask for any still missing in the same OpenAI call as the rest of the week, with the same 1 batched retry. The AI is asked for options, not for 7 separate mornings, and each comes with 2 alternates. Automatic filling uses only cards tagged breakfast, and a card tagged only breakfast never fills lunch or dinner.
- **Batch-prep breakfasts:** starter templates for baked oatmeal and egg muffins, and any template the user marks as a breakfast. A batch yields a number of portions and can fill that many breakfasts, or more than one when scaled, on days before its use-by date. Its raw ingredients are deducted once, at **Made it**, and appear on the shopping list once, for the batch. Cooking a breakfast filled from it takes only that meal's portions out of the prepped item, and undo puts them back.
- **Everything else works as for lunch and dinner:** hard rules (the contents of a prep included), who is eating and guests, swap (that morning only), lock, re-plan unlocked, the shopping list, cooking deductions, skip, **Who ate** and the diary. Existing call budgets (§2a) are unchanged; typing in breakfasts adds one.
- **Weeks planned before this phase** still open and work. Re-planning one adds its breakfasts without touching locked, cooked, eaten or skipped meals.
- Add to `USER_TODO.md`: time a real 21-slot plan (empty library, live OpenAI) against the 300-second limit.
- No cooking instructions are stored (invariant 6). Keeping times follow current official US food-safety guidance, cited in BUILD_NOTES.

**Done when** (with mocked AI):
- A new week has 21 slots, with a breakfast on each of the 7 days, and no breakfast is leftovers or offers to be.
- With an empty library, one call fills every empty slot, breakfasts included (2 with a retry).
- With 2 breakfasts in **My breakfasts**, the week alternates them and the AI isn't asked for breakfasts.
- With none chosen and an empty library, the one plan call brings 3 breakfast options that rotate across the 7 mornings.
- Randomized plans never repeat a breakfast on consecutive mornings while 2 or more safe options exist.
- A breakfast found by searching the library and a typed one can each join **My breakfasts** and be set on a single morning. Typing several at once makes 1 AI call, repeating it makes 0, and cancelling the review saves nothing.
- A typed or searched breakfast that breaks an eater's rule is never placed for them, and the app says why.
- When the library and preps cover every slot that needs its own meal, the AI is not called.
- A batch of baked oatmeal fills more than one breakfast. Its ingredients leave the pantry once, and cooking each of those breakfasts takes only portions of the batch; undo restores them exactly.
- Randomized plans with peanut, sesame, dairy and vegetarian rules put no violating meal, alternate or swap in any breakfast slot, including mock AI responses that sneak in compound ingredients and a prep renamed to hide one.
- Swap, lock and re-plan work on a breakfast, and its first two swaps after an AI fill make 0 calls.
- Cooking a breakfast leaves the expected pantry amounts, and **Who ate** and the diary include it.
- Leftover lunches and dinner servings come out the same as before this phase.
- A 14-slot week from before this phase still opens, and the migration loses nothing.
- Every screen works at 375×812, and §5 passes.

**Earlier checks this phase changes:** Phase 5's "at least 7 dinners" case now also needs the breakfasts covered, and tests that expect 14 slots now expect 21. The builder lists any test under `tests/verifier/` that this makes out of date in BUILD_NOTES and doesn't edit it. The verifier updates those tests, changing only what this phase changes.

---

### Phase 11: Save recipes while browsing, import a recipe file, planning from the library, lunches and extras
Added after phases 0–10 passed, from a first-principles review with the user. Where this phase differs from an earlier phase or from §1–§2a, this phase wins.

**Why:** a recipe from the user's own library beats an AI-written meal. It links to a tested recipe to cook from (the app never stores directions), its ingredient list is the page's own, so shopping and hard-rule checks are accurate, and it is food the household chose. So the library becomes the menu. Code narrows it, one AI call a week chooses from it by card ID, and the AI writes new meals only where the library has a gap. Picking by ID keeps the answer short, so alternates cost almost nothing and the plan comes back in seconds.

Recipes get into the library in two ways, and both stay:
- **Saving them while browsing:** a save button reads the page the user is already looking at, in their own browser. Sites that block automated fetching don't matter, and every card is a recipe the user chose.
- **Importing a recipe file** the user has collected (JSON Lines, one recipe per line; the user's Bon Appétit file is the first, and it will grow to thousands of recipes). The app reads the file and fetches nothing.

The app itself never crawls a recipe site.

Side dishes, sauces, dressings, breads, baked goods, snacks and desserts are kept as **extras**. The planner never makes one a meal on its own; the user adds them to a meal, a day or the whole week.

**Build: save recipes while browsing**
- **A save button that runs on the recipe page, in the user's own browser.** One small script reads the page's schema.org Recipe data (including inside `@graph` and in arrays) and keeps only the name, ingredient lines, yield, prep, cook and total time, category, cuisine, keywords, author and the page's canonical link. It never takes the instructions or the description.
- **No Recipe data on the page:** if the user has selected text, such as the ingredient list, the script sends that instead, and the app keeps only its ingredient-like lines (the existing `ingredient-text.ts` rules). Otherwise it sends the title and link, nothing is saved, and the app says to select the ingredient list and tap the button again.
- **Getting the data to the app.** The script opens the app's `/save` page in a new tab, with the data in the address's `#` fragment. Opening a page isn't blocked by the recipe site's security policy the way a direct request can be, and a fragment never reaches any server's logs. The whole script lives inside the button, because a recipe site's policy would block loading it from elsewhere, and it stays under 4 KB.
- **One button, installed three ways**, from a **Set up the save button** page in the Library, with a copy button and steps for each:
  - **iPhone and iPad:** an Apple Shortcut in Safari's Share Sheet that runs the script with "Run JavaScript on Web Page" and opens the app. Give step-by-step instructions to build it (agents can't publish iCloud shortcut links), and offer the same script as a Safari bookmark too.
  - **Mac or PC:** a bookmark to drag to the bookmarks bar.
  - **Android Chrome:** a bookmark, run by typing its name in the address bar.
- **Saved instantly, with undo.** `/save` sends the data to the server and shows "Saved: <title>" with the number of ingredients and the meal types, **Undo** (deletes the card), **Edit**, and a way back to the recipe. A link already in the library shows "Already saved" and the card instead. A link that is a blank card, such as a pasted link the site blocked, gets that card filled in rather than a duplicate.
- **A save key stops other sites from adding cards.** The button carries a key from settings. `/save` saves instantly only with the right key; without it, it asks "Save this recipe?" first. **New save key** in settings replaces the key, and the user installs the button again.
- **Logged out:** `/save` keeps the data in the browser, sends the user through login and finishes the save afterwards. The data is cleared from the address bar once read. The `/save` page itself may need to open without a login, as a shell that holds no library data; every API route stays guarded.
- **One AI call per save** reads the ingredient lines through the existing recipe reader (the `recipe-data` path: names, amounts, grams, search terms and summary, plus meal types and course where the keywords leave them open; see "Meal types and courses from keywords" below), cached like any extraction, then nutrition as for any card. The server treats the data like a fetched page: validated with zod, limited to 16 KB, directions stripped again. No page is fetched. If the AI call fails, the card is still saved with its ingredient lines and marked unread, and **Read again** reads those stored lines without fetching the page.
- **Pasting links stays** as in Phase 4. A pasted link the site blocks becomes a blank card saying "This site blocks the app. Open it and use the save button", with a link that opens the page.

**Build: import a recipe file**
- **Library → Import a file** takes a JSON Lines file, one recipe per line (a JSON array of the same objects works too). Each line may have `url`, `title`, `ingredients` (a list of lines), `yield`, `total_time`, `prep_time`, `cook_time`, `category`, `cuisine`, `keywords` and `author`. Every other field is dropped and never stored, including instructions, descriptions and any raw page data. No page is fetched for an imported line.
- **Big files, in chunks.** The file will grow to thousands of recipes (about 1 KB each). The browser reads it and sends it in chunks of a few hundred lines, so no request comes near the hosting limits (Vercel's 4.5 MB request body, 300 s per route). Each chunk is checked line by line with zod: the same 16 KB-per-recipe limit as the save button, http/https links only, and directions stripped from ingredient lines.
- **Every line is accounted for.** The import ends with a summary: new cards, already in the library, filled in, and skipped with the reason (bad JSON, no link or title, unsafe link, too big). The list of skipped lines can be downloaded. A line with a title and link but no ingredients, such as one a site's block cut short, becomes a blank card marked "No ingredients yet", for the save button or a later import to fill in.
- **Importing the file again is safe.** The user will re-import the same file as it grows. Links are normalized (lowercase host, no query, fragment or trailing slash), so the file, the save button and pasted links all recognize the same recipe. A link already in the library is left as it is, unless its card is blank or unread, in which case the line fills it in. A card the user has edited is never changed by an import. A card the user deleted stays deleted when the file is imported again, unless they choose to bring deleted recipes back. Re-importing an unchanged file adds nothing and sends nothing to the AI.
- **The AI reads every import, in one batch.** Code doesn't split the ingredient lines of imported recipes. On real Bon Appétit lines it got too many names wrong: "skinless" for chicken thighs, "large" for kale, "light" for brown sugar, "thai" for basil. Once the upload finishes, the import sends **one batch job** holding every recipe in it that hasn't already been read with the same content. It goes through the recipe reader, and each recipe gets:
  - ingredient names, amounts, units, grams and search terms, with each original line kept beside them
  - a summary in our own words
  - servings, read from the yield
  - minutes, read from the times
  - meal types and course where the keywords leave them open (below)
  - cuisine when blank
  - whether it keeps and reheats well, and whether it packs well
- **One job, small requests inside it.** One AI response can't hold thousands of recipes, since each needs about 550 output tokens. So inside the job, recipes are grouped up to 10 per request, split further if too big.
  - **With batch mode:** where the AI adapter supports the provider's batch mode, the whole import is one submission. That's usually cheaper, and results are collected when they're ready. The import screen shows progress, and the app checks for results whenever the Library or the import screen is open.
  - **Without it:** the same requests run as ordinary calls, a few at a time while the import screen is open, and they can stop and resume.
- **Cached wherever possible.**
  - Each request's result is cached by its recipes' content and the prompt version. A recipe already read is never sent again, even when the file is re-imported or a deleted card comes back.
  - Prompts put the fixed instructions and schema first, so the provider's prompt caching can reuse them across requests.
  - A request that fails leaves its recipes unread, and **Read again** on the import screen sends only those.
- **While a recipe waits to be read**, it can be browsed, searched and edited, showing its original lines. The weekly planner shortlists only read cards, so shopping lists, pantry matching and nutrition use the AI's ingredient names. Adding an unread card to a plan by hand reads it first, with 1 AI call for that card. Any hard-rule check on an unread card matches against its whole original lines.
- **Nutrition for imported cards waits** until a card is first planned or opened, so thousands of imports don't make thousands of FDC lookups. Unique ingredients are still looked up once and in batches (§2a).

**Build: meal types and courses from keywords**
- **Keywords come first, categories second.** One table in code maps keywords and category values, case-insensitively, to meal types and a course. It applies to imported lines, saved pages and pasted links alike. Categories are used the same way whenever a recipe has them. The table is easy to extend, and every keyword is also kept as a searchable tag.
- **Meal types:**
  - Dinner, Main, Weeknight Meals, Sheet-Pan Dinners and One-Pot Meals mean dinner.
  - Lunch and Sandwich mean lunch, and Salad means lunch and dinner.
  - Breakfast and Brunch mean breakfast.
- **Course:** main, or one of the extra kinds: side, sauce, dressing, condiment, bread, baked good, snack, dessert, drink, other.
  - Main present → main.
  - Otherwise any extra keyword → that extra, even when it is also tagged Dinner. "Side, Dinner" is a side served at dinner. Side, Starter and Appetizer mean side. Sauce, Condiment, Dressing, Bread, Baking, Dessert and Snack mean their own kinds. Drink and Cocktail mean drink.
  - Otherwise a meal-type keyword → main.
- **Hints, never rules:**
  - Quick and 30 Minutes or Less give a time of 30 minutes or less when the recipe has no time.
  - Cuisine keywords (American, Asian, European, Italian, Mexican and so on) fill a blank cuisine.
  - Diet keywords (Vegetarian, Vegan, Gluten-Free, Dairy-Free, Nut-Free) show as tags and count toward preferences, but never let a card past a hard rule. Hard rules are always checked against the ingredients.
- **The AI read fills gaps, it doesn't overrule keywords.** The AI read (one per save, one batch per import) gets each recipe's keywords and category with its title and ingredients. Its meal types and course fill in what the keywords left open. Where it disagrees with the keywords (it says side, the keywords say Main), the card goes on a **Check these** list with both answers, and the user picks; the card isn't changed until they do. Cards with no meal type after both steps also go on the list, and the planner skips them until one is set.

**Build: extras**
- **Extras stay in the library** under their own filter: sides, sauces, dressings, condiments, breads, baked goods, snacks, desserts and drinks. Generating a plan never puts an extra in a slot on its own.
- **Add an extra** to a meal (Caesar dressing with Tuesday's dinner), to a day (a snack or dessert), or to the whole week (a batch of bagels). It's checked against the hard rules of the people it's for:
  - A meal's eaters, for an extra on a meal.
  - Everyone eating anything that day, for an extra on a day.
  - The household, for an extra on the week.

  One that breaks a rule can't be added, and the app says why. If a change to who's eating later makes it break a rule, it's taken off with a note.
- **Servings:** a meal's servings for an extra on a meal; the recipe's own yield for an extra on a day or the week, editable.
- **Extras behave like meals:** they add their ingredients to the shopping list (minus the pantry), can be marked made or eaten, deduct from the pantry when made, and undo puts it back.
- **Macros:** an extra on a meal counts toward that meal's macros for its eaters. Day and week extras count when marked eaten.
- **They stay put:** they keep their day and slot through swaps and re-plans, shown under whatever meal is there, until the user removes them. Adding one makes 0 calls, unless the card is unread, which reads it first with 1 call.

**Build: planning picks from the library**
- **Code narrows, the AI chooses.** Code drops every card that no slot this week could safely take, checking the hard rules of everyone eating as before (prep contents and the next day's leftover lunch included). It scores the rest as before (pantry, use-by dates, preps, preferences, time limit, variety, recent weeks) and keeps a shortlist for the week of up to 40 dinner cards and 15 lunch cards. Only read cards whose course is main go on it; extras, unread cards and cards on the Check these list are left out. Each is sent to the AI in compact form: ID, title, main ingredients, cuisine, minutes, tags, which preps it uses, and the days it can't go on because of who is eating.
- **One AI call for the week** gets the shortlist, the pantry, preps, preferences, and which lunches are leftovers or packed. It answers with card IDs. Each dinner gets a pick and 3 ranked alternates. Each lunch gets 3 ranked picks for a lunch of its own, used whenever that lunch is or becomes its own meal; "prep bowl" is a valid pick. The AI judges variety, which dinners keep and reheat well the night before a leftover lunch, and which lunches pack well. It writes a new meal only for a slot the shortlist can't fill well, or for a prep no card uses, and with no alternates. Breakfast options are asked for in the same call, as in Phase 10.
- **Code checks the answer.** Code refuses an ID that isn't on the shortlist, or that can't go on that day, and puts its own next-best card there instead. New meals are checked against the hard rules as before, with the same one batched retry. If the call fails or the answer is invalid, code's top scores fill the week, and the plan still opens with a note.
- **Swaps.** A library meal takes its next stored alternate, then code's next-best card, with 0 calls. Swapping an AI-written meal makes 1 call that returns 1 new meal. **Something new** on any slot makes 1 call for 1 AI-written meal.
- The mock AI picks the top-scored IDs, so tests and use without a key behave the same way.

**Build: lunches**
- **Leftovers stay the default** (Phase 5, including Monday's lunch from the previous Sunday). One switch per day, for the whole household, makes that day's lunch its own meal. There is no per-person lunch choice.
- **A lunch of its own is, in order of preference:** a prep bowl, a quick library recipe (tagged lunch, or 20 minutes or less), or an AI-written lunch only when neither fits. Switching a day to its own meal uses the stored picks and makes 0 calls; only an AI-written lunch makes a call.
- **Prep bowls** are put together in code from this week's preps that are ready and not past their use-by date. A bowl has at least a base (a grain or roasted vegetables) and a protein (a legume or a cooked protein), plus a vegetable, pickle or dressing when one is available. Portions per person come from rough figures in the prep table, marked as rough and editable. A bowl is checked against the hard rules of everyone eating it, through what went into each prep. Bowls on consecutive days differ. Cooking a bowl takes only its portions out of the prepped items, as with prepped breakfasts, and undo puts them back.
- **Packed lunch days** are a household setting of weekdays (none by default). On those days a lunch of its own must travel well and be fine cold or microwaved. Prep bowls always qualify. Library cards qualify when the AI's picks say they pack well, or, without the AI's answer, when they are tagged "packs well" (by the user, or by the AI read). The dinner the night before a packed leftover lunch should keep and reheat well.
- **"Doesn't keep"** is a tag the user can put on a card; the AI read also sets it when a recipe won't reheat well, and the user can remove it. Code never plans such a card the night before a leftover lunch.
- Add to `USER_TODO.md`: install the save button on each device you browse on (the setup page has the steps) and save a few recipes from different sites; import your recipe file (and again as it grows) and go through Check these; choose packed lunch days; time a real week's plan with a key.
- No cooking instructions are stored from any source, saved pages, imported files and selected text included (invariant 6).

**Done when** (with mocked AI and fixture pages written by us):
- Run on fixture pages in the test browser, the save script sends exactly the allowed fields for Recipe data given as a plain object, inside `@graph` and in an array. It never sends the instructions or the description, even when directions are planted in other fields.
- A fixture page whose security policy blocks requests to other sites still gets its recipe to `/save`.
- With selected text and no Recipe data, only ingredient-like lines are kept. With neither, nothing is saved and the app says what to do.
- Saving a recipe makes 1 AI call and fetches no page. Saving the same recipe again makes 0 calls and says "Already saved". **Undo** removes the card.
- Saving a link that is a blank card fills in that card.
- Without the save key, or with a wrong one, `/save` asks before saving. Data that is invalid or over the size limit is refused.
- Saving while logged out finishes after login, without the user tapping the button again.
- When the AI call fails, the card is saved with its lines and marked unread, and **Read again** makes 1 AI call and fetches no page.
- No stored record holds instruction text from any source.
- The setup page shows the button for iPhone, computer and Android, and the copied script works when run on a fixture page.
- **File import:**
  - A fixture file of 600 lines, written by us, uploads in chunks and fetches no page. Every line ends up as a card or in the skipped list with its reason: bad JSON, no link or title, an unsafe link, or over the size limit.
  - The import then sends exactly 1 batch job. Every recipe with ingredients is in exactly one request of at most 10 recipes; blank cards and skipped lines are in none.
  - A generated file of about 10 MB imports with no request over 4 MB, and every request finishes well inside the time limit.
  - Fields outside the allowed list are never stored, including directions planted in instructions, description and raw page data.
  - A line with no ingredients becomes a blank card, and a later import with ingredients fills it in.
- **Re-importing:**
  - Importing the same file again adds nothing and sends no batch job.
  - A longer version of the file adds only the new lines, and its batch job holds only those.
  - A card the user edited is left as it is. A card the user deleted doesn't come back, unless they choose to bring deleted recipes back; one that comes back makes 0 AI calls.
  - A recipe saved with the button and the same recipe in the file (link differing only by query, fragment, trailing slash or host case) are recognized as one recipe, whichever comes first.
- **Meal types and courses from keywords and categories:**
  - Main + Dinner gives a main dinner.
  - Side + Dinner without Main gives a side.
  - Lunch gives lunch, Brunch gives breakfast, and Sauce or Dressing gives an extra.
  - A recipe with neither keywords nor a category lands on Check these and is never planned.
  - Quick with no time counts as 30 minutes or less.
  - A Nut-Free or Vegetarian keyword never lets a card past a hard rule its ingredients break.
- **Unread cards:**
  - Hard-rule checks on unread cards match whole lines. With a vegetarian rule, "1½ lb. skinless, boneless chicken thighs" is blocked; with a sesame rule, "2 Tbsp. tahini" is blocked.
  - The weekly planner never shortlists an unread card, and adding one by hand makes 1 call.
- **The AI read of an import:**
  - Importing 25 new recipes sends 1 batch job of 3 requests.
  - Imported cards use the AI's ingredient names, never names split by code. On fixture lines such as "1½ lb. skinless, boneless chicken thighs", "1 large bunch kale" and "Thai or sweet basil leaves", the cards show the mock AI's names.
  - With batch mode turned off in the mock adapter, the same 3 requests run as ordinary calls, and stopping halfway then resuming sends only the rest.
  - A failed request leaves its recipes unread, and **Read again** sends only those.
  - A card the user edited keeps its edits.
  - When the mock AI disagrees with a card's keywords, the card goes on Check these unchanged until the user picks.
  - Nutrition isn't looked up for imported cards until one is planned or opened.
- **Extras:**
  - 50 generated plans never put an extra in a slot on its own.
  - An extra added to a meal, a day and the week each appears on the shopping list (minus the pantry) and makes 0 calls. One that breaks a rule of the people it's for can't be added. Adding a person whose rule it breaks takes it off with a note.
  - Extras keep their place through a swap and a re-plan.
  - Making an extra deducts from the pantry, and undo restores it exactly.
  - An extra on a meal counts in that meal's macros.
- With 40 or more fixture cards, generating a week makes exactly 1 AI call (2 with a retry). Every library dinner has 3 stored alternates, and its first 3 swaps make 0 calls.
- A mock answer naming a card that isn't on the shortlist, or one that breaks an eater's rule, never reaches the week. 50 randomized plans with peanut, sesame, shellfish and vegetarian rules contain zero violations.
- When the pick call fails, the week is still filled from code's scores.
- Swapping an AI-written meal makes 1 call and returns 1 meal.
- Switching a lunch to its own meal makes 0 calls when a prep bowl or a quick card fits, and 1 when neither does. Switching it back restores the dinner's servings and the shopping list.
- With a sesame rule, no prep bowl uses a tahini dressing, including one renamed to hide it. A bowl never uses a prep before it is ready or after its use-by date. Cooking a bowl and then undoing it leaves the pantry exactly as before.
- On packed days, lunches of their own are prep bowls or cards picked as packing well. A card tagged "doesn't keep" is never planned the night before a leftover lunch.
- Every new screen works at 375×812, and §5 passes.

**Earlier checks this phase changes:** Phase 5's "When the library fixtures cover at least 7 dinners, the AI is not called" and Phase 10's "When the library and preps cover every slot that needs its own meal, the AI is not called" now expect exactly 1 call that writes no new meals. Phase 5's "The first two swaps of an AI-filled slot make 0 calls" now applies to library meals, whose first 3 swaps make 0 calls; AI-written lunches and dinners no longer come with alternates. Breakfast options keep their 2 alternates (Phase 10). The builder lists any test under `tests/verifier/` that this makes out of date in BUILD_NOTES and doesn't edit it. The verifier updates those tests, changing only what this phase changes.

---

### Phase 12: The Déjeuner redesign
Added after phases 0–11 passed. The app is renamed **Déjeuner** and takes the design agent's "kitchen notebook" handoff of 2026-12-17. Where this phase differs from an earlier phase or from §1–§2a, this phase wins.

**Why:** the screens grew one phase at a time, and it shows. The handoff gives every screen one look. It also sets out the states the app already has but shows unevenly: loading, saving, failure, empty and confirm. Most of this phase restyles what is built. Five parts are new behaviour: portion size, a swap list to choose from, units on Made it, the dry-weight explanation, and the two-page layout with its table scene. Each gets tests of its own.

**The handoff** is outside the repo, in `~/.codex/visualizations/2026/12/18/01a286dd-b967-7920-8db7-7171bd35e182/Final/`:
- `Design-review.html` shows every state from a screen selector, with a layout switch (Automatic, Phone, Two pages) and the **design guide**, ten chapters of build notes. The same guide text is in `guide.js` inside `Dejeuner-handoff.zip`.
- `Proof-index.md` and `Screens/` hold 566 proofs: 390 × 844 for a phone, and 780 × 844 for two pages (the `Notebook-` files). They are the visual reference for each state.
- `Dejeuner-handoff.zip` holds the prototype's source (`core.css`, `design.css`, `materials.css`, `notebook.css`, `extension.css` and the page scripts), `art/` (14 paintings, the brush swatch `paint.png`, and Fraunces and Figtree with their OFL licences) and `paper.svg`, `fleck.svg` and `lift.svg`.
- Take values from the CSS: colours, type sizes, spacing and textures. Don't copy the prototype's markup or scripts; they are a static mock that fakes every AI call, upload, camera and account action. The app keeps its real ones.
- Where a proof and the guide disagree, the guide wins. Where the guide and this plan disagree, this plan wins, and the builder notes it in BUILD_NOTES.
- The fonts are the same files the first redesign used (commit 27aa4c5, reverted in 92515bb), so that commit's `src/app/fonts/` and its font setup can be brought back.

**Still to come from the design agent** (the user passes it on; don't wait for it):
- **Which painting a real recipe gets.** The prototype matched a painting to each sample dish by hand. Until a rule arrives, each meal uses the painting the handoff's Today page shows for its slot, and extras use the bread painting.
- **Web-sized art** in `design/dejeuner/art/`. Until it arrives, the builder makes it from the PNGs, as WebP: dish paintings as 300 px squares and table scenes 1560 px wide, all images together under 3 MB.
- **Where the brief method goes** (invariant 6), once it is built. Until then it's one line under the summary in an open meal and on the recipe page, plus a field in the card editor.
- **The accounts screens.** The `accounts` branch (Google and Apple sign-in, a daily AI allowance per person) isn't merged. This phase restyles the password login the handoff shows. The sign-in and allowance screens follow the design agent's designs when that branch merges.
- **The app icon:** one of the two in `design/dejeuner/`, once the user picks.

**Not in this phase:** photo logging in Notes. The handoff marks it as proposed, and it adds an AI call, so it waits for the user's yes.

**Parts.** Each part runs §0's loop as a phase of its own: commits as `phase-12a: …` and so on, notes and reports in `verification/phase-12a/` and so on. 12a comes first and 12b needs it. 12c, 12d and 12e each need 12b, but not each other.

#### 12a: Look, menu and layout
**Build:**
- **The name.** "Déjeuner" in the masthead wordmark, each page's `<title>`, the login page, the web manifest if there is one, and the README's first line. The food log is called **Notes** everywhere; its address becomes `/notes`, and `/diary` redirects there.
- **The look.** Colours, type (Fraunces for headings and the wordmark, Figtree for everything else), spacing, the paper texture, the brush swatch behind primary buttons and the hairline rules all come from the handoff's CSS, as CSS variables and Tailwind theme values in `globals.css`. Light only. The 12 shopping-section colours are keyed by section name, not position (the guide's "Shopping sections": Produce #336139 through Other #54544C). They match `CATEGORY_LABELS` one to one.
- **Shared controls** in `ui.tsx` follow the guide's "Fields, feedback and sheets":
  - A label above every field, 44 px targets, 16 px input text, 13 px help text and an iris focus outline. Chips show when they're pressed, visually and with `aria-pressed`.
  - Field errors go under the field, are announced, and move focus to the first invalid field.
  - **A saving strip** sits above the bottom actions. It announces progress politely, shows the time so far after 8 seconds, and ignores repeat taps until the answer comes. On failure it offers **Try again** (the same request) and **Dismiss** (keeps the last saved values). A first read that fails offers **Load again**.
  - Notices: ochre for estimates, shortfalls and warnings; madder plus explicit words for failures and allergy risk. Color is never the only signal.
  - Sheets dim and block the page (both pages in the two-page layout), are at most 93% of the screen tall and scroll inside. They take focus on open, keep Tab inside, and give focus back to what opened them on Close or Escape. Cancel discards an unsaved edit, and the page underneath keeps its scroll position. Reduced motion turns off their animation.
- **The menu** holds Today, This Week, Plan my week, Pantry, Shopping List, Recipe library, Prep, Foods, Notes, Profile, Table scene and Log out. The book icon in the masthead opens a quick library sheet, and **Open library** goes to the full page.
- **Two pages on wider screens.** Below 720 px there's one page, as now. From 720 px there are two equal pages with a hairline seam between them. From 780 px the open notebook stays 780 px wide, centred. Each page scrolls on its own, and the masthead and action bar stay in view. Pages pair as the guide's "Partner pages" says: Today with This Week, Batch preps with Review meals, and Pantry with Shopping List. In Recipe library, Prep, Foods, Notes and Profile the list stays on the left, keeping its scroll position, and the open record shows on the right. That's the first record by default, or the list's first useful action when it's empty.
- **Table scene.** The four scenes (Candlelight, Blue china, Garden flowers, Striped linen) and **Random**, which goes through all four before repeating and never shows the same one twice running. The choice is kept in the browser (local storage, or session storage where local storage isn't available) and never sent to the server. The scene faces the login, save-result and error pages, and sits above the form on a phone.
- **Images** are WebP at the sizes above, with width and height set so nothing shifts as they load, and lazy-loaded below the fold. Paintings are decoration, with empty alt text.

**Done when:**
- Every page has the new look at 375×812, 390×844 and 780×844, with no horizontal scrolling and 44 px targets. Screenshots at 390×844 and 780×844 sit beside the matching proofs in `verification/phase-12a/`.
- At 719 px wide one page shows, at 720 px two, and at 1200 px the notebook is 780 px wide and centred. Each partner pair opens side by side. In the five list pages, opening a record keeps the list's scroll position.
- The menu reaches all twelve destinations, and Log out logs out. The quick library sheet opens a card, and Open library goes to the full page.
- In every sheet, focus moves in on open, Tab stays inside, and Escape and Close give focus back to the opener with the page's scroll unchanged. With reduced motion there's no animation.
- Each table scene can be chosen and stays chosen after a reload. Random never shows the same scene twice running, and shows all four within four visits. No request carries the choice.
- No text in the app says Diary, `/diary` redirects to `/notes`, and the title and wordmark say Déjeuner.
- An automated accessibility check (axe, added as a dev dependency) finds no serious or critical problem on any page, and text contrast meets WCAG AA.
- Images total under 3 MB, and no page loads a painting it doesn't show.
- §5 passes.

#### 12b: Every screen and state
**Build:**
- **Restyle every screen to its proofs,** going through the areas in `Proof-index.md`: Access & setup, Today & meal actions, Extras, This Week, Plan my week, Shopping List, Pantry, Batches & fermentation, Prep, Recipe library, File import, Save button setup, Saving a recipe, Foods, Notes, Profile, Navigation & shared states, and Page errors. Behaviour stays as built. Where the wording differs, use the handoff's, but keep any facts the app's message gives that the proof leaves out, such as how long to wait.
- Most of what the guide describes is already built: the setup order and its limits (1–12 people, names up to 40 characters, 5–480 minutes per cooking limit), Who ate in half servings, 0–20 guests, the three ratings, Restock lines, shopping rounding, and ferment ready and use-by dates. Keep their behaviour and give them the new look.
- **Small changes the guide asks for:**
  - **Login:** a wrong password returns focus to Password. "Too many tries" keeps the existing retry window. "Login not set up" (no `APP_PASSWORD`) is told apart from "Login unavailable" (the server can't be reached). A save waiting on login still finishes in the same tab.
  - **Today:** a date heading, Today and This Week tabs, and arrows for the previous and next day.
  - **An open meal** shows servings or leftovers, ingredients, nutrition per serving, **Not counted**, **Too low for**, the source, the USDA information button, the AI label, and the actions.
  - **Foods:** **This is right** marks a match "Checked by you"; **Nothing fits** marks it "No match · left out of macros".
  - **Notes:** the person switch is separate from the date. Eaten, Totals, Last 7 days and micronutrients follow the chosen person. Values from USDA, a product label and an AI estimate are labelled apart, and an AI-only estimate never gets the USDA information button.
  - **Page not found** goes back to the week. **Something went wrong** offers Try again, which reloads the page.
  - **Shopping List:** each section heading is in its colour, with rules and the quantity aligned right. A checked row has a checkmark and its name struck through.
  - **Pantry:** past, today and soon are said in words, and prepared food shows what it was made from and when it's ready.

**Done when:**
- Every selector entry in `Proof-index.md` that the app has (all but photo logging) has a screenshot at 390×844 in `verification/phase-12b/`, named after its proof. States that need a failure use the mock adapters' failure switches or route interception, as the Phase 8 tests do. Any visible difference from the proof that BUILD_NOTES doesn't explain is a FAIL item.
- Every form follows the guide's "Validation". A decimal comma is accepted. Mixed separators, negative numbers and values that aren't numbers are refused with a message under the field that is announced, focus goes to the first invalid field, and a failed save keeps what was typed.
- With a slow mock response, the saving strip shows the time so far after 8 seconds, and a second tap does nothing until the answer comes. After a failure, Try again repeats the same request and Dismiss keeps the last saved values.
- A wrong password puts focus in Password. Repeated tries show "Too many tries", a missing `APP_PASSWORD` shows "Login not set up", and a network failure shows "Login unavailable".
- No action makes a new external call (§2a is unchanged), and the existing e2e and verifier tests pass apart from text changes listed in BUILD_NOTES.
- §5 passes.

#### 12c: Portion size
Follows the guide's "Portion size" chapter.

**Build:**
- **A portion** is set on one scheduled meal and is the amount each person eats. It starts from the previous portion, or empty, and shows the base serving in grams beside it.
- **Units:** grams, ounces or cups. An ounce is 28.349523125 g. Switching units converts at full precision. Amounts show up to three decimals, and rounding for display never feeds into the next calculation.
- **Cups need a weight per cup.** First choice: the recipe's measured yield divided by its measured cups. Next: a matching portion for the same food and preparation. A fallback is labelled **Estimated** and shows its grams per cup before saving. With no suitable weight, cups are refused, the draft is kept, and the app asks for grams or ounces.
- **Limits:** a positive number equal to 1–5,000 g per person. Empty, zero, invalid and out-of-range amounts are refused under the field. If the base serving has no known weight, the app asks for the recipe's yield before it can scale.
- **Saving** disables the action. A failed save keeps the old meal and the draft, and Try again sends the same edit. **Remove portion** goes back to the base serving. A swap clears the portion.
- **On a planned meal,** every base ingredient and nutrient is multiplied, unrounded, by the portion's grams divided by the base serving's grams. Ingredients are then multiplied by the number of people eating and the servings kept for leftovers. The shopping list is worked out again after pantry cover, keeping what's already checked off. "Portion · amount and unit" shows under the meal's name on Today and in the week's detail.
- **After eating,** a portion corrects the nutrition only. It scales what was logged for that meal and each person's totals. What was cooked, what left the pantry, any linked leftovers and the shopping history stay as they were. Undo puts the earlier numbers back.
- The portion is stored on the scheduled meal; weeks from before this part open unchanged. Setting a portion makes 0 calls.

**Done when:**
- With a 250 g base serving, a 300 g portion gives a factor of exactly 1.2. Two servings of a lunch with 80 g of radishes per base serving need 192 g of radishes, and a 390 kcal base serving becomes 468 kcal each.
- After eating, 200 g against a 250 g portion of that 390 kcal meal logs 312 kcal, and undo restores 390.
- 10.5 oz is 297.670 g. Switching grams → ounces → grams gives back exactly what was typed.
- Cups use the measured yield when there is one, then a matching portion, then a labelled estimate. With none of these, cups are refused and the draft is kept.
- 0, −1, "1,2.5", 6,000 g and an empty field are each refused with a message under the field. A failed save leaves the meal as it was, and Try again saves it.
- Remove portion and a swap each restore the base serving and its shopping amounts. Checked shopping items stay checked through every portion change.
- No hard-rule result changes, and no portion action makes an external call.
- §5 passes.

#### 12d: Swap from the library
Follows the guide's "Swap from the library" chapter. It replaces Phase 11's one-tap swap.

**Build:**
- **Swap** on an unlocked planned meal opens a sheet: **Choose for me** first, then the eligible library recipes, then **Excluded**.
- **Eligible** means the right course and meal type for the slot, safe for every eater's hard rules (prep contents and the next day's leftover lunch included, as in Phases 9 and 11), within that day's cooking limit, fit for a packed lunch where the day needs one, read, and not on Check these. The current recipe and duplicates are left out. Breakfasts draw on My breakfasts, prepped breakfasts and breakfast cards, as in Phase 10.
- **Excluded** lists recipes that fail with the exact reason, such as "Contains peanuts · Household allergy" or "90 min · Weekday limit 30 min". There's no way to choose one anyway. Show the 10 that would rank highest and a count of the rest. Show up to 20 eligible recipes, then **Show more**.
- **Order:** the slot's stored AI picks first (subject to the design agent's answer), then recipes not yet planned this week before ones that are (production review, 2026-12-21: a recipe already planned stays eligible and its reason says so), then by prep use before use-by, pantry cover, household preferences (including what `taste.ts` has learned from ratings), then variety. Ties go to the shorter time, then the title, then the card ID. Each row shows one useful reason and its time.
- **Choose for me** takes the first eligible recipe. **Something new** stays a separate action: 1 AI call for 1 AI-written meal. An AI-written meal now swaps from the library too, with 0 calls. A leftover lunch offers to change the dinner or give the lunch its own meal.
- **States:** "Loading recipes…" while the list loads. With no eligible recipe, Choose for me is left out, and Excluded, a link to the library and Something new stay. After a choice, "Finding another meal…" shows and repeat taps do nothing. Eligibility is checked again on saving; if it changed, the list refreshes with reasons. A failure keeps the original meal, its portion and the shopping list, and offers Try again.
- **On success** only that meal changes, keeping its date and eaters. Its uneaten leftovers follow it, and pantry cover, nutrition and the shopping list are worked out again. A dinner whose leftovers were eaten can't be swapped. The sheet closes back to the open meal.

**Done when:**
- With a household peanut allergy, a peanut recipe is under Excluded with "Contains peanuts · Household allergy". It is never in the list and can't be chosen through the API either. A 90-minute recipe is excluded on a weekday with a 30-minute limit, with that reason.
- On a fixture with known preps, pantry and ratings, the order follows the rule, ties break by time, title and ID, and the same input always gives the same order.
- Choose for me picks the first eligible recipe. Every swap makes 0 AI calls; Something new makes 1 and returns 1 meal.
- A recipe that becomes unsafe between opening the sheet and choosing it (a person with a rule it breaks is added) is refused on saving, and the list refreshes with the reason.
- A failed swap leaves the meal, its portion and the shopping list exactly as they were.
- Swapping a dinner updates its uneaten leftover lunch, and a dinner whose leftovers were eaten can't be swapped.
- 50 randomized swaps with peanut, sesame, shellfish and vegetarian rules give zero violations, including a prep renamed to hide its contents.
- §5 passes.

#### 12e: Made it units, ferments and the dry-weight explanation
Follows the guide's "Made it and Started it" and "Pantry and shopping" chapters.

**Build:**
- **Takes and measured yield** each accept grams, ounces or cups, chosen separately. Any cup entry shows its conversion beside it, and grams are what's kept. A yield is a positive number up to 100,000 g. The yield starts at the app's expected yield for what was actually taken, and follows changes to the takes until the user edits it.
- **Cup weights** come from the prep table. The guide's sample figures (dry farro 180 g, dry brown rice 190 g, dry green lentils 190 g and cabbage 90 g per cup; cooked farro 190 g, rice 195 g and lentils 198 g) are added where the table lacks them. A measured batch's own figure wins. Raw and cooked figures are kept apart. Without a suitable weight, cups are refused with a warning, and grams or ounces are asked for.
- **States:** "Checking your pantry…" shows before the form. If that check fails, the form doesn't show editable amounts until a **Load again** succeeds. "Adding it to your pantry…" shows once. A failed save keeps the draft and offers Try again, which never adds the stock twice. Cancel changes nothing. Freezer is disabled where the template has no freezer time.
- **Started it** is the button for a ferment. The ready date is the local start day plus the template's ready days, and the use-by date is the ready day plus its keeping days. The batch shows as started until it's ready, and no earlier meal uses it. A short note says the dates don't certify that a batch is safe.
- **The dry-weight explanation.** On the shopping list, a chevron beside a converted quantity shows the steps: cooked weight needed, the ratio, prepared food that counts toward it, and the dry shortfall. A measured batch uses its own cooked yield divided by its dry input; cooked food entered by hand uses the usual ratio for that food. Cover follows the existing rules: only prepared food that is ready and in date on the meal's day, earliest use-by first, never counted twice, and never cooked food standing in for a dry batch input. Rounding is as built: grams and ml up to the next 5, counted items up to whole ones, everything else to hundredths.
- **When the ratio or amount is unknown,** the row keeps its original unit and offers Edit. It never divides by zero or shows a weight it can't know. While working it out, the row stays with a progress note. If loading fails, the last known row stays and offers Load again. An empty list says the pantry covers the week.
- No action here makes an AI call.

**Done when:**
- Meals needing 480 g of cooked farro, at the usual ratio of 2.4, with 160 g of dry farro in the pantry, put 40 g of dry farro on the list, and the explanation shows each step. After a measured batch that made 500 g from 200 g dry, the explanation uses a ratio of 2.5.
- A ferment started on Dec 17 with 21 ready days and 60 fridge days shows ready Jan 7 and use by Mar 8, and no meal before Jan 7 uses it.
- Takes and yields entered in ounces and cups save the expected grams. Cups with no known weight are refused with the warning, and the draft is kept.
- A failed Add to pantry followed by Try again adds the stock exactly once.
- A row with an unknown ratio never shows a made-up weight.
- Phase 9's checks still pass, and §5 passes.

#### 12f: Kitchen basics for an empty pantry
Added 2026-12-21. It runs after the production review's fixes pass (`verification/phase-12-review/`), because both edit `Week.tsx` and `Pantry.tsx`. New users arrive with an empty pantry. Planning a week and completing a shopping list already work for them. This adds a one-time question, "Which basics do you already have?", so their first list doesn't ask them to buy salt, oil and spices they own. **Decisions:** asked once, always skippable, never blocks planning.

**Build:**
- **Backend.** It is built and tested on `redesign-and-taste-learning`, uncommitted in `/Volumes/Dev/meal-planner`. Read it there and copy it; never edit, stage or stash anything in that checkout.
  - Copy `src/lib/pantry/basics.ts`, `src/lib/pantry/basics-store.ts`, `src/app/api/pantry/basics/route.ts` and `tests/unit/empty-pantry.test.ts`.
  - Apply by hand the changes shown by `git -C /Volumes/Dev/meal-planner diff -- src/lib/household/store.ts src/lib/pantry/validation.ts`. They add `basicsAsked()` and `markBasicsAsked()` to the household store, strip `basicsAskedAt` from `getHousehold()`, and add `basicsBody` to the pantry validation. Keep the comment in `markBasicsAsked`: inside a transaction it must not read the settings row on the root connection, or PGlite deadlocks.
  - In `src/lib/db/schema.ts`, add to the settings table `basicsAskedAt: timestamp("basics_asked_at", { withTimezone: true })`, then run `npx drizzle-kit generate --name basics_asked`. Don't copy the parent checkout's migration; the numbering is reconciled at merge.
  - **API:** `GET /api/pantry/basics` returns `{ needed, basics: [{ name, category }] }`. `POST` with `{ have: string[] }`, using the exact names, adds them as staples that are "in" and marks the question answered. An empty list means "none of these" or "skip", and is remembered.
- **First plan:** when `needed` is true, show the basics checklist once, as a sheet, in the "Anything new?" step before **Make the plan**. Skip is always available, and Make the plan works if the sheet is ignored. The week screen is otherwise unchanged.
- **Pantry page:** a **Basics** group lists the same basics from `GET /api/pantry/basics`. Each shows in, low or out when it's in the pantry, and "Not listed" when it isn't. Tapping adds a staple or changes its status through the existing pantry endpoints (`POST /api/pantry`, `PATCH /api/pantry/[id]`). Staples marked low or out already appear on the shopping list.
- **No proofs** exist for these two screens, so follow the closest existing sheet and pantry patterns (labelled controls, failures in madder with words). BUILD_NOTES says the design agent should review them.
- **Optional copy:** a shopping line with no amount reads "Restock". For something the user never had, "Buy" reads better.

**Done when:**
- `tests/unit/empty-pantry.test.ts` and the full unit suite pass.
- A Playwright test (`E2E_PORT=3112`) starts from an empty pantry and gets the checklist once; picks basics the mock week uses, plans the week, and finds those basics missing from the shopping list; ticks every other line and ends with none unticked; shows that skipping removes the question for good; and shows that the Pantry page's Basics group displays states and changes them.
- The question makes no external call, and §5 passes.

**Earlier checks this phase changes:** Phase 11's "Swapping an AI-written meal makes 1 call and returns 1 meal" becomes "Swapping any meal makes 0 calls; Something new makes 1 call and returns 1 meal". Tests that look for old wording, such as Diary or old headings, change with the copy. The builder lists any test under `tests/verifier/` that this makes out of date in BUILD_NOTES and doesn't edit it. The verifier updates those tests, changing only what this phase changes.

Add to `USER_TODO.md`: pick the app icon in `design/dejeuner/`; decide whether to add photo logging to Notes; try the app on a phone and on a tablet or laptop in both layouts.

---

## 5. Final acceptance test (verifier: mocked now, live once keys exist)

From a fresh database at phone size, run this journey:
1. Onboard 2 people, one with a sesame allergy.
2. Fill the pantry from a photo and from a typed list.
3. Add 3 library links.
4. Add two breakfasts to My breakfasts (one by searching the library, one typed), generate a week, and confirm every day has a breakfast and they rotate.
5. Swap one dinner and one breakfast, switch one lunch off leftovers, and take one person off one dinner.
6. Open the shopping list and check off 3 items.
7. Mark 2 meals cooked, one of them a breakfast, and confirm the pantry updated.
8. Confirm the day view shows macros, the breakfast included.
9. Quick-log a snack.
10. Undo one cooked meal.
11. (From Phase 9) Switch a grain template to another grain, plan the batch, make it, and confirm the pantry shows the result.
12. (From Phase 11) Save a recipe from a fixture page with the save button, undo it, and save it again. Generate a week, switch one day's lunch to its own meal, and confirm it is a prep bowl made from the batch in step 11.
13. (From Phase 11) Import a fixture file of 20 recipes that includes a dressing and a line with no ingredients, let its AI read finish, and confirm the dressing is an extra and the line is a blank card. Import the file again and confirm nothing changes. Add the dressing to one dinner and confirm it's on the shopping list.
14. (From Phase 12) Set a 300 g portion on one lunch and confirm its ingredients and the shopping list change. Open Swap on one dinner, confirm a recipe that breaks the sesame allergy is under Excluded with its reason, and choose another recipe. Open the dry-weight explanation for the batch's grain on the shopping list. Then, at 780×844, confirm Today and This Week open side by side, and Pantry and Shopping List too.

Save a screenshot for each step in `verification/final/`, along with a PASS/FAIL table. When keys exist, run the journey again with `smoke:live` and real photos.

---

## 6. `USER_TODO.md` starting list (agents add to it)

- [ ] Create a Vercel project and link the repo; add Neon Postgres and Vercel Blob from the Vercel Marketplace
- [ ] `AI_PROVIDER`, `AI_API_KEY` and `AI_MODEL`
- [ ] `FDC_API_KEY` (free from api.data.gov)
- [ ] `YOUTUBE_API_KEY` (optional; adds video descriptions)
- [ ] `APP_PASSWORD`, `SESSION_SECRET`
- [ ] Favorite YouTube channels and blogs, plus a few sample links
- [ ] Real photos of the pantry, spice rack and fridge for the live smoke test
- [ ] Run `npm run smoke:live`, then deploy

---

## 7. Not in v1

- Automatically following channels or blogs
- Grocery delivery
- More than one login
- Barcode scanning
- Micronutrients
- Notifications

---

## 8. Known risks

- **Hard-rule matching is only as good as the term lists.** Compound and packaged ingredients are the weak spot, so meals for anyone with an allergy show "always check labels".
- **Amounts are approximate.** Grams are estimated for counted and volume amounts, so macros and pantry quantities are approximate too.
- **Thin YouTube cards without a key.** Without a YouTube API key the app gets only the video title, so those cards will have little detail.
- **Recipe sites may block server fetches.** A pasted link that is blocked becomes an editable card with the link and a prompt to open the page and use the save button, which reads it in the user's own browser.
- **The save button needs the page's Recipe data.** Most recipe sites have it; on others the user selects the ingredient list first. Sites can change their pages, and Apple can change how Shortcuts run scripts on web pages.
- **An imported file is only as good as its collection.** Lines a site's block cut short come in as blank cards for the save button or a later import to fill. Keywords vary by site, so the keyword table needs adding to as new sites appear, and Check these catches what it misses.

---

## Appendix: kickoff prompts

These roles are also set up as Claude Code agents in `.claude/agents/builder.md` and `.claude/agents/verifier.md`. Typing `/build-v1` in a Claude Code session in this folder runs the whole loop. The prompts below are for handing off by hand.

**Builder (Sonnet)**
> You are the builder. Read `V1_BUILD_PLAN.md` in full. Build Phase 0, then each phase in order. At the end of each phase, run every check in its "Done when" list and the global invariants, commit as `phase-N: <summary>`, write `verification/phase-N/BUILD_NOTES.md`, and hand off to the verifier. Fix everything in the verifier's `REPORT.md` before moving on. Never wait for the user: mock external services and add anything that needs the user to `USER_TODO.md`. Never create accounts, sign up for keys or enter credentials.

**Verifier (Opus)**
> You are the verifier for phase N of `V1_BUILD_PLAN.md`. Don't trust `BUILD_NOTES.md`; check everything yourself. Run every command from a clean state. Check each "Done when" item and every global invariant. Add tests wherever coverage is missing, especially adversarial hard-rule tests (mock AI responses that sneak in forbidden ingredients). Don't edit app code. Write `verification/phase-N/REPORT.md` with PASS/FAIL for each item, the command output or screenshot path as evidence, and a numbered fix list for the builder on any FAIL.
