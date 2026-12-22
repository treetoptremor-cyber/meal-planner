# Déjeuner · Phase 12 supplement

[Open the interactive review](Review.html) · [Browse all 80 proofs](Proof-index.md) · [Look up a painting](Paintings.md) · [Open web assets](../art/)

This revision sits beside the original kitchen notebook. Keep the original `Final/` path in the plan. Use this supplement for the open decisions in Phase 12 and the original guide for the other screens. The build plan still governs implementation. The offline review uses the original prototype’s sample data and styles with new states. Keep `../art/` beside this folder. Use the Screen and Layout controls to inspect individual states. The selector resets sample data. Actions simulate outcomes locally. No account, AI, moderation, or database request is sent.

| Build area | Decision | Reference |
|---|---|---|
| 12a · Art | Ten dish images, four scenes, one brush sheet, textures, fonts and both licenses | [Asset rules](Paintings.md) · [JSON](paintings.json) |
| 12b · Meal and library | One optional method directly under the summary | [Meal](Review.html#mealOpen) · [Recipe](Review.html#recipe) · [Editor](Review.html#editor) |
| 12d · Swap | Eligible stored picks first, in the order saved for this slot | [Swap](Review.html#swapList) |
| Accounts merge | Google and Apple, Profile, personal allowance and recovery | [Sign in](Review.html#login) · [Account](Review.html#account) · [Used up](Review.html#noAI) |
| Later · Sharing | Send a copy, review, approve or decline | [Share](Review.html#shareEntry) · [Owner queue](Review.html#queue) |

## 12a · Web assets

The entire [art folder](../art/) is **2,159,099 bytes**, including fonts and licenses. The screen proofs are design references and stay out of the app bundle.

| Files | Dimensions | Usage |
|---|---|---|
| 1.webp through 10.webp | 300 × 300 | Decorative thumbnails, typically 62–106 CSS px |
| 11.webp, 12.webp, 13.webp, 14.webp | 1560 × 1560 | Candlelight, Blue china, Garden flowers, Striped linen, respectively |
| paint.webp | 1024 × 1536 | Complete four-color brush sheet. Retain the original CSS background sizing and positions. |
| paper.svg, fleck.svg, lift.svg | Original SVGs | Paper overlay, fleck pattern and inline filter definition for `url(#paper-lift)` |
| Three WOFF2 files, two OFL notices | Unmodified | Figtree variable and Fraunces soft upright and italic |

The available scenes were 1024 px square. The 1560 px exports are resampled, with no crop or generated detail. Replace from larger masters if supplied. Keep intrinsic dimensions, empty alt text, lazy loading below the fold, the original multiply blend and masks. Use only scene IDs for Random. The app icon is still undecided. None of these assets is an icon.

## 12b · Summary and method

| Surface | Reading order |
|---|---|
| [Expanded meal](Screens/mealOpen.webp) and [AI meal](Screens/aiMethod.webp) | Keep the collapsed title, time, portion and planning note. On expansion, summary → **Method** → meal actions → ingredients → nutrition and source. Remove the old hint below the source. |
| [Recipe](Screens/recipe.webp) | Title and painting → meal, time and yield → summary → **Method** → amount switch → ingredients. Scaling only changes amounts. Keep the original link for full steps when available. |
| [Edit card](Screens/editor.webp) | Title → Summary → **Method** → Good for → Kind. Use the same field for extras. The counter sits beside the label, help and errors below. |

Use Figtree 16 px for summary, 14 px at 1.48 line height for method with a bold green inline label, and 13 px for help. Allow natural wrapping through 240 characters. No ellipsis or permanent blank space. When only a method exists, keep it. When absent, omit label and gap. Linked leftovers with null method stay empty. Do not invent one on read.

Edit in a 16 px multiline field with a live character count. Permit blank to clear. Preserve invalid drafts and focus the first invalid field on save. Flag a third sentence, links or more than 240 characters. Do not silently trim a user’s sentence. See [validation](Review.html#invalidMethod) and [missing method](Review.html#withoutMethod). Apply the same limits server-side and include method wording in hard-rule checks. AI creates an original gist during the existing read or generation call. Never import the original steps. A user edit costs no AI request. Respect edited text on subsequent reads.

**Builder dependency.** The reviewed checkout has the library limit and meal view field, but the editable card draft still needs method round-tripping. Treat a missing field on older clients as unchanged and an explicit empty string as cleared. Keep prep instructions separate.

## 12d · Swap

**Yes, put the week’s stored picks first.** Keep Choose for me above the list. It takes the first eligible row. No fresh ranking request is needed.

1. Start with this week and this exact slot. Drop the current recipe, missing records and duplicates. Apply every Phase 12d check, including breakfast rules, prep contents, next-day diners, packed lunches, cooking limits and review status. A stored suggestion cannot override a restriction. A stale pick that now fails goes to Excluded with its reason.
2. Under **Picked for this week**, preserve saved order among surviving candidates. Under **More from your library**, sort the remaining candidates by use of preps before expiry, pantry coverage, household preferences including learned ratings, then variety. Break ties by shorter time, title, then card ID. Omit empty group headers. Show time and one useful reason for each row.
3. Paginate the combined eligible list at 20, with Show more. Keep up to 10 ranked exclusions, specific reasons and a count of the rest. Recheck on save. On failure, preserve the prior meal, portion and shopping list. When nothing fits, remove Choose for me and retain access to the library and exclusions.
4. Swap and Choose for me cost **zero** AI calls, even on an AI-written meal. **Something new** stays separate and asks for one meal in one request. At zero allowance, offer [Swap from library](Screens/noAI.webp). If no library choice fits, direct the user to the library instead of sending them in a loop.

Fixture check — Warm farro salad is the saved pick and outranks faster Lentil & radish bowl. Remove its eligibility and the lentil bowl becomes first. An unsafe saved pick never becomes selectable.

## Accounts · At merge

Reviewed against the local `accounts` branch at `77bb7a8`. Keep the existing menu shortcut for Log out. Profile → Account is the persistent home for sign-in details and AI use. Keep account identity separate from the people eating a meal.

### Sign-in

A table scene sits above the wordmark on phones and opposite the form from 720 px. Use the configured providers only, Google then Apple, equal 50 px buttons, with recognizable marks and text. Use provider-approved controls and marks in production. The member screen has no password field. The reviewed branch still supports an owner password. Keep that exception separate if retained, using the original owner form and its wrong-password, waiting and service-error states. The member mock does not remove that capability.

| Event | Response |
|---|---|
| [Save pending](Review.html#loginSave) | Retain the recipe in the same tab. Carry the allowed `/save` return through sign-in and retry. The branch’s failure redirects can drop `next`, so preserve pending intent separately. |
| [Opening provider](Review.html#signing) | Announce progress, suppress repeat taps and allow cancellation before leaving. |
| [oauth](Review.html#oauth) | Cancellation, stale return or interrupted exchange. Keep configured providers available for retry. |
| [provider](Review.html#provider) | Hide the unavailable option. If none remain, show [setup unavailable](Review.html#unconfigured) without exposing configuration secrets. |
| [closed](Review.html#closed) | Explain that new registrations are closed. Existing members may still sign in. |
| [Connection failure](Review.html#unavailable) or [wait](Review.html#wait) | Offer retry for connection failure. Honor the server’s wait window for a throttled action. The current 15-minute example is for owner login. |

Announce failures above the actions. Keep the original save intent visible through failures. Profile lists connections and offers Connect for each available, unused provider. On [taken](Review.html#taken), leave existing connections intact. Never merge accounts by matching email. Show the account email only if supplied to the view. The current provider list supplies no email, so the proof shows the connection names. Log out posts to the existing logout endpoint. On confirmed success return to sign-in. On [failure](Review.html#logoutFailed) keep the current page and offer retry.

### AI requests

Read `left`, `of` and `resets` from the server. The count measures requests, not meals, links or household members. Show it in the Account row, on the detail page and before actions that spend requests. The bar represents the remaining fraction. Always show numbers and reset text. Re-read after a charged operation, a refusal or reset. Never decrement by tap count. Refresh stale data before blocking work. Cached results, manual changes, saved swaps and separately budgeted safety checks remain available.

- [Regular day](Review.html#account) shows 4 of 10 remaining. [First day](Review.html#firstDay) illustrates 24 of 30. Defaults are configurable. The first window runs 24 hours from joining. Subsequent days reset at midnight UTC. Present the server’s relative time. The reviewed allowance object does not expose a first-day flag. Use neutral “AI requests” until that flag is available.
- [Personal limit](Review.html#usedUp) shows zero in ochre plus a useful alternative. Keep drafts. Disable only work known to need a new charged request. Never block the whole planner. [Shared limit](Review.html#sharedLimit) preserves the personal count and explains app-wide unavailability. A short throttle uses the server’s retry delay. Do not infer personal exhaustion from the refusal flag alone.
- The owner receives a null personal allowance. Omit the meter and retain applicable limit messages. Never label that account unlimited. If a member’s balance cannot load, omit the number, offer Load again and keep free actions available.

## Later · Sharing proposal

This is a proposed workflow, outside the current accounts implementation. The assumed audience is **signed-in Déjeuner members after owner approval**. Confirm that audience before enabling sharing.

- On a complete, reviewed card, place **Share this recipe** after Original lines. Preview a fixed copy with title, summary, brief method, meal type, time, yield, ingredient amounts, source creator and a sanitized source link. No notes, ratings, account identity, private links, keys, household rules, plan data or full source instructions. Only include text suitable for sharing. Show the audience before **Send for review**.
- Until approval, only the contributor and owner can see the submission. Replace the action with Waiting for approval and prevent duplicates. A failed submission keeps the preview. A declined submission can be corrected and sent again. An approved copy is independent of further private edits.
- **Owner only** — Profile → Shared recipes → oldest pending submission first. Show the queue on the left and selected copy on the right, or push to details on a phone. Review source and contents. Confirm approval explicitly, or decline with a private reason. Keep authorization and version checks on the server. Repeat decisions must not publish twice. On conflict reload the queue. On failure keep the record and draft in place. Update the count only after success.
- Approval makes a copy discoverable. Any use in a household still runs the normal safety and eligibility checks. The [empty queue](Review.html#emptyQueue) has no stale detail or enabled decision.

## Verification

The review has 40 selectable states. Layout checks covered 375, 390, 719, 720, 780 and 1200 px widths, with a 780 px maximum notebook. Local walkthroughs at 390 and 780 covered invalid and valid edits, missing method, stored-pick selection, zero-allowance Swap, provider linking, logout, pending save, submission, approval, decline and the empty queue. These checks exercise the offline prototype only. No production integration or authentication was performed.
