# Déjeuner

A phone-first web app for planning a household's meals: who eats and what they can't have,
what is in the pantry, batch prep, a library of recipe ideas, a weekly plan with a shopping
list, and food notes. Each account has a household of its own; the recipe library is shared.

It runs with no outside services and no keys. Each outside service is replaced by a placeholder
until you add its key, and the screens say so.

**Check labels.** Allergy and diet rules are matched against ingredient names, not against
real products, and the blocked-food lists were not checked against a medical or official
source. The app also doesn't know what guests can't eat.

## Recipes, lunches and extras

The library is the menu. Recipes get into it three ways, and only ingredient lines and a few
details are kept, never directions:

- **The save button** reads the recipe page you are looking at, in your own browser, so sites
  that block apps still work. Set it up in **Library > Set up the save button** (a Shortcut on
  iPhone, a bookmark on a computer or Android).
- **A recipe file** (JSON Lines, one recipe per line) goes in through **Library > Import a
  file**. Nothing is fetched. New recipes are read by the AI in one batch job where the
  provider has a batch mode. Importing the same file again as it grows only adds what is new.
- **Pasted links**, fetched by the server. A site that refuses becomes a blank card for the
  save button to fill in.

Recipes whose kind or meal isn't clear wait on the **Check these** list in the Library.

**Plan my week** narrows the library in code to recipes that are safe and suit the week, and
one AI call picks from them. The AI writes a new meal only where the library has nothing that
fits, or when you tap **Something new**. Swapping a meal from the library costs no AI call.

Lunches are the night before's leftovers. **Give it its own meal** switches a day to a bowl
from the week's preps, a quick recipe, or an AI idea if neither fits. **Profile > Packed
lunches** marks the days lunch has to travel.

Sides, sauces, dressings, breads, snacks and desserts are **extras**. They are never planned as
a meal; add one to a meal, a day or the week, and its food joins the shopping list.

## Batch prep

The **Prep** screen holds templates for grains, beans and lentils, stocks, dressings, cooked
proteins, roasted vegetables, quick pickles and ferments. Copy or change any of them, switch
the main ingredient, a vegetable in a mix, or the cooking method (stovetop, oven, pressure
cooker, rice cooker); the water, yield, time and keeping time follow. You can also type in one
the app doesn't know, or write your own. They hold amounts and times, not directions.

**Plan my week** starts by asking which preps to use: ones you add there, ones already planned,
and ones in the pantry. Library meals and AI ideas then favor them, each only on days between
when it is ready and its use-by date. The week view says which meals use which prep, and what
would be left over or can't be used. **Re-plan unlocked** and swaps keep favoring them. A prep
that breaks someone's rule is never planned for them. Planning uses no more AI calls than
before, and the Prep screen itself makes none.

A planned batch puts what you lack on the shopping list. **Made it** (or **Started it** for a
ferment) takes the inputs out of the pantry and puts the result in, with a use-by date; hard
rules are checked against everything that went into it. A ferment is not used until the day it
is ready.

For a grain, legume or protein, the weight you enter on **Made it** and the amount you took say
what that batch's cooked weight stands for dry or raw, which the shopping list, cooking and
nutrition then use. The amount you take is the amount counted as used: if you used more than
the pantry had, change the amount to what you used, and **Made it** says so when the pantry is
short. Another grain, bean or meat taken through "Used something else?" counts in place of the
main ingredient. Every such item shows an **Already cooked / Dry / raw** switch. The app guesses
its starting position from the item's name and unit (canned, jarred, cooked, a precooked or frozen
cooked pack, cured meat or a prepared dish such as refried beans start as already cooked; "dried",
"dry", "uncooked" and "par-boiled" stay dry whatever the container), but **the switch is what
counts** and nothing overrides it: already cooked counts the weight divided by the usual
cooked-to-dry ratio, dry or raw counts it as it is. The ratio stored for the batch, the weight the
field starts from, and the shopping list, pantry cover, cooking and nutrition afterwards all
follow it, so a wrong guess is always one tap to fix. Through the API, each item in `takes` of
`POST /api/prep/batches/:id/make` takes an optional `cooked` boolean; left out, the guess is used.
For any other batch (dressings, sauces, stock,
roasted vegetables, pickles, ferments) each input counts as the amount taken of it, and the weight
field starts from what that makes; an input the pantry doesn't hold keeps the recipe's amount.
Cooked food you typed into the pantry yourself is converted at the table's
ratio, not at the weight one of your batches came to.

Pickles are refrigerator pickles and ferments go in the fridge when done. Nothing here is
canning or safe on a shelf. Ferment figures are for shredded vegetables salted dry (2.25% of
their weight; the app warns below 2%).

The water, vinegar, yields, weights and cooking times are rough figures written by the build
agent, not from a published source. Keeping times, temperatures and ferment salt follow US
food-safety and university extension guidance, taking the shorter figure where unsure; which is
which is in `verification/phase-9/BUILD_NOTES.md`. All of them can be edited.

To teach it another food, add a row to `src/lib/prep/table.ts`.

## On a phone

The app can go on a phone's Home Screen (Safari: **Share > Add to Home Screen**; Chrome:
**Install app**). It then opens full screen, like any other app.

With no signal it shows the last shopping list you looked at. Ticks are kept on the phone and
sent when the app can be reached again. If the list has changed by then, it names what it couldn't
tick off. Everything else needs a connection.

That list and those ticks are the only household data kept on the phone, in the browser's local
storage. Logging out deletes them. The worker behind this (`public/sw.js`) keeps one page,
`/offline`, which has nobody's data in it. It doesn't run under `npm run dev`: to try it, use
`npm run build` and `npm run start`.

## Setup

You need Node 22 or newer.

```sh
npm install
cp .env.example .env.local    # then set SESSION_SECRET and a way to sign in, below
npm run dev                   # http://localhost:3000
```

Google and Apple are the only ways in, for the owner too. On your own computer, either:

- **Without Google keys:** set `MOCK_EXTERNAL=1` and `ADMIN_EMAIL` to any address, and leave
  `DATABASE_URL` empty. The login page then has a test sign-in. Type that address to open the
  owner's account. AI, nutrition and links use placeholders in this mode.
- **With Google keys:** set `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` and `ADMIN_EMAIL`, and add
  `http://localhost:3000/api/auth/google/callback` to the client's redirect URIs. Use this for
  real AI. Apple doesn't work on `localhost`.

The first run creates a local database in `.data/pglite`. Sign in and tap **Set up your
household**.

## Environment variables

Put them in `.env.local` locally, and in the project settings on Vercel. Never commit them.
An empty value counts as not set.

| Variable | Needed | What it does |
| --- | --- | --- |
| `SESSION_SECRET` | Yes | Signs the session cookie. At least 16 characters: `openssl rand -base64 32`. |
| `ADMIN_EMAIL` | Yes | The owner's email: exactly the address of their Google account. The only way into the owner's account the first time. |
| `SIGNUPS_OPEN` | No | `1` lets new people make accounts. Empty means only the people who already have one can sign in. |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | Yes, for the owner's first sign-in | The button appears once both are set. |
| `APPLE_CLIENT_ID`, `APPLE_TEAM_ID`, `APPLE_KEY_ID`, `APPLE_PRIVATE_KEY` | For Apple sign-in | The button appears once all four are set. |
| `APP_URL` | No | The site's address, if it differs from the one registered with Google and Apple. |
| `DATABASE_URL` | On Vercel | Postgres. Empty means the local database. |
| `AI_API_KEY` | For real AI | Reads pantry lists, photos and recipes (links, saved pages, imported files), plans meals, estimates quick logs. |
| `AI_PROVIDER` | With `AI_API_KEY` | Which service the key belongs to. Only `openai` is supported so far. |
| `AI_MODEL` | With `AI_API_KEY` | No built-in default. For example `gpt-6.1-terra`. It must accept images and structured output. |
| `FDC_API_KEY` | For real nutrition | USDA FoodData Central (free from api.data.gov). |
| `YOUTUBE_API_KEY` | No | Adds video descriptions. Without it only a video's title and channel are read. |
| `BLOB_READ_WRITE_TOKEN` | No | Vercel Blob, private store. Pantry photos are read and not kept, so the app stores nothing there yet. |
| `AI_LIMIT_PER_MINUTE` | No | Most AI requests a minute for the owner. Defaults to 20. |
| `AI_LIMIT_PER_DAY` | No | Most AI requests a day (UTC) for the owner. Defaults to 300. |
| `AI_LIMIT_PERSON_FIRST_DAY`, `AI_LIMIT_PERSON_PER_DAY` | No | The same for each other person: 30 in their first 24 hours, then 10 a day. |
| `AI_LIMIT_PERSON_PLANS_PER_DAY` | No | Weeks each other person can plan a day, counted apart from the rest. Defaults to 3. When the app asks the AI a second time for the same week, that is free. |
| `AI_LIMIT_EVERYONE_PER_DAY` | No | Most AI requests a day for everyone but the owner together. Defaults to 1,000. |
| `MOCK_EXTERNAL` | No | `1` forces every outside service to its placeholder. With no `DATABASE_URL` it also turns on the local test sign-in, which never works on Vercel. |
| `PGLITE_DIR`, `STORAGE_DIR` | No | Where local data goes. |

Changing `SESSION_SECRET` signs everyone out. Without it, or without Google or Apple, nobody
can sign in, and the login page says what is missing.

### Getting into the owner's account

The owner's account is the first one, and holds everything saved so far. A Google login opens it
when Google has verified that its address is `ADMIN_EMAIL`. After that the login itself is
remembered. Apple can't be the first way in, because the app doesn't ask it for an email. Sign in
with Google, then connect Apple under **Profile > Account**.

- **`ADMIN_EMAIL` is missing or wrong.** While sign-ups are closed you see "New accounts are
  closed". While they are open you land in a new, empty household. Either way nothing is lost:
  correct `ADMIN_EMAIL`, redeploy, log out and sign in with Google again. That opens your own account, even
  if the login had made an empty one.
- **It was someone else's address, and they signed in.** They are in your account, and correcting
  the address doesn't put them out. Correct it, run `delete from identities where user_id = 1;` in
  Neon's SQL editor, change `SESSION_SECRET` and redeploy. Then sign in with Google again.
- **You lost that Google account.** Set `ADMIN_EMAIL` to another Google account's address and
  redeploy, then sign in with that one. To shut the old login out too, follow the step above.

## Commands

| Command | What it does |
| --- | --- |
| `npm run dev` | Local server. |
| `npm run build`, `npm start` | Production build and server. |
| `npm run typecheck` | TypeScript. |
| `npm run lint` | ESLint. |
| `npm test` | Unit tests. No network, no keys. |
| `npm run e2e` | Browser tests at phone size, with placeholders. Installs Chromium the first time. |
| `npm run e2e:journey` | One run through the whole app from an empty database. |
| `npm run smoke:live` | One small real call to each service that has a key. Costs a little. |
| `npm run db:generate` | Writes a migration after a change to `src/lib/db/schema.ts`. |
| `npm run db:migrate` | Applies migrations to `DATABASE_URL`, or to the local database. |

Set `SCREENSHOTS_DIR` to an existing folder to save screenshots from the browser tests.

## Going live (Vercel)

No `vercel.json` is needed: the slow routes set their own time limits.

1. Create a Vercel project from this repository.
2. In the project, add **Neon Postgres** from the Marketplace and check that `DATABASE_URL`
   was set. Pick a database region close to the function region.
3. Add `SESSION_SECRET`, `ADMIN_EMAIL`, `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `APP_URL`,
   `AI_PROVIDER`, `AI_API_KEY`, `AI_MODEL` and `FDC_API_KEY` (and
   `YOUTUBE_API_KEY` if you want it) for **Production**. A preview deployment that has the
   same `DATABASE_URL` reads and changes your real data, so give previews their own
   database or none.
4. Create the tables, from your computer: put the production `DATABASE_URL` in `.env.local`
   and run `npm run db:migrate`. Do this **before** the first deploy and again before any
   update that adds a file to `drizzle/`. Without it, signing in says it didn't finish. When there is already data to lose, run `npm run db:backup` first: it saves
   a copy in `~/dejeuner-backups` (it needs `pg_dump`, from Homebrew's `libpq`) and tries the
   migrations on that copy.
5. With your keys in `.env.local`, run `npm run smoke:live`. Then take the production
   `DATABASE_URL` out of `.env.local`, so that `npm run dev` uses the local database again.
6. Deploy. Vercel picks the Node.js version from `engines` in `package.json`, over the
   project setting: `>=22` means the newest it offers. To stay on one, change it to, say,
   `24.x`.
7. Open the site on your phone, sign in with Google, set up your household, and add it to your home
   screen. Plan one real week and see how long it takes.

Also set a monthly spending limit in your AI provider account.

### Limits to know

- **Planning time.** A week is one AI answer: short when the library covers the week, since
  the AI answers with recipe numbers, and long when it has to write most of the meals. The
  app waits up to 4 minutes, and the route is allowed 300 seconds, the most on Vercel's Hobby
  plan. It has not been timed with a real key.
- **Imports.** A batch job can take up to 24 hours. Results are collected while the Library or
  the import screen is open. Reading thousands of recipes costs real money, so try a small
  file first.
- **AI requests.** Past the limits above, the app says to wait. Answers already saved
  don't count.
- **Uploads.** Up to 5 photos (JPEG, PNG, GIF or WebP), 4 MB together.
- **Accounts.** Everyone has their own household, pantry, plans and notes. The recipe library
  and food matches are shared, and only the owner changes them. An account is one household:
  two people can't share a week from separate logins. There is no way to delete an account
  from the app yet.
- **Planning around preps** favors them; it can't promise to finish them. A big batch can
  have some left, and preps that only fit the last day or two may not all find a meal. The
  week view says so.
- **Prepped food and rules.** A prepped item that breaks someone's rule hides meals that
  would use it, rather than planning to buy a fresh one. Once you have made a dressing or
  sauce, meals naming it are checked against what went into it, even after it is used up.
- **Security updates.** Next.js's own upgrade reminders are switched off in
  `next.config.ts`. Run `npm audit` and `npm outdated` now and then.

## How it is put together

- `src/app` holds pages and API routes; `src/proxy.ts` turns away anyone not logged in,
  and each route checks again.
- `src/lib/adapters` holds the outside services, each with a live and a placeholder
  version. Their calls go through `src/lib/cache`, so a repeated request costs nothing.
- Recipe pages are fetched only from public web addresses, and cooking instructions are
  never stored.
- `tests/unit`, `tests/e2e` and `tests/journey` are the builder's tests; `tests/verifier`
  belongs to the verifier.
- `V1_BUILD_PLAN.md` is the plan, and `USER_TODO.md` lists what still needs you.
