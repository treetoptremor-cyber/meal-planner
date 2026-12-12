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

**Phase dependencies:** every phase needs Phase 0. Phase 4 needs 3. Phase 5 needs 1–4. Phase 6 needs 5. Phase 7 needs 3, 5 and 6. Phase 8 needs 0–7. Phase 9 (batch prep, added after 0–8 passed) needs all of them. Phase 10 (breakfast) needs 0–9.

**Never wait for the user**
- No phase needs API keys, accounts or the user's source links to finish. Every external service sits behind an adapter with a mock (§2), and live mode turns on automatically when the env var is set.
- Anything that needs the user goes in `USER_TODO.md` (starting list in §6). Then keep going.
- Agents never create accounts, sign up for keys, or enter credentials.

---

## 1. Locked decisions

- **Users:** one user, one login behind a password gate. Hosted on Vercel and designed for phones first (375 px wide).
- **Household:** named people, each with their own hard rules, preferences and optional macro targets. For each meal you choose who is eating, plus a guest count.
- **Plan:** Monday to Sunday, breakfast, lunch and dinner, so 21 slots. Breakfast is always its own meal and rotates between a few options. By default lunch is leftovers from the previous dinner, and any lunch can switch to its own idea. Monday lunch is leftovers from the previous week's Sunday dinner. It gets its own idea only in the very first week, or when that Sunday dinner was skipped.
- **Engine:** the recipe library comes first, and the OpenAI API fills any empty slots. Every meal shows where it came from: a library link, or "AI".
- **Meal cards:** short ideas (name, 1–2 lines, key ingredients). Rough amounts are stored behind the scenes and shown when you tap a card.
- **Hard rules** (allergies, never-eat foods, strict diets) are enforced in code, not just in the AI prompt.
- **Library:** paste a blog or YouTube link to get a short idea card with a link back. Never store full cooking instructions.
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
- `settings`: units, week_start, max cook minutes (weekday and weekend), equipment[], leftovers_default, my_breakfasts[card_id]
- `pantry_items`: name, normalized_name, category, kind (tracked|staple), qty, unit, grams, status (in|low|out), added_at, use_by, source
- `ingredient_foods`: normalized_name → fdc_id, description, nutrients per 100 g, user_confirmed
- `library_cards`: title, summary, source_url, source_type (blog|youtube|seed|manual), creator, ingredients[{name, qty, unit, grams}] per serving, tags, cook_minutes, meal_types, note, macros_per_serving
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
- When a plan is generated, each AI-filled slot comes with 2 alternates, so swaps usually need no new call.
- Quick log returns a fallback estimate up front, so a failed FDC match never triggers a second AI call.
- Retries are batched too: all rejected plan slots go in one retry call.
- FDC: look up each unique ingredient once, and fetch food details in batches (the multi-ID `foods` endpoint, up to 20 per request).
- YouTube: one `videos.list` request for up to 50 video IDs.
- Background bulk work (library seeding, re-matching ingredients after a prompt change) uses OpenAI's Batch API, which is asynchronous and cheaper.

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
| Swap a meal | 0 while alternates remain, otherwise 1 (returns 3 new alternates) | none |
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
- **Recipe sites may block server fetches.** When that happens, the app falls back to an editable card with the link.

---

## Appendix: kickoff prompts

These roles are also set up as Claude Code agents in `.claude/agents/builder.md` and `.claude/agents/verifier.md`. Typing `/build-v1` in a Claude Code session in this folder runs the whole loop. The prompts below are for handing off by hand.

**Builder (Sonnet)**
> You are the builder. Read `V1_BUILD_PLAN.md` in full. Build Phase 0, then each phase in order. At the end of each phase, run every check in its "Done when" list and the global invariants, commit as `phase-N: <summary>`, write `verification/phase-N/BUILD_NOTES.md`, and hand off to the verifier. Fix everything in the verifier's `REPORT.md` before moving on. Never wait for the user: mock external services and add anything that needs the user to `USER_TODO.md`. Never create accounts, sign up for keys or enter credentials.

**Verifier (Opus)**
> You are the verifier for phase N of `V1_BUILD_PLAN.md`. Don't trust `BUILD_NOTES.md`; check everything yourself. Run every command from a clean state. Check each "Done when" item and every global invariant. Add tests wherever coverage is missing, especially adversarial hard-rule tests (mock AI responses that sneak in forbidden ingredients). Don't edit app code. Write `verification/phase-N/REPORT.md` with PASS/FAIL for each item, the command output or screenshot path as evidence, and a numbered fix list for the builder on any FAIL.
