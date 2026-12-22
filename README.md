# Meal Prep Pantry

A cloud-based meal builder. It tracks meals, ingredients and macros, with links to store product pages. Data lives in MongoDB Atlas and syncs across your devices.

## Features

- Create and manage meals with per-ingredient tracking
- A pantry of saved ingredients. Enter an ingredient once, then reuse it in any meal
- Barcode lookup through Open Food Facts (and, from the server, USDA FoodData Central and UPCitemdb), OCR label scanning, or pasted label text
- Scan groceries mode (/pantry/scan): save item after item, and choose update or new size when a barcode is already saved
- Automatic macro totals (calories, protein, carbs, fat), per meal and per serving
- Daily macro targets, with each meal shown as a share of them
- Shopping list across several meals, grouped by store, with combined quantities
- Unit conversion within mass and within volume, and between them for ingredients with a density
- Recipe scaling and meal duplication
- Amount entry in grams or in servings, each deriving the other
- Cost tracking, both store cost and the portion actually used
- Sortable ingredient table on desktop, cards on mobile
- CSV and JSON export
- A store per item, typed in or detected from its product URL (H-E-B, Walmart, Sam's Club and others)
- JWT authentication with bcrypt password hashing, and password reset by email
- Installable as a PWA

## Tech stack

**Frontend**
- Vite 8 (build tool)
- React 18
- React Router 7
- Plain JavaScript and plain CSS
- Tesseract.js (OCR)

**Backend**
- Vercel serverless functions (`api/`)
- MongoDB Atlas
- `jsonwebtoken` for tokens, `bcryptjs` for password hashing

**Tests**
- Vitest for unit tests
- Playwright for browser tests, with an in-memory MongoDB

## Getting started

### Prerequisites

- Node.js 22.12 to 24 (CI and Vercel run Node 24)
- npm
- A MongoDB Atlas cluster (the free tier is enough)

### Install

1. Clone the repository.

2. Install the dependencies:
   ```bash
   npm install
   ```

3. Create your environment file:
   ```bash
   cp .env.example .env.local
   ```

4. Edit `.env.local` and set both required values:
   - `MONGODB_URI` — your Atlas connection string
   - `JWT_SECRET` — 32 or more random characters

   Both variables are required. The API throws at startup when either is missing.

   To choose the database:
   - `MONGODB_DB` — the database name. Optional, defaults to `mealprep`
     (previews and staging set it to `mealprep_staging`)

   For password reset email (optional locally, required in production,
   where Vercel sets `VERCEL_ENV=production`):
   - `GMAIL_USER` and `GMAIL_APP_PASSWORD` — required in production. Without
     them production logs a configuration error and sends nothing. Outside
     production (local, `npm run serve:qa`, preview deploys) the reset link
     is logged to the server console instead of sent.
   - `APP_ORIGIN` — the origin used to build reset links, such as
     `https://your-app.vercel.app`. Required in production, where the
     request's Host header is never used: without it no reset link is
     created and an error is logged. Outside production it falls back to the
     request host.
   - `MAIL_FROM_NAME` — optional display name on the From header

   For Kroger store search and prices (optional):
   - `KROGER_CLIENT_ID` and `KROGER_CLIENT_SECRET` — the client id and secret
     of a free application with the Products scope, registered at
     https://developer.kroger.com. Without both, `GET /api/product?zip=` and
     `?upc=&locationId=` answer 503 "Kroger lookup is not configured".

   Email goes through Gmail SMTP, so the app sends as a real Gmail address.
   `GMAIL_APP_PASSWORD` is a Google App Password, not the account password.
   The account needs 2-Step Verification enabled to create one, under
   Google Account then Security then 2-Step Verification then App passwords.

   Generate a secret with:
   ```bash
   node -e "console.log(require('crypto').randomBytes(48).toString('base64url'))"
   ```

### Run locally

`npm run dev` starts Vite on http://localhost:3000. Vite serves the front end only. It does not run the functions in `api/`, so login and meal storage return 404.

To run the front end and the API together, use the Vercel CLI:

```bash
npm install -g vercel
vercel dev
```

`vercel dev` reads `.env.local` and serves both parts on one origin.

### Test

```bash
npm test          # unit tests
npm run test:watch
npm run test:e2e  # browser tests
npm run test:all  # both
```

**Unit tests** cover the nutrition parser, the meal calculations, unit
conversion, the Open Food Facts lookup, export, form validation, the API
client, API payload validation, login token checks and the mailer. They need
no database.

**End-to-end tests** drive a real browser against the real API handlers and
an in-memory MongoDB that starts and stops with the run. They exist because
a form-submission bug once made saving a meal impossible while every unit
test still passed. See [e2e/README.md](e2e/README.md).

Label scanning is tested with recognition stubbed, because real OCR output
varies too much to act as a regression signal. The real tesseract.js
integration has its own test, which the default `npm run test:e2e` skips and
CI runs in its own step:

```bash
E2E_REAL_OCR=1 npm run test:e2e -- ocr-real.spec.js
```

Barcode lookups run on the server (`/api/product`), where Playwright's
`page.route` cannot reach them. The e2e server therefore serves a fake Open
Food Facts (and room for FoodData Central and UPCitemdb) at
`/__e2e/products/…` from `e2e/product-stub-plugin.js`, and `e2e/run.js` and
`e2e/serve.js` point `OFF_API_BASE`, `FDC_API_BASE` and `UPCITEMDB_API_BASE` at
it. A spec programs one answer per code with `stubProduct` (or `stubOats`);
a code nobody programmed answers 404, which reads as "not found". Each test
takes its own code from `uniqueGtin()`, because the server caches every
answer, "not found" included, in a products collection that the whole run
shares: a reused code would return another test's answer. UPCitemdb's
rate-limit windows are shared the same way, so `e2e/run.js` also raises its
limits with `UPCITEMDB_MAX_PER_MINUTE` and `UPCITEMDB_MAX_PER_DAY`;
`npm run serve:qa` keeps the real 6 a minute and 100 a day unless those
variables are set. Under `npm run serve:qa`, program a code with
`POST /__e2e/products/off/{13-digit code}` and a JSON body `{"body": {...}}`.

First run only:

```bash
npx playwright install chromium
```

### Build

```bash
npm run build   # output goes to dist/
npm run preview
```

## Deployment

A bad release? [docs/ROLLBACK.md](docs/ROLLBACK.md) says how to put the last good version back.

1. Create a MongoDB Atlas cluster and a database user.
2. Allow network access from Vercel. Atlas has no fixed egress range for Vercel, so use `0.0.0.0/0` and rely on the database user credentials, or use an Atlas private endpoint.
3. Install the CLI and deploy:
   ```bash
   npm install -g vercel
   vercel
   ```
4. Add the environment variables in the Vercel dashboard, under Settings then Environment Variables.

   Required:
   - `MONGODB_URI` — your Atlas connection string
   - `JWT_SECRET` — 32 or more random characters

   Required in production for password reset:
   - `GMAIL_USER` and `GMAIL_APP_PASSWORD` — the Gmail address and Google App
     Password that send password reset email. Without both, production logs a
     configuration error and sends nothing
   - `APP_ORIGIN` — the origin used to build reset links, so set it to your
     production URL. Without it production logs an error and creates no reset
     link

   Optional:
   - `MONGODB_DB` — the database name. Optional, defaults to `mealprep`
     (previews and staging set it to `mealprep_staging`)
   - `MAIL_FROM_NAME` — display name on the From header. Defaults to
     `Meal Prep Pantry`
   - `FDC_API_KEY` — a free api.data.gov key for USDA FoodData Central, the
     second barcode source. Without it FoodData Central is skipped. Keep it in
     Vercel only, never in the repository
   - `KROGER_CLIENT_ID` and `KROGER_CLIENT_SECRET` — Kroger store search and
     prices (see Install). Kept on the server only

   Leave `VITE_API_URL` unset for a normal Vercel deployment.
5. Deploy to production:
   ```bash
   vercel --prod
   ```

The app creates its own indexes on first request: a unique index on `users.email`,
a compound index on `meals.userId` and `meals.updatedAt`, two indexes on the pantry
collection, a TTL index that expires password reset tokens automatically, and TTL
indexes that empty the `rateLimits` and `krogerCache` collections.

## Linking old meals to items

Meals saved before items existed hold copied ingredient rows with no `itemId`,
so editing an item does not reach them. They keep working from their copy.
`npm run migrate:items` links them once:

```bash
npm run migrate:items                      # dry run: prints the plan, writes nothing
npm run migrate:items -- --apply           # writes the plan
npm run migrate:items -- --user {userId}   # one user only (works with --apply too)
```

It reads `MONGODB_URI` and `MONGODB_DB` like the app and prints the database
name and host first, so check them before going on. For each user, each row
without an `itemId` is linked to the item it was copied from
(`sourceIngredientId`), else to an item with the same barcode, else to an item
with the same name and brand (case and surrounding spaces ignored; a row with no
brand takes the only item with that name). A row that matches nothing gets a new
item built from it, shared by later rows of the same product. Rows with a blank
name are skipped.

The report lists every link, every new item, every skipped row and every linked
row whose calories, macros, serving size, unit or price differ from its item.
After linking, the meal shows the item's values, so read the differences before
applying. `--apply` inserts the new items and sets `itemId` on the rows with
`$set` filtered by the meal's `_id` and `userId`. Every other field of a row is
kept, and nothing is deleted. Running `--apply` again changes nothing.

The app never runs it: a person runs it against production, from a machine that
holds the production `MONGODB_URI`, at a quiet time (a meal edited between the
script's read and its write would lose that edit). Dry run first, then
`--apply`. To undo, unset `itemId` on the rows the report listed and delete the
items it created.

## Usage

### Create an account

On the landing page, choose "Create one", then enter a name, an email address and a password of at least 6 characters.

### Create a meal

1. Choose "New Meal" on the dashboard.
2. Enter the meal name and the servings per meal. Both are required.
3. Choose "Add Ingredient", then expand the row.
4. Fill in the ingredient fields, or scan the label (see below).
5. Enter how many servings of that ingredient the recipe uses.
6. Choose "Save Meal".

Macro totals update as you type.

### Scan a barcode photo

Next to the Barcode field on the pantry page and in each ingredient row, "Scan a barcode photo" takes a photo (or picks one) and reads a UPC-A, UPC-E, EAN-13, EAN-8 or ITF-14 barcode from it in the browser. The code goes into the Barcode field and is looked up as if you had typed it; a UPC-E is expanded to its 12-digit UPC-A first. Chrome on Android and macOS use the browser's own BarcodeDetector; other browsers, iPhone Safari included, load a ZXing WebAssembly reader from this site the first time a photo is read. Nothing is uploaded. If no barcode is found, take a sharper, closer photo or type the number.

### Scan a nutrition label

1. Expand the ingredient row.
2. Either choose "Upload Photo", or drag an image onto the upload area.
3. Wait for OCR. The progress percentage appears during processing.
4. Review the extracted values and correct any that are wrong.

You can also paste the label text into the "Or paste nutrition text" box and choose "Parse Text". This is faster and more accurate than OCR when you can copy the text.

The parser reads the serving size, the servings per container, the calories, the protein, the total carbohydrate and the total fat.

**Example**

- The label reads "1 serving (240g) = 110 cal, 3g protein".
- The recipe uses 2.5 servings.
- The ingredient total is 2.5 × 110 = 275 calories.

**For the best OCR results**
- Use a clear, well-lit photo.
- Keep the whole label in frame and in focus.
- Avoid glare and shadows.

OCR misreads are common. Always check the values it fills in.

### Scan groceries

On Items, choose "Scan groceries" (or open `/pantry/scan`). Type or scan a barcode, check the values and choose "Save to pantry"; the barcode field is ready for the next item straight after, and "Added this session" lists what you saved. A code Open Food Facts does not know offers "Add by hand". When the barcode is already on a saved item, the page asks first: "Update {name}" (price, notes and the product link are kept), "Add as a new size", or "Cancel".

### Product links

Enter a full `http://` or `https://` product URL. The app shows an "Open" link on the meal view. Leaving the Product URL box fills a blank Store with the name derived from the host; a store you typed is kept. The shopping list and the meal view use the item's Store, or the URL's store when it has none. Other URL schemes are rejected. Adding items to a cart is manual. [docs/STORES.md](docs/STORES.md) lists the supported stores and input methods and is updated by every store or input-method change.

## Data storage

All data lives in MongoDB Atlas, in the `mealprep` database unless `MONGODB_DB` names another.

- `users` — one document per account: `name`, `email`, a bcrypt `password` hash, optional `targets`, `createdAt`, and `passwordChangedAt`, the time of the last password reset or change. It is absent on accounts that never did either, and is used to reject older login tokens
- `meals` — one document per meal, owned through a `userId` field
- `ingredients` — the pantry. Values are **copied** into a meal when added, so editing
  a pantry item never rewrites a meal you already saved
- `passwordResets` — hashed, single-use reset tokens that expire after 30 minutes
- `products` — a cache of public product data shared by all users (no user ids), one document per barcode with `_id` = the GTIN-14: `product` (or null when no source has it), `source`, `reason` and `fetchedAt`. A product is reused for 30 days and a not-found for 1 day; failed lookups are never stored, and when a refresh fails the old product is served marked `stale`. Nothing else reads it, so it can be dropped at any time
- `krogerCache` — a cache of Kroger's public store and price answers shared by all users (no user ids): `_id` is the lookup key (`loc:{zip}` or `price:{locationId}:{upc}`), plus `value` and `expiresAt`. Stores are kept 24 hours and prices 1 hour; failed lookups are never stored. The `kroger_cache_ttl` index removes each document once `expiresAt` passes, and the collection can be dropped at any time
- `rateLimits` — short-lived counters: login, sign-up and password-reset attempts per IP, change-password and delete-account attempts per account, Kroger lookups per account, and the one-minute wait between reset emails to one address

The browser stores only the JWT and a cached copy of your name and email, both in `localStorage`. Clearing browser data logs you out. It does not delete your meals.

## Project structure

```
meal-prep-pantry/
├── api/                      # Vercel serverless functions
│   ├── auth/
│   │   ├── forgot-password.js  # POST, emails a reset link
│   │   ├── login.js
│   │   ├── register.js
│   │   └── reset-password.js   # POST, sets a new password from a token
│   ├── ingredients/
│   │   └── index.js          # Pantry: GET list, POST create
│   ├── meals/
│   │   └── index.js          # GET list, POST create
│   ├── user/
│   │   ├── index.js          # DELETE, deletes the account with its meals, pantry items and reset tokens (deleteAccountData)
│   │   ├── password.js       # POST, changes the password given the current one
│   │   └── profile.js        # GET, PUT name and daily targets
│   ├── ingredient.js         # GET, PUT, DELETE one pantry item by ?id=
│   ├── meal.js               # GET, PUT, DELETE one meal by ?id=
│   └── product.js            # GET one product by ?gtin= from the shared products cache or the sources in productLookup.js (Open Food Facts, FoodData Central, UPCitemdb); Kroger stores by ?zip= and a price by ?upc=&locationId= (signed-in users; the 12th function, Vercel Hobby's limit)
├── lib/                      # Server-side shared code
│   ├── auth.js               # JWT sign, verify, response helpers
│   ├── kroger.js             # Kroger API client: app token, stores near a ZIP (findLocations), a UPC's price at a store (getProductAtLocation)
│   ├── krogerLookup.js       # Kroger lookups for api/product.js: the shared krogerCache, the per-user hourly limit and the error answers
│   ├── mailer.js             # Gmail SMTP mail, logs instead when unset
│   ├── mealItems.js          # Resolves meal rows linked to items
│   ├── migrateMealItems.js   # Plans linking old meal rows to items (planMigration)
│   ├── mongodb.js            # Connection and index creation
│   ├── productLookup.js      # Product lookup by GTIN-14: the ordered sources (Open Food Facts, USDA FoodData Central, UPCitemdb), the Product shape, and the products cache rules (getProduct)
│   ├── passwordRules.js      # Password length limits shared by the API and the front end (MIN_PASSWORD_LENGTH, MAX_PASSWORD_BYTES)
│   ├── rateLimit.js          # Client IP lookup (getClientKey) for the per-IP limits
│   ├── rateLimitStore.js     # Fixed-window rate limiter with counters in MongoDB (consumeWindow, resetWindow), so login, sign-up, password-reset, change-password and delete-account limits hold across serverless instances
│   ├── urlSafety.js          # Which product URLs are safe, shared with the front end
│   ├── validation.js         # Payload validation
│   └── __tests__/
├── src/
│   ├── main.jsx
│   ├── App.jsx               # Routing and session state
│   ├── styles.css
│   ├── pages/
│   │   ├── Landing.jsx
│   │   ├── Dashboard.jsx
│   │   ├── MealEdit.jsx
│   │   ├── MealView.jsx
│   │   ├── Items.jsx           # Saved items
│   │   ├── ScanGroceries.jsx   # Scan groceries: save item after item (/pantry/scan)
│   │   ├── ShoppingList.jsx    # Combined list for chosen meals, by store
│   │   ├── Settings.jsx        # Name, daily targets and export
│   │   ├── ForgotPassword.jsx  # Request a reset link
│   │   └── ResetPassword.jsx   # Set a new password from the link
│   ├── components/
│   │   ├── AppNav.jsx              # Header for signed-in pages
│   │   ├── MealForm.jsx
│   │   ├── IngredientPicker.jsx    # Add pantry items to a meal
│   │   ├── IngredientRow.jsx
│   │   ├── BarcodeLookup.jsx       # Look up a product by barcode
│   │   ├── MacroTotals.jsx
│   │   ├── ConfirmDialog.jsx       # Modal confirmation
│   │   ├── Toast.jsx               # Transient status messages
│   │   ├── ErrorBoundary.jsx
│   │   └── RouteErrorBoundary.jsx  # Per-route boundary that keeps the navigation
│   ├── hooks/
│   │   └── useUnsavedChanges.js  # Warns before closing with unsaved edits
│   └── utils/
│       ├── api.js            # Fetch client, token handling
│       ├── mealCalc.js       # Shared macro and serving math
│       ├── mealIngredient.js # Blank and pantry-copied meal ingredients
│       ├── nutritionParser.js
│       ├── units.js          # Unit conversion and quantities
│       ├── foodFacts.js      # Barcode lookup through /api/product, and the Open Food Facts product mapping
│       ├── exportData.js     # CSV/JSON export
│       ├── formValidation.js # Reports fields the browser rejects
│       └── __tests__/
├── e2e/                      # Browser tests
│   ├── run.js                # Starts the database, the server, then Playwright
│   ├── serve.js              # Runs the app for QA (npm run serve:qa)
│   ├── port.js               # Checks that a port is free before serve.js starts
│   ├── vercel-api-plugin.js  # Serves api/ the way Vercel functions do
│   ├── product-stub-plugin.js # Programmable stand-in for the product databases (stubProduct)
│   ├── fixtures.js           # Per-test accounts and seeding helpers
│   ├── stubs/                # tesseract.js stand-in, for deterministic OCR
│   └── specs/
├── scripts/
│   └── migrate-meal-items.js # Links old meal rows to items (npm run migrate:items)
├── docs/
│   ├── STORES.md             # Supported stores and input methods (updated by every store or input-method change)
│   └── research/             # Research notes, such as add-to-cart.md
├── public/                   # PWA manifest and icon
├── .env.example              # Template for .env.local
├── index.html
├── vercel.json
├── vite.config.js
└── package.json
```

## Security notes

- Passwords are hashed with bcrypt at 10 rounds. bcrypt ignores bytes past 72, so the API rejects longer passwords rather than storing a truncated one.
- Tokens are JWTs with a 30-day expiry, held in `localStorage`. A password reset, or a password change in Settings, rejects every token issued to that account before it: `lib/auth.js` checks each token against `users.passwordChangedAt`. Tokens of a deleted account are rejected too. There is no revocation list, so one single token cannot be revoked. Logout only removes it from the browser. Changing `JWT_SECRET` invalidates every existing token.
- Every meal query filters on the authenticated `userId`, so one account cannot read or change another account's meals.
- Product URLs are restricted to `http:` and `https:` on both the client and the server, so a `javascript:` URL cannot reach an anchor `href`.
- Login and password-reset requests are each limited to 10 per IP per 15 minutes. The counters are in MongoDB (`lib/rateLimitStore.js`), so the limits hold across serverless instances. If the counters cannot be reached, login goes on without the limit, and a reset request sends no email.
- Changing the password and deleting the account in Settings are each limited to 10 attempts per account per 15 minutes, counted in the same MongoDB store, so the limits hold across serverless instances. If the counters cannot be reached, both go on without the limit, and the password check still applies.
- Kroger lookups (`/api/product?zip=` and `?upc=&locationId=`) are limited to 100 per account per hour, counting only lookups that miss the shared cache, in the same MongoDB store. If the counters cannot be reached, lookups go on without the limit. `KROGER_CLIENT_ID` and `KROGER_CLIENT_SECRET` stay on the server: no response or log contains them or Kroger's token.
- The Gmail App Password grants mail access to that account and bypasses 2-Step Verification for sending. Keep it in the deployment environment only, never in the repository.
- The front end and the API share one origin, so the API sets no CORS headers. Setting `VITE_API_URL` to a different origin will fail CORS until you add the headers back deliberately.

## Known limitations

- Ingredient prices are stored as floating-point numbers. Cost totals can drift by a fraction of a cent.
- Mass and volume convert into each other only for ingredients that have a density. Meals
  and pantry items without one still show grams and cups separately.
- Open Food Facts coverage is good for packaged groceries and thin for fresh produce.
- USDA FoodData Central is asked only when `FDC_API_KEY` is set, and covers US branded foods only.
- UPCitemdb's free trial allows 6 lookups a minute and 100 a day, shared by all users. Past
  that, a lookup that reaches it answers 'unavailable' until the window resets. It gives a
  name, brand, image and package size but no nutrition.
- Gmail caps a free account near 500 recipients per day. Password resets sit far below that, but it is not a bulk sending path.
- There is no pagination on the dashboard.
- The PWA has a manifest and an icon but no offline service worker yet.

## Possible future work

- Meal planning calendar

## License

For personal use. Modify and adapt as you need.

## Run it for QA

`npm ci`, then `npm run serve:qa`. It serves the app at http://localhost:3210 with the
real API handlers and an empty in-memory MongoDB, and stays up until stopped. Register any
account with an `.invalid` email address. No mail is sent: password reset links are printed
to the server console. Set `E2E_PORT` to use another port. Unit tests: `npm test`. Browser
tests: `npm run test:e2e` (they start their own server).
