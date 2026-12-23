# Déjeuner · Quick recipe and weekly planning

[Open the interactive review](Review.html) · [Browse 72 proofs](Proof-index.md) · [Quick recipe SVG](quick-recipe.svg)

**Decision record · December 22, 2026.** The product owner superseded the earlier **Re-spin** naming decision in Phase 13 of `V1_BUILD_PLAN.md`. Use **Re-plan week** for the entry, **Keep any of these?** for the sheet and **Re-plan** to confirm. The change applies to help text, older-week notices and tests as well. The keep list still replaces persistent locks. This supplement leaves the build plan and app code untouched.

## A · Quick recipe

[Phone results](Screens/results.webp) · [Notebook results](Screens/Notebook-results.webp) · [Try the request](Review.html#ask)

| Surface | Bottom bar | Navigation |
|---|---|---|
| [Today](Screens/today.webp) or [This Week](Screens/week.webp) on a phone | Painted **Plan my week** on the left, underlined **Quick recipe** with its steaming pan on the right | Keep the two tabs and date arrows. Place **Re-plan week** beside the week range on a planned week. |
| [Open notebook](Screens/Notebook-today.webp) | **Quick recipe** alone below Today. **Plan my week** alone below This Week. Center each on its page. | Hide both tabs. Leave independent day and week arrows. **Re-plan week** sits in the right masthead beside This Week. |
| [Pantry and Shopping List](Screens/Notebook-stock.webp) | **Add food** under Pantry. The list has its own checkboxes. | Keep [Shopping List in the menu](Screens/menu.webp) below Pantry and link to it in the [phone Pantry bar](Screens/pantry.webp). |

The week heading identifies the plan that will change. Keeping Re-plan there separates it from creating a new plan, and keeps the bottom bar stable when browsing a week without meals. Hide Re-plan for past or unplanned weeks. The pan icon uses the existing 24-unit grid, round joins and 1.6-unit stroke. Render it at 22 px in the link color. The text supplies the accessible name.

### From question to dish

1. **Ask.** [One labeled field](Screens/ask.webp) accepts 300 characters and shows a live count. Find activates after the first non-space character. Keep the draft during edits, loading and retry. Dismiss the keyboard on submit. The phone folds the field behind **Edit request** after a successful search. The [wide sheet](Screens/Notebook-results.webp) spans the book, with the editable request on the left and results on the right. Dim and deactivate both pages.
2. **Check the reading.** Each chip is one removable button with a full 44 px touch area and a spoken name such as “Remove Hearty.” The first chip groups the named foods and quantities. Remove it to drop that group, or edit the request to correct just one amount. Removing a chip immediately refreshes the dishes without another AI request. Keep the original words for editing and preserve dismissals until the request changes.
3. **Compare.** Show three library dishes, with painting, title, time, course when useful, one reason line and an optional amount note. Omit unknown comparisons and unused Buy labels. Wrap long names and reasons instead of truncating them. **Show more** appends up to seven, retaining the first three and taking focus to the first newly revealed dish. [At ten](Screens/more.webp) the control disappears.
4. **Open or plan.** [Open](Screens/open.webp) retains the painting, summary, method and amounts. Back returns to the list. Only show **Add to plan** with a planned week. Choose day and meal, name the [main being replaced](Screens/add.webp) before confirmation, or [add an extra](Screens/extra.webp) alongside the existing meal. Recheck eligibility when saving. A failed change leaves the plan intact. None of these actions deducts pantry stock.
5. **Write.** Keep **Write one for me** quiet with good results. Promote it to a painted button when [nothing matches](Screens/none.webp) or [the best result uses fewer than half the named foods](Screens/weak.webp). The cost sits beside the action. Label a [written dish](Screens/written.webp) as AI. Only an unsaved written dish offers **Save to library**. Replace that action with [Saved](Screens/saved.webp) on success. **Write another** spends one request on a different dish.
6. **Pair a drink.** Keep one understated, full-width tap target after the dishes or [under Nothing found](Screens/empty.webp). It opens a [library drink](Screens/drink.webp) and never uses one of the three places. Require a named food in common and an eligible alcohol-free match. Omit the entire row, including its rule and spacing, for [no match](Screens/noDrink.webp), no named foods, a request for drinks or an explicit exclusion.

| State | What to preserve |
|---|---|
| [Reading](Screens/reading.webp) · [Failed](Screens/failed.webp) | One announced progress message replaces Find. Try again resubmits the same words. |
| [Loosened](Screens/loosened.webp) | Name the relaxed preference. Leave the original chip visible for correction. Never loosen hard rules, equipment, course or exclusions in Quick recipe. |
| [Allergy](Screens/allergy.webp) | Use madder and say who is affected, which food was excluded and what happened. A chip can never turn off a household rule. |
| [Not about food](Screens/offTopic.webp) | Return to the editable question with one food example. Omit dishes, pairing and writing. |
| [Daily limit](Screens/limit.webp) | Keep local search and eligible library actions. Show the server’s reset time and remove the paid action. |

## B · Planning

| Decision | Interaction |
|---|---|
| [Keep meals](Review.html#replan) · [Two selected](Screens/keep.webp) | Show the saved weekly request above dated groups. Start with every eligible breakfast, lunch and dinner unchecked. Completed and skipped meals stay automatically and have no row. The footer count and Re-plan stay visible as the list scrolls. Close cancels. Checks apply once, never as locks. |
| [Swap](Review.html#swap) | Keep the ranked list. The whole first row selects the top eligible dish directly. Remove **Choose for me**. Keep excluded dishes separate, with the specific reason and no actionable chevron. |
| [Cooking days](Review.html#days) | Seven independent four-way controls. Quick is about 30 minutes total, Normal about an hour, Home allows a long cook with up to 30 minutes of active work, Project favors involved recipes. These are preferences. The example customizes Wednesday and Sunday. Defaults are Quick on weekdays and Normal on weekends. |
| [Plan my week](Review.html#planning) | Keep groceries and the optional 300-character request separate. Update removable chips as the user types. Keep the request through swaps and re-planning for that week. Start the next week blank. |
| [Soft diet](Review.html#diet) | Put the interpretation directly under the editable field. Keep allergies in their own section. Omit the line if no style is recognized. |
| [Today](Screens/today.webp) · [Meal day](Screens/ahead.webp) | A day-before reminder names tomorrow’s dish and opens that day. Repeat the timing on the meal. For shorter lead times use “the morning of.” Suppress the whole line when no advance work is needed. |
| [Closed](Screens/today.webp) · [Open](Screens/meal.webp) | Keep the painting, meal slot, title, time or completed status, disclosure arrow and any time-critical note. Move portions, diners, method, swap, cooking actions, ingredients, nutrition and source into the open meal. |

## C · Review of the built screens

Reviewed the Phase 12 implementation in the `phase-12-dejeuner` worktree, particularly `Basics.tsx`, `Pantry.tsx`, `Pair.tsx`, `Today.tsx` and `Week.tsx`. The proofs show the recommended changes.

**[Kitchen basics](Screens/basics.webp).** Keep the question and the two familiar ingredient groups. Shorten the explanation to “Pick what you have at home. We’ll leave it off your shopping list.” Add a quiet reminder that Pantry is editable later. Start clear. Reserve room for a check so [selecting a chip](Screens/picked.webp) adds both a mark and a fill without moving its neighbors. Leave Skip active. Enable Add to pantry with the first selection. Close, Escape and Skip all dismiss the one-time prompt without adding anything.

**[Pantry](Screens/stock.webp).** Keep Basics below On the shelf and give it a jump link by Staples. Render the matching pantry record once, in Basics. Exclude only that exact record from the shelf. Keep other measured lots, distinct ingredients and batch preps accessible. A [measured basic](Screens/measured.webp) shows its quantity and pencil and opens its amount editor. Keep row order fixed during stock changes.

| Visible stock | Shape | Whole-row tap |
|---|---|---|
| In | Filled green circle | Low |
| Low | Half-filled ochre circle | Out |
| Out | Open madder circle | In |
| Not listed | Gray plus | Add as In |

Announce the item, current state and next action. Not listed means no record exists. Out is a tracked item. The word and shape carry the distinction even without color. On a failed save, restore the previous state and offer retry in place.

**[Two-page view](Screens/Notebook-week.webp).** Keep the tabs hidden. Both destinations are already visible. The full day, week range and separate arrows give each side a clear scope. When browsing away from today, provide a return-to-today action without restoring the pair of tabs.

## Using the review

Open `Review.html` locally with the neighboring `../art/` folder. Choose an example to reset the sample, switch Phone or Notebook to compare, and scroll inside the paper. The selector and caption are review controls, outside the proof frame. This is an offline design prototype with scripted matches, dates and outcomes. It demonstrates the requested interactions. Other destinations are illustrative. No live search, AI, account, pantry or plan changes occur.

The [proof index](Proof-index.md) pairs 36 examples at 390 × 844 and 780 × 844. The repository’s Playwright and Sharp dependencies can reproduce them with `node design/dejeuner/phase-13/proofs.cjs`. Run `node design/dejeuner/phase-13/walkthrough.cjs` for the two local interaction checks.
