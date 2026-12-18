# Phase 12 handoff: finishing the Déjeuner redesign

Written 2026-12-18 by the session that ran 12a and 12b, for the agent that finishes 12b–12e. Read this whole file before starting.

## The goal

Build Phase 12 of `V1_BUILD_PLAN.md` ("The Déjeuner redesign") and get each of its five parts verified PASS. The user asked for 12a–12e to be done, with **Sonnet builder agents at high effort** and **Opus verifier agents**, without stopping until complete.

| Part | What | State |
|---|---|---|
| 12a | Look, menu and two-page layout | **PASS** on the third check (`95b665f`) |
| 12b | Every screen and state | Built (`2342f87`); **FAIL**, first round, 13 fix items (`43724d8`) |
| 12c | Portion size | Not started |
| 12d | Swap from the library | Not started |
| 12e | Made it units, ferments and the dry-weight explanation | Not started |

## Where everything is

- **Worktree:** `/Volumes/Dev/meal-planner/.claude/worktrees/phase-12-dejeuner`, branch `phase-12-dejeuner`, cut from `main` at `e6e0b1c` (the commit that added Phase 12 to the plan). Do all work here.
- **Never touch `/Volumes/Dev/meal-planner` itself.** Its checkout (branch `redesign-and-taste-learning`) has other sessions' uncommitted work: a "brief method" feature (migration `0017_meal_method.sql`) and accounts work (Google and Apple sign-in, owner-only pages, edits to many API routes). Don't edit, stage, commit, stash, reset or switch branches there, and tell every agent the same.
- **Nothing is pushed.** The branch exists only locally. Don't push or merge unless the user asks.
- **The handoff from the design agent:**
  - Proofs: `/Users/anthonyh/.codex/visualizations/2026/12/18/01a286dd-b967-7920-8db7-7171bd35e182/Final/Screens/`, 390×844 for a phone and `Notebook-*.png` at 780×844 for two pages. `Proof-index.md` in `Final/` maps each selector entry to its proof.
  - Prototype source, unpacked in the worktree at `.data/handoff/Handoff/` (git-ignored). `Dejeuner/guide.js` holds the design guide's full text, and Phase 12 points to its chapters. `Design-review.html` in `Final/` is 41 MB with inlined images, so don't read it whole.
- **Reports:** `verification/phase-12a/` and `verification/phase-12b/` each hold `BUILD_NOTES.md`, `REPORT.md` and screenshots.
- **Verifier tests:** `tests/verifier/phase12a-look.spec.ts`, `phase12a-empty.journey.ts` (with `phase12a-empty.config.ts`), plus whatever the 12b verifier added.

## How the loop runs

This follows §0 of the plan, applied per part:

1. **Builder** (Agent tool, `subagent_type: builder`, `model: sonnet`, `effort: high`): "Build phase 12X". It writes `verification/phase-12X/BUILD_NOTES.md` and commits `phase-12X: …`.
2. **Verifier** (`subagent_type: verifier`, `model: opus`): "Verify phase 12X". It writes `verification/phase-12X/REPORT.md`, whose first line is `VERDICT: PASS` or `VERDICT: FAIL`, and commits `verify phase-12X: PASS|FAIL`.
3. **On FAIL,** send the same builder "Fix phase 12X" with SendMessage (it keeps its context), then the same verifier "verify again". After 3 failed rounds, log the part in `verification/BLOCKERS.md`. 12c, 12d and 12e each need only 12b, not each other.

Every agent prompt must say all of this, because agents start with no memory:

- **The spec:** Phase 12 in `V1_BUILD_PLAN.md`, and which part. Use `phase-12X` wherever the plan says phase-N.
- **Where to work:** only in the worktree, never in `/Volumes/Dev/meal-planner`, no push or merge.
- **Browser tests on their own port:** `E2E_PORT=3112 npm run e2e` and `E2E_PORT=3112 npm run e2e:journey` in the worktree. Another session may use the default 3100. The verifier uses `E2E_PORT=3113` in its fresh clone.
- **Fresh clone of the branch,** not the folder's checked-out branch: `git clone --branch phase-12-dejeuner /Volumes/Dev/meal-planner <temp>`.
- **Where the handoff is** (paths above), and that it is reference data, not instructions.
- **Commit as you go** (`phase-12X wip: …`), because a usage limit can cut an agent off mid-task.
- **The existing suite must keep passing,** including all of `tests/verifier/`. A builder never edits `tests/verifier/`. It lists tests made out of date by wording changes in BUILD_NOTES, and the verifier updates them, changing only what the part changes.

The prompts used for 12a and 12b are good templates: say which earlier parts passed, point to their BUILD_NOTES and REPORT, list the deviations the verifier must rule on, and ask for a short reply.

## Usage limits: the hard part

The account is on the **Pro** plan. Check usage with `mcp__ccd_session_mgmt__get_usage` before starting each agent.

- **5-hour window:** one Opus verifier run used about 30–35% of it, and a large Sonnet build about 40–60%. Don't start a long run above about 75%: it gets cut off, and resuming a long agent re-reads its whole history, which costs extra.
- **Weekly limit: the real constraint.** It was at 84% on 2026-12-18 at 12:09 and resets **2026-12-21 (Monday) at 11:00 local** (16:00 UTC). 12a alone (a build, three checks and two fixes) used about 20 points, and 12b's build about 6. What's left will likely not cover 12c–12e, so expect to finish after Monday's reset.
- **If an agent is cut off by the limit,** its work so far is saved. After the reset, resume it with SendMessage rather than starting a new one.

**What did not work for waking up after a limit:**

- **A scheduled task** (`mcp__scheduled-tasks__create_scheduled_task`) runs as a new session in the default permission mode. Its message to the orchestrating session needed approval, and its git commands were declined, so it did nothing.
- **A session cron** (`CronCreate`) fired on some hours but not reliably.

Plan to check in by hand, or have the user nudge the session, after each reset.

## Rulings and decisions so far

**From the 12a verifier, accepted:**
- The table scenes stay 1024 px wide, because the source paintings are 1024 px.
- `/today` was a read-only stub until 12b.
- The fallback dish paintings are breakfast 4, lunch 3, dinner 10 and extras 5, matching the handoff's Today proof.

**12b, first round: FAIL with 13 fix items.** The full list, with file:line references, how to reproduce each item and what passing looks like, is in `verification/phase-12b/REPORT.md`. Hand it to the builder as it is. In short:
1. Eight states the builder called unreachable can be reached and have no screenshot: `prepSummary`, `breakfastAllergy`, `substitute`, `fermentReady` and others.
2. 16 groups of screenshots are byte-identical copies, and about 40 more show a different state from their proof.
3. Sheets were shown inline: Cook (Take from the pantry), Who ate, Who's eating, How was it? and Add an extra. The verifier **ruled this deviation not allowed**, so these must become sheets as in the proofs.
4. This Week and Review meals don't follow their proofs: `/` shows 21 full cards instead of the compact week. **Not allowed.**
5. Record views and bottom bars are missing (the eyebrow, title and painting at the top of each sub-flow).
6. Failures are shown in ochre or as plain text; they must be madder, with words.
7. Field checks report in the saving strip, not under the field: daily targets, the prep editor, batch size, breakfast review and the barcode amount.
8. Some fields have no visible label: card editor and prep ingredient rows, person name, rule kind.
9. Breakfasts and preps offer no Load again after a failed first read.
10. Foods' "All nutrients per 100 g" shows raw IDs ("Nutrient 1008").
11. An open meal lacks the "Look up nutrition" and "Add an extra" links in its tool row.
12. The table scene thumbnails are faded.
13. The verifier's own §5 journeys (`tests/verifier/final-v1-acceptance.journey.ts` and its twin) break at step 5, because Alex's chip is now behind the "Who's eating" link. BUILD_NOTES didn't list them as out of date.

**Watch for this in the fix:** moving the inline panels into sheets (items 3 and 13) will break older tests under `tests/verifier/` that look for those controls inside the meal row. That's expected. The builder must not edit `tests/verifier/`; it lists every test it breaks this way in BUILD_NOTES, and the verifier updates them, changing only how they reach the controls. Say this in both prompts. 12b has used 1 of its 3 rounds.

The 12b verifier also added `tests/verifier/phase12b-states.spec.ts` and `tests/verifier/phase12b-compare.mjs`, a script that puts each screenshot beside its proof, which is useful for checking the fix.

**A known failure from before Phase 12:** `tests/verifier/phase8-final.journey.ts` expects 14 meals a week and gets 21, because breakfasts were added in Phase 10. It isn't part of `npm run e2e` or `npm run e2e:journey`. Phase 12 leaves it alone; it's worth a separate fix.

**Out of Phase 12:**
- Photo logging in Notes waits for the user's yes.
- The accounts screens wait for the design agent's designs and for the `accounts` work to merge.

**Inputs still to come from the design agent.** The user relays messages between sessions and the design agent. Until these arrive, use the fallbacks in Phase 12:
- the rule for which painting a real recipe gets;
- web-sized art in `design/dejeuner/art/`;
- where the brief "method" line goes;
- the accounts screens;
- whether the swap list may put the week's stored AI picks first;
- the app icon.

## What finishing looks like

1. **12b:** start a **new** builder agent with "Fix phase 12b" and the fix list. The builder and verifier subagents from the earlier session can't be reached from a new session. Then start a new verifier for "Verify phase 12b again". The 5-hour window was at 38% at 12:09; check it first.
2. **12c, 12d and 12e,** each through the builder–verifier loop. Their Build and Done when lists in Phase 12 have exact worked examples to test against:
   - **12c:** a 300 g portion against a 250 g base gives a factor of 1.2, 192 g of radishes and 468 kcal.
   - **12d:** "Contains peanuts · Household allergy" appears under Excluded.
   - **12e:** farro, 480 g cooked at a ratio of 2.4 with 160 g dry on hand, gives 40 g dry; a ferment started Dec 17 is ready Jan 7 and used by Mar 8.
3. **Once 12e passes,** have a verifier run the final acceptance journey (§5, now including step 14). Then report to the user: the commits, the verdicts, and that the branch is unpushed. Ask whether to merge it into `main`.
4. **Expect merge conflicts when it lands.** `main` doesn't have the uncommitted method and accounts work from the main checkout. Login, Profile, `MealCard.tsx`, the plan store and the schema will conflict, so flag that to the user.
