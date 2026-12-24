# Things that need you

The app builds and tests without any of these. Add values to `.env.local` (see `.env.example`).

## From the build plan (§6)
- [x] Create a Vercel project and link the repo; add Neon Postgres and Vercel Blob from the Vercel Marketplace
- [x] `AI_PROVIDER`, `AI_API_KEY` and `AI_MODEL` (all three needed for AI)
- [x] `FDC_API_KEY` (free from api.data.gov)
- [ ] `YOUTUBE_API_KEY` (optional; adds video descriptions)
- [ ] `SESSION_SECRET`, and Google sign-in (see **Accounts** below)
- [ ] Favorite YouTube channels and blogs, plus a few sample links
- [ ] Real photos of the pantry, spice rack and fridge for the live smoke test
- [ ] Run `npm run smoke:live`, then deploy

## Added during the build
- [ ] (phase 0) To sign in locally, put `SESSION_SECRET` (16+ characters), `ADMIN_EMAIL` and either `MOCK_EXTERNAL=1` or your Google keys in `.env.local` (**Setup** in `README.md` has both ways); until then `npm run dev` shows "Sign-in isn't set up yet". An `APP_PASSWORD` there no longer does anything
- [ ] (phase 0) Set `AI_PROVIDER` (`openai`), `AI_API_KEY` and `AI_MODEL` in `.env.local` and on Vercel: none has a built-in default, and the old `OPENAI_API_KEY` / `OPENAI_MODEL` names are no longer read. `gpt-6.1-terra` accepts images and Structured Outputs per OpenAI's model docs
- [ ] (phase 0) Create the Vercel Blob store with **private** access (updated in phase 2: pantry photos are read and not kept, so nothing is written to the store yet)
- [ ] (phase 0) Run `npm run db:migrate` with `DATABASE_URL` set before the first deploy and after each update that adds a migration
- [ ] (phase 1) Check each person's blocked-food lists (Profile > Edit > Review list). The built-in lists were written by the build agent, not checked against a medical or official source, and matching is by ingredient name, so always check labels
- [ ] (phase 1) Until `AI_API_KEY` is set, "AI" suggestions are placeholder examples. After adding it, open Profile and tap "Get AI suggestions"
- [ ] (phase 2) Until `AI_API_KEY` is set, the pantry reader is a placeholder: it only knows a few foods in typed lists, and **every photo returns the same four example items**. Don't save those as your real pantry
- [ ] (phase 2) After adding the key, run `npm run smoke:live` (it now reads a two-item list), then try real photos and check the amounts, weights and use-by dates, which are AI estimates
- [ ] (phase 3) Until `FDC_API_KEY` is set, nutrition values are examples for about 30 foods. After adding it, open **Foods** and tap "Look up pantry foods" again (example matches are dropped automatically)
- [ ] (phase 3) With the real key, check the matches on **Foods**: they are picked automatically from the food's name and a few can be wrong or missing. Anything with no match is left out of macros
- [ ] (phase 3) After adding both keys, run `npm run smoke:live`: the real food-details response has not been checked yet (the public demo key was over its limit)
- [ ] (phase 4) Until `AI_API_KEY` is set, library links are read by a simple placeholder (it only understands plain ingredient lines and assumes 4 servings when a page doesn't say). After adding the key, delete cards saved before then and paste their links again
- [ ] (phase 4) After adding the key, run `npm run smoke:live` (it now checks the recipe reader), then paste a few of your real links and check the ingredients, servings and times. Some sites block server requests and give a blank card
- [ ] (phase 4) Without `YOUTUBE_API_KEY`, video cards come from the title alone and usually have no ingredients. Add them by hand or add the key
- [ ] (phase 4) If you add `YOUTUBE_API_KEY`: YouTube's API policy says stored video data must be refreshed or deleted after 30 days. Saved cards keep the video's title and channel name, and the app doesn't refresh them
- [ ] (phase 4, optional) No starter recipes are imported. Spoonacular's terms don't allow storing its data. TheMealDB's allow it, but its free test key is only for development or educational use; if you want starter recipes, decide whether to become a supporter and ask for an importer
- [ ] (phase 5) Until `AI_API_KEY` is set, meals marked **AI** are made-up examples. After adding it, tap "Re-plan unlocked" on any week planned before then
- [ ] (phase 5) After adding the key, run `npm run smoke:live` (it now checks the planner), then plan a real week with an empty library and see how long it takes. It is one long AI answer: the app waits up to 4 minutes, and Vercel's Hobby plan stops a request at 5. Run `npm run db:migrate` first (new tables)
- [ ] (phase 5) Check planned meals before cooking. Hard rules are checked against ingredient names, not against real products, so read labels. The app doesn't know what guests can't eat
- [ ] (phase 5) The blocked-food lists grew a lot, and rules you had already saved picked up the new foods (foods you had removed stay removed). Skim each person's lists (Profile > Edit > Review list) and remove anything they can eat. Meals already planned may now show "Needs a pick"
- [ ] (phase 6) Run `npm run db:migrate` before deploying this update (new table and columns)
- [ ] (phase 6) Food you tick off the shopping list gets a rough use-by date from a built-in table (the build agent's own figures, not an official source). Check the dates on meat, fish and leftovers in your pantry, and edit any that are wrong
- [ ] (phase 7) Run `npm run db:migrate` before deploying this update (new table)
- [ ] (phase 7) Until `AI_API_KEY` is set, the quick log is a placeholder: it knows a handful of foods and gives everything else the same 600 kcal "estimate". Remove entries logged before then
- [ ] (phase 7) After adding the keys, run `npm run smoke:live` (it now checks the quick log), then log a few real foods and check the grams and matches. After adding `FDC_API_KEY`, tap "Look up nutrition" in the **Notes** for earlier days
- [ ] (phase 8) Deploy: nothing has been deployed. Follow **Going live** in `README.md`
- [ ] (phase 8) Run `npm run db:migrate` with the production `DATABASE_URL` before deploying this update (new table). Without it, nobody can log in
- [ ] (phase 8) Turn on 2-Step Verification for the Google account in `ADMIN_EMAIL`: it is what stands between the internet and your household's data. Set a monthly spending limit in your AI provider account too
- [ ] (phase 8) The app stops at 20 AI requests a minute and 300 a day. Change `AI_LIMIT_PER_MINUTE` / `AI_LIMIT_PER_DAY` if that gets in your way
- [ ] (phase 9) Run `npm run db:migrate` with the production `DATABASE_URL` before deploying this update (new tables and columns, `drizzle/0011_batch_prep.sql`). The app does not work without it
- [ ] (phase 9) Check the **Prep** figures against your own cooking and change what is off. Water, yields, weights per cup and cooking times are the build agent's own rough figures, not from a published source. They drive the shopping list (how much dry food a cooked amount stands for) and the nutrition of prepped food
- [ ] (phase 9) Keeping times follow US food-safety guidance (3 to 4 days in the fridge for cooked food, 4 days for dressings with garlic or herbs), but the USDA and FoodSafety.gov pages refused automated reading, so those figures were taken from search-result summaries of them. Check them on the official pages (links in `verification/phase-9/BUILD_NOTES.md`), and smell and look before eating
- [ ] (phase 9) Dry kidney beans must be soaked and then fully boiled; never cook them only in a slow cooker
- [ ] (phase 9) After adding `FDC_API_KEY`, open a few meals that use prepped food and check their nutrition matches on **Foods** (a cooked grain or bean is counted as "dry ..." plus its name)
- [ ] (phase 9 additions) Run `npm run db:migrate` with the production `DATABASE_URL` before deploying (`drizzle/0012_prep_methods.sql`). The app does not work without it. For a local database, `npm run dev` applies it by itself
- [ ] (phase 9 additions) In **Profile**, check the kitchen equipment lists stovetop, oven, pressure cooker and rice cooker. Starter templates you haven't changed follow it
- [ ] (phase 9 additions) The new figures for proteins, roasted vegetables and pickles (amounts, yields, minutes per method) are the build agent's own. Try them and edit what is off. Use a thermometer for meat: chicken is done at 165°F
- [ ] (phase 9 additions) Check the fridge and freezer times for cooked chicken and hard-boiled eggs on the [FoodSafety.gov cold storage chart](https://www.foodsafety.gov/food-safety-charts/cold-food-storage-charts); the site refused automated reading
- [ ] (phase 9 additions) Before your first ferment, read a tested guide such as the [NCHFP sauerkraut page](https://nchfp.uga.edu/how/ferment/recipes/sauerkraut/). The app gives amounts and days only, with no steps. Throw out anything slimy, moldy through, or off-smelling
- [ ] (phase 9 additions) After adding `AI_API_KEY`, plan a real week with a few preps and check that the meals really use them as the week view says
- [ ] (phase 10) Run `npm run db:migrate` with the production `DATABASE_URL` before deploying (`drizzle/0013_breakfast.sql`: three new columns). The app does not work without it. For a local database, `npm run dev` applies it by itself
- [ ] (phase 10) Time a real 21-slot plan (empty library, live `AI_API_KEY`, no My breakfasts) against the 300-second limit. Breakfast adds 3 options to the one planning answer, so it is longer than before. If it is too slow, add a few breakfasts to My breakfasts (the AI is then not asked for them)
- [ ] (phase 10) Until `AI_API_KEY` is set, breakfasts typed into My breakfasts are read by a simple placeholder (it splits on "with", "and", "+" and commas, and gives unknown foods 100 g). After adding the key, type a few real breakfasts and check the names, amounts and grams before saving
- [ ] (phase 10) Baked oatmeal and egg muffins are new starter templates in **Prep**: the amounts, portions and times are the build agent's own. Check them. Their keeping times (4 days fridge, 60 days freezer) follow the 3 to 4 day USDA leftovers guidance, which the official page refused to be read automatically; check it on the [USDA FSIS leftovers page](https://www.fsis.usda.gov/food-safety/safe-food-handling-and-preparation/food-safety-basics/leftovers-and-food-safety). Cook egg dishes to 160°F (71°C)
- [ ] (phase 10) A week planned before this update has no breakfasts. Open it and tap "Re-plan unlocked" to add them; meals you locked, cooked, ate or skipped stay as they are
- [ ] (phase 11) Run `npm run db:migrate` with the production `DATABASE_URL` before deploying (`drizzle/0014_phase11.sql`: new tables and columns). The app does not work without it. For a local database, `npm run dev` applies it by itself
- [ ] (phase 11) Install the save button on each device you browse on: open **Library > Set up the save button** on that device and follow its steps. Then save a few recipes from different sites and check the ingredients. The steps for the iPhone Shortcut and the bookmarks have not been tried on real devices by the build agent, so note anything that doesn't match
- [ ] (phase 11) Import your recipe file in **Library > Import a file**, and import it again as it grows (recipes you already have are left alone). Try the first 50 lines as a file of their own first: batch reading was built against OpenAI's Batch API docs and tested only with mocks, and reading thousands of recipes costs real money. A batch can take from minutes to 24 hours; the Library picks up the results when you open it
- [ ] (phase 11) After an import, go through **Check these** in the Library: recipes with no kind or meal, and ones where the AI disagreed with the recipe's own keywords. The planner skips them until you pick
- [ ] (phase 11) Recipes you added before this update count as main dishes. Open any that are really a side, sauce, dessert or other extra and change its kind, or the planner may pick it as a meal
- [ ] (phase 11) Choose your packed lunch days, if you have any, in **Profile > Packed lunches**
- [ ] (phase 11) With your key set and the library filled, time a real week's **Plan my week**. It is one AI call that picks from your recipes, so it should take seconds, not minutes; an empty library still has every meal written and takes much longer
- [ ] (phase 11) How much of each prep goes in a lunch bowl (**Prep > a template > Edit > In a lunch bowl**) is a rough figure from the build agent. Change what is off
- [ ] (phase 12) Design the app icon, whenever you like. Until then the app uses a plain green "D". To swap it, replace the four PNGs in `public/icons/`, keeping their names and sizes
- [ ] (phase 12) Decide whether to add photo logging to **Notes**. The handoff marks it as proposed, and it adds an AI call, so it waits for your yes
- [ ] (phase 12) Try the app on your phone and on a tablet or laptop, in both layouts (one page under 720 px wide, two pages from 720 px), and note anything that feels off. The table scene (menu > Table scene) is kept in that browser only, so choose it on each device
- [ ] (phase 12f) Run `npm run db:migrate` with the production `DATABASE_URL` before deploying (`drizzle/0017_meal_method.sql`, `0018_basics_asked.sql` and `0019_meal_portion.sql`: one new column each). The app does not work without it. For a local database, `npm run dev` applies it by itself
- [ ] (phase 12f) Ask the design agent to review the two kitchen basics screens, which have no proofs: the question on **Plan my week** and the **Basics** group on the Pantry page (screenshots in `verification/phase-12f/`)

## Accounts

Do these in order. Each step has a test. The site is `https://meal-planner-ochre-iota.vercel.app`; if its address ever changes, change it in steps 7, 8 and 12 too. Set every Vercel variable for **Production** only, and redeploy after changing any: a running site keeps its old values.

### Launch

`accounts` goes live in two parts, because Google sign-in has never been tried for real. First everything but its last commit, with your app password still working (step 4). Then, once Google opens your household (step 8), the last commit, which removes the password (step 9). Done in one go, a sign-in problem would lock you out.

Leave `SIGNUPS_OPEN` unset throughout. Nobody else can get in until step 14.

- [ ] **1. Typed dishes goes live first** (it is in `main` on this Mac). Run this, then push `main`:
  ```bash
  cd /Volumes/Dev/meal-planner && vercel env run -e production -- /bin/sh -c 'npm run db:migrate'
  ```
  *Test:* it says "Migrations applied to DATABASE_URL", and once the site has updated, **Swap** on a meal offers **Type your own dish**
- [ ] **2. Back up, and rehearse on the copy.** This only reads the real database. The backup goes in `dejeuner-backups` in your home folder, readable only by you:
  ```bash
  cd /Volumes/Dev/meal-planner && vercel env run -e production -- /bin/sh -c 'npm --prefix /Volumes/Dev/meal-planner-accounts run db:backup'
  ```
  *Test:* it ends with "The rehearsal worked", and every table says "all the owner's". If it says STOP, stop
- [ ] **3. Migrate the real database.** The site can stay up: the version that is live now keeps working afterwards, so there is no rush to step 4:
  ```bash
  cd /Volumes/Dev/meal-planner && vercel env run -e production -- /bin/sh -c 'npm --prefix /Volumes/Dev/meal-planner-accounts run db:migrate'
  ```
  *Test:* it says "Migrations applied to DATABASE_URL". Open the site, tick something on the Shopping List and reload: the tick is still there
- [ ] **4. Put accounts live, with the password still working.** That is everything on `accounts` except its last commit. First check which commit that is; this must print "Remove the app password":
  ```bash
  git -C /Volumes/Dev/meal-planner log -1 --format=%s accounts
  ```
  Then merge the commit before it into `main`, and push `main`, which deploys it. Don't merge `accounts` itself yet:
  ```bash
  git -C /Volumes/Dev/meal-planner merge accounts~1
  ```
  *Test:* log in with your password. Your household, pantry, week and library are all there, and **Profile > Account** exists
- [ ] **5. A few days later, before step 14, take away the safety net.** Until then a row saved without an owner goes to you, which the old version relied on. Follow the comment at the top of `drizzle/after-launch/drop_owner_defaults.sql`, then run the command in step 3 again. *Test:* add and delete a pantry item

If accounts misbehaves between steps 4 and 14, you can go back to the previous deployment in Vercel: it works with the new database. Do that before step 5, and never after other people have joined, because the old version doesn't know whose rows are whose.

### Google (free)

- [ ] **6. Set up the project.** On the [Google Auth Platform](https://console.cloud.google.com/auth/overview), choose **Get started**. App name: Déjeuner. Audience: **External**. Never **Personal**: it lets in only you, and can't be changed later. *Test:* the Audience page says External
- [ ] **7. Make the client.** On **Clients**, choose **Create client**, then **Web application**. Under **Authorized redirect URIs** add exactly `https://meal-planner-ochre-iota.vercel.app/api/auth/google/callback`. Copy the client secret now, because Google shows it only once. No scopes need adding: the app asks only for `openid email`. *Test:* the client lists that address with no slash at the end
- [ ] **8. Add four variables on Vercel** and redeploy:

  | Name | Value |
  | --- | --- |
  | `GOOGLE_CLIENT_ID` | the client ID, ending in `.apps.googleusercontent.com` |
  | `GOOGLE_CLIENT_SECRET` | the client secret |
  | `ADMIN_EMAIL` | the address of the Google account you will sign in with |
  | `APP_URL` | `https://meal-planner-ochre-iota.vercel.app` |

  *Test:* in a private window, **Continue with Google** is on the login page. It opens *your* household and library, not an empty one. A second Google account is refused, because sign-ups are closed

  If your own account is refused with "New accounts are closed", `ADMIN_EMAIL` is missing or isn't exactly that Google account's address. Nothing was made or lost: correct it, redeploy and try again

Google's page will name the site's address, not Déjeuner. Showing the name needs Google's verification, which asks for a home page and a privacy policy on a domain you own. Sign-in works without it, and with only these scopes nobody has to be on a test-user list. Google deletes a client that goes unused for six months.

- [ ] **9. Remove the app password**, only after step 8 has worked on the live site. The order matters:
  1. Merge the rest of `accounts` into `main` and push:
     ```bash
     git -C /Volumes/Dev/meal-planner merge accounts
     ```
  2. *Test:* the site signs you out, once. The login page has no **Log in as the owner**, and **Continue with Google** opens your household
  3. Only now delete `APP_PASSWORD` from Vercel. Until this version is live, deleting it locks everyone out

  If you can't get back in after the push, go back to the previous deployment in Vercel: the password works there. Nothing in the database changes in this step

### Apple (needs a paid Apple Developer membership)

You need to be the Account Holder or an Admin. All of it is under [Certificates, Identifiers & Profiles](https://developer.apple.com/account/resources/identifiers/list).

- [ ] **10. Make an App ID.** Identifiers > **+** > **App IDs** > **App**. Choose an explicit Bundle ID, such as `com.yourname.dejeuner`, and tick **Sign in with Apple**. Apple needs one even though there is no iPhone app. *Test:* it is listed under App IDs
- [ ] **11. Make a key.** Keys > **+**, tick **Sign in with Apple**, choose **Configure** and pick that App ID. Download the `.p8` file now, because Apple lets you download it only once, and keep it somewhere safe. *Test:* you have the file and the 10-character Key ID
- [ ] **12. Make a Services ID.** Identifiers > **+** > **Services IDs**, with an identifier such as `com.yourname.dejeuner.web`. Open it, tick **Sign in with Apple**, choose **Configure** and pick the App ID from step 10. Under **Website URLs** put `meal-planner-ochre-iota.vercel.app, https://meal-planner-ochre-iota.vercel.app/api/auth/apple/callback`. Then **Done**, **Continue** and **Save**. *Test:* reopen it, and both are there
- [ ] **13. Add four variables on Vercel** and redeploy:

  | Name | Value |
  | --- | --- |
  | `APPLE_CLIENT_ID` | the **Services ID** from step 12, not the App ID |
  | `APPLE_TEAM_ID` | your 10-character Team ID, under Membership details |
  | `APPLE_KEY_ID` | the Key ID from step 11 |
  | `APPLE_PRIVATE_KEY` | everything in the `.p8` file, including the BEGIN and END lines |

  *Test:* log in as yourself first, then **Profile > Account > Connect Apple**. Log out, and **Continue with Apple** opens your household. Connect it this way round, because Apple isn't asked for your email and so can't tell that you are the owner. Apple works only on the real site, not on `localhost`

### Open it to other people

- [ ] **14. Set `SIGNUPS_OPEN` to `1`** and redeploy, after step 5. *Test:* sign in with a second Google account. You get an empty household and the shared library with no Edit buttons, and your own account hasn't changed

Neither provider has been tried for real yet: both were built from their documentation and tested with made-up keys. Steps 8 and 13 are the first real try.

### On your phone's Home Screen

This is on the `pwa` branch, which sits on top of `accounts`. Merge it only after step 9.

- [ ] **15. Merge `pwa` into `main`** and push. There is no migration and there are no new settings:
  ```bash
  git -C /Volumes/Dev/meal-planner merge pwa
  ```
- [ ] **16. Add it to your phone.** On an iPhone, open the site in Safari, then **Share > Add to Home Screen**. On Android, open it in Chrome, then **Install app** in the menu. Sign in again inside the new app: an iPhone keeps it separate from Safari. *Test:* it opens full screen, and **Continue with Google** brings you back into the app, signed in
- [ ] **17. Try it with no signal.** Open the Shopping List, turn on airplane mode, tick something, then close the app and open it again. *Test:* the list is there with your tick. Turn airplane mode off, and the tick reaches your pantry

### Good to know

- [ ] Give the design agent `design/dejeuner/ACCOUNTS-BRIEF.md`
- [ ] Everyone browses the one shared library and plans from it. Only the owner adds, edits or deletes recipes, changes a food match, imports a file, uses the save button or types in breakfasts. Other people see none of those buttons, and the app refuses them if asked. Letting people add their own recipes, with your approval to share them, is not built yet
- [ ] AI use is limited per person: 30 requests in their first 24 hours, then 10 a day, and planning a week has its own allowance of 3 a day (the app's own second try at a week is free). Everyone but the owner shares a daily ceiling of 1,000 requests, and they see what they have left under **Profile > Account**. Raise `AI_LIMIT_EVERYONE_PER_DAY` as more people join. At the price of `gpt-6-luna` a person who uses everything every day costs a few cents
- [ ] If you can't get into your own account, **Getting into the owner's account** in `README.md` says what to do for each cause
- [ ] For testing without Google: with `MOCK_EXTERNAL=1` (never on Vercel, or with a `DATABASE_URL`) the login page offers "Sign in for testing", which signs in as any email you type. `ADMIN_EMAIL` opens the owner's account there too, and other emails need `SIGNUPS_OPEN=1`
