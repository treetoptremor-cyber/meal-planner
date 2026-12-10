VERDICT: FAIL

Phase 4 (Recipe library) was checked on 2026-12-10 against commit `58f5d77`, using a fresh clone in a temp folder. "Clean env" means `env -i PATH HOME TMPDIR MOCK_EXTERNAL=1` run under `sandbox-exec` with outbound network denied (probe: `curl https://example.com` gives `000 curl_exit=7`). My tests and screenshots are committed as `11fe127 verify phase-4: FAIL`.

New verifier tests:
- `tests/verifier/phase4-library.test.ts`: 60 unit tests (6 fail). It uses its own fixture pages, added to the mock fetcher at run time, plus adversarial AI answers.
- `tests/verifier/phase4-library.spec.ts`: 3 Playwright tests covering auth, the Library screen at 375×812, and API input checks.

## Done when (Phase 4)

| Item | PASS/FAIL | Evidence |
|---|---|---|
| Fresh clone: `npm ci`, then typecheck, lint, test and e2e in the clean env | PASS | `NPMCI_EXIT=0`. Builder plus earlier verifier tests: `typecheck exit=0`, `lint exit=0`, `Tests 359 passed (359)`, `e2e exit=0 48 passed`. With the new tests: `Tests 6 failed / 413 passed (419)` (failures listed below) and `51 passed (23.2s)` |
| A blog fixture with JSON-LD becomes a correct card | PASS | `lentil-apple-salad` (2 servings) -> `[lentils,100,g,100]`, `[apples,1,item,100]`, `[lemon,0.5,item,50]`, French, 25 min, "Test Kitchen", lunch, link kept. A new `@graph` fixture (`@type ["Recipe","NewsArticle"]`, yield `["6","6 servings"]`, prep 15 + cook 40) with a lying AI (title, cuisine, servings 1, 5 min) -> page values win: "Miso Squash Farro Bowl", Japanese, 55 min, "Vera Fier", grams ÷6 `[150,50,9,3.5]`, and `partial:true` (a step listed as an ingredient was dropped) |
| A blog fixture without JSON-LD becomes a card through AI extraction | PASS | New `plain-chili` page -> `ai=1`, ingredients `["kidney beans","onion","diced tomatoes","chili powder"]`, creator from `og:site_name`, `readProblem:null` |
| A YouTube fixture becomes a card in both modes | PASS | Data API: "Ten Minute Garlic Noodles", "Fixture Kitchen", `[noodles,garlic,butter]`, `[videos.list,oembed,ai]=[1,0,1]`. oEmbed: same title and channel, `partial:true`, `[0,1]`, and the description is not sent |
| `file://`, `http://localhost`, `169.254.169.254` and a 10 MB page are rejected | PASS | 27 variants all `rejected`, 0 cards, all counters 0: `file:`/`FILE:`, localhost (trailing dot, uppercase, port), `127.1`, `0x7f000001`, `2130706433`, `0.0.0.0`, `169.254.169.254` (bare, trailing dot, decimal `2852039166`, hex, `::ffff:` both forms), `fd00:ec2::254`, `fe80::1`, `::1`, `metadata.google.internal`, private ranges, userinfo, `javascript:`, `data:`, `ftp:`. 10 MB: `rejected`, `fetch=1`, DB under 100 KB, repeat makes 0 calls. Live transport against a local server: redirects to `file:`, localhost and decimal metadata -> `blocked`; a host resolving to 169.254.169.254 -> `blocked`; a declared 10 MB `content-length` -> `too_large`. API (spec): 4 refused links -> `["rejected" x4]` |
| No stored record contains instruction text | **FAIL** | Whole-DB dump (every table) after the new tests. JSON-LD steps in `recipeInstructions`/HowToSection, a WPRM container, the description, an ingredient and a keywords array: none stored. But 6 tests fail: (a) keywords as one comma string `"soup, easy, Whisk the miso with the honey until smooth."` -> stored verbatim in `api_cache` (fetcher `page`). (b) Pages without JSON-LD under the headings "Cooking Instructions", "Recipe Instructions" or "The Method", as numbered `1.` paragraphs, or as one paragraph -> 4/6 steps stored in `api_cache` and sent to the AI: `"Peel and dice the potatoes."`, `"Put them in a pot of cold water and bring to a boil."`, `"Squeeze over the lemon juice."`, `"Crack the eggs into a bowl and beat well."`. Run: `npx vitest run tests/verifier/phase4-library.test.ts` |
| 5 links = 1 AI call; 3 YouTube = 1 `videos.list`; re-paste = 0 calls | PASS | 5 JSON-LD blogs, 25 unique ingredients: `ai=1, fetch=5`, `search=25`, `foods` batch sizes `[20,5]`. Re-paste (also with `?utm_source=x#top`) -> all counters `{ai,fetch,youtube,nutrition,storage}=0`. Delete all, then paste again -> 0. A later link that overlaps -> `[ai,search,foods]=[1,1,1]`. 5 text pages near the 20k cap -> `ai=1`. 3 videos in 3 spellings -> `youtube=1 (videos.list)`, `ai=1`; re-paste in other spellings -> 0. 5 identical pastes at once -> 1 AI call, 1 fetch, 1 card. A blank (404) card re-pasted -> 0 |
| If extraction fails, a blank editable card keeps the link | PASS | Unit: 404, AI down, and invalid AI answers -> `unread` cards with `sourceUrl`. Spec: blank card shows "Couldn't read this link", the link `href` stays the same; edited to "Verifier Oat Bake" + 80 g oats, saved, survives a reload with the same link |
| Library list with search and filters; edit and delete | PASS | Spec: From=youtube -> 1 card; search "broccoli" -> "Weeknight Tofu"; Time filter; delete via "Tap again to delete" -> 3 cards after a reload |
| Optional seeding: read the terms; importer or USER_TODO note | PASS | No importer. `USER_TODO.md:31` records the Spoonacular (no storage allowed) and TheMealDB (free key for development/education only) terms |

## Global invariants

| Item | PASS/FAIL | Evidence |
|---|---|---|
| 1. typecheck, lint, test and e2e pass with no network and no keys | PASS (builder suite) / FAIL with the new tests | Builder suite: all exit 0. With the new tests: `test exit=1` (the 6 instruction tests), e2e `51 passed` |
| 2. No hard-rule-breaking meal reaches the UI | PASS | No meals yet. Adversarial check: an AI that drops pesto, fish sauce, Worcestershire, ghee and tahini from a JSON-LD recipe -> all 5 are still in `source_lines` for the planner |
| 3. No secret reaches the browser | PASS | `npm run build` with `VERIFCANARY_p4q` in all 8 secret vars -> `build exit=0`. `grep -rIl VERIFCANARY .next/static` -> 0. Each key name -> 0, `googleapis.com/youtube` -> 0, `sk-` pattern -> 0 |
| 4. AI answers validated: one retry, then a clear error, no crash | PASS | 7 bad `library-extract` answers (too few, duplicate index, out-of-range index, negative grams, servings 0, unknown unit, not an object) -> `ai=2`, `ai_calls.success=[false,false]`, blank cards with an "AI" message. Transport throws -> `ai=1`, blank card |
| 5. At 375×812: no horizontal scroll, tap targets ≥44 px | PASS | `phoneLayout` passes on 7 screens: `verification/phase-4/verifier-library-{empty,added,card-open,filtered,blank-open,edit,after-delete}.png` |
| 6. Full instructions are never stored | **FAIL** | Same as the "No stored record" row: most of a recipe's steps can sit in `api_cache` for 30 days |
| 7. Call budgets; an identical repeat makes 0 calls | PASS | See the call-budget row |
| Auth on pages and routes | PASS | Spec: `/api/library`, `/api/library/1`, `/api/library/abc`, `/api/library/1/read`, `/api/library/1/nutrition` × GET/POST/PUT/PATCH/DELETE -> 401 with no data. `/library` (also with RSC) -> 307. A forged cookie -> 401 |
| API input checks | PASS | Spec: 21 bad requests -> 4xx, never 500. They cover an empty/wrong-type/9000-character/extra-field/no-link/6-link body, an empty title, steps in the note, a 3-sentence summary, negative minutes or qty, a client-sent `sourceUrl`, NUL, ids 0/abc/overflow/unknown, re-reading a filled card, and non-JSON. The stored card is unchanged |

## Regressions (Phase 0–3)

| Item | PASS/FAIL | Evidence |
|---|---|---|
| Phase 0–3 builder and verifier tests | PASS | All earlier tests are in the passing `413` and `51` |

## Fix list

1. **A step inside a comma-separated JSON-LD `keywords` string is stored.** Reproduce: `npx vitest run tests/verifier/phase4-library.test.ts -t "comma-separated keywords"`. The page has `keywords: "soup, easy, Whisk the miso with the honey until smooth."`, and the whole string ends up in `api_cache` (fetcher `page` → `recipes[0].keywords`). In `sanitize.ts`, split each keyword on commas before the `isStepLike` filter. Passing: the test passes and the step text appears in no table.
2. **Page text without JSON-LD keeps most cooking steps in `api_cache` and sends them to the AI.** Reproduce: `npx vitest run tests/verifier/phase4-library.test.ts -t "common page-text layouts"` (5 cases). Under the headings "Cooking Instructions", "Recipe Instructions" or "The Method", as `1.`-numbered paragraphs, or as one paragraph, these steps survive: "Peel and dice…", "Put them in a pot…", "Squeeze over…", "Crack the eggs…". Two fixes in `instructions.ts`:
   - Treat a short heading (about 40 characters or fewer) that contains instruction/instructions, direction/directions, method or steps anywhere as the start of a section. "Cooking Instructions" and "The Method" count; "Ingredients" does not.
   - Widen the direction verbs to cover common imperatives the list misses, at least: peel, put, squeeze, crack, mash, toast, strain, whip, pulse, scatter, rest, sift, make, use, lay, scoop, ladle, zest, juice, trim, halve, shred, crumble, tear, break, separate, store, freeze, thaw, assemble, fill, stuff, pop, enjoy.

   Passing: all 5 cases pass (`leaked` is `[]`), and every earlier test still passes, including the "roast beef" ingredient case.
