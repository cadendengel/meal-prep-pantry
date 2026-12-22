# End-to-end tests

Browser tests that drive the real app against real API handlers and a real
database.

## Why these exist

A `step="0.1"` constraint on the "Servings used" field once made saving a
meal impossible. Entering an amount in grams derives a fractional serving
count, the browser rejected it, and native validation blocks submit before
any handler runs. The Save button did nothing: no error, no request, no
clue.

The unit tests passed. The build passed. Every database integration check
passed. None of them submit a form, so none of them could see it.

These tests cover that class of defect.

## Running them

```bash
npm run test:e2e              # everything
npm run test:e2e -- --headed  # watch it happen
npm run test:e2e -- --ui      # the Playwright inspector
npm run test:e2e -- meal-save.spec.js
npm run test:e2e -- --grep "fractional"
npm run test:all              # unit tests, then these
```

Nothing needs installing beyond `npm install` and `npx playwright install
chromium`. The database is an in-memory MongoDB that starts and stops with
the run.

## How it fits together

`e2e/run.js` owns the lifecycle, in this order:

1. Check that nothing is listening on the port (`E2E_PORT`, default 3210),
   and exit with a message if something is.
2. Start an in-memory MongoDB.
3. Start Vite with `vite.config.e2e.js`, pointed at that database.
4. Request every API route once, so Vite compiles each handler before the
   tests begin rather than under parallel load.
5. Run Playwright.
6. Stop everything, whatever the outcome.

Playwright's own `webServer` option cannot do this, because the server needs
the database URI and that URI only exists once the database has started.

`e2e/vercel-api-plugin.js` serves `api/` the way Vercel functions do. It
reads the rewrites out of `vercel.json`, so a rewrite added for production
is exercised here too. The handlers are the real ones, not stubs.

## In CI

`.github/workflows/test.yml` runs these tests in three parts at the same time,
each with its own server and database. Every test is in exactly one part:

| Check | Runs |
| --- | --- |
| `test` | Build, unit tests, part 1 (`--shard=1/3`), the real OCR tests, then waits for the other two |
| `browser (2)` | Part 2 |
| `browser (3)` | Part 3 |

`test` is the required check. Its last test step, `scripts/wait-for-jobs.mjs`,
passes only when both browser jobs ended in success, and otherwise prints which
part did not and its address. A part whose tests fail uploads its report as
`playwright-report-1`, `-2` or `-3`.

To repeat one part locally: `npm run test:e2e -- --shard=2/3`.

To run a failed check again on GitHub, use "Re-run all jobs". Running only one
browser job again does not run `test` again, so `test` stays red.

To change the number of parts, change every `--shard`, the matrix in the
workflow, and `EXPECTED_JOBS` in the script.

## Conventions

- **One account per test.** The `account` fixture registers a fresh user, so
  tests run in parallel without seeing each other's data, and a failed run
  leaves nothing behind that breaks the next one.
- **Addresses end in `.invalid`.** That top-level domain is reserved by
  RFC 2606 and can never receive mail.
- **Mail is never sent.** The runner clears `GMAIL_USER` and
  `GMAIL_APP_PASSWORD`, so the mailer logs instead of sending.
- **The product databases are stubbed on the server.** Lookups go through
  `/api/product`, so `page.route` cannot stub them. `e2e/product-stub-plugin.js`
  answers the server instead (run.js points `OFF_API_BASE` and friends at it),
  and a test programs its answer with `stubProduct` or `stubOats` before the
  lookup. Barcode tests then do not depend on the network or on someone
  else's data staying the same.
- **One barcode per test.** The server caches each answer for the whole run,
  "not found" included, so take a fresh code from `uniqueGtin()` for every
  stubbed answer, and never reuse one with a different answer.
- **Seed through the API, assert through the UI.** A test about the
  shopping list should not fail because meal creation broke. Setup uses
  `seedMeal` and `seedPantryItem`; the browser is used for the behaviour
  under test.
- **Never use `.all()` on a list that loads asynchronously** without first
  asserting its count. `.all()` takes an immediate snapshot and does not
  retry, unlike every other Playwright locator method.
- **Use `fillAndSettle` when a submit follows a fill.** These are
  controlled inputs, so the state a submit handler reads is set during the
  render after `fill`. Clicking Save immediately can send the previous
  value, which surfaces later as a puzzling empty or stale field rather
  than as an obvious race. Plain `fill` is fine when the test only asserts
  on what is displayed.
- **Assert the request payload for anything that saves.** A stale value is
  then reported at its cause instead of as a confusing later symptom.

## Projects

- `desktop` — 1280x900 Chromium, everything except `mobile.spec.js`.
- `mobile` — iPhone 13 viewport with touch, on Chromium. These tests check
  the CSS breakpoint, not engine-specific rendering, so requiring a WebKit
  download would cost more than it proves.

## What is covered

| File | Covers |
| --- | --- |
| `meal-save.spec.js` | The save regression: grams entry, scaling, computed values, blocked-submit reporting |
| `auth.spec.js` | Register, login, logout, route guards, expired token recovery, corrupt storage, reset entry points |
| `password-reset.spec.js` | Finishing a reset and signing in with the new password, wrong, expired and used links, short and mismatched passwords, 390 px |
| `pantry.spec.js` | Ingredient CRUD, barcode fill, search, URL validation, cross-account isolation |
| `barcode-confirm.spec.js` | The "Check the product" dialog after a barcode lookup: edits, calorie warning, Cancel, per-100 g, meal rows, 390 px |
| `scan-groceries.spec.js` | /pantry/scan: two saves in a row, the 'Already in your pantry' prompt (Update keeps price, Add as a new size), Add by hand, old barcodes, signed out, 390 px |
| `shopping-list.spec.js` | Store grouping, combining across meals, unit conversion, prorated cost, link safety |
| `item-store.spec.js` | The Store box: filling from the Product URL, grouping, meal and item views, records without a store, 390 px |
| `dashboard.spec.js` | Per-serving macros, sort, filter, duplicate, delete, goal share |
| `meal-view.spec.js` | Totals, targets, per-100 g, CSV export, link safety |
| `meal-cost.spec.js` | Actual cost with no servings used, without servings per container, and prorated, on every screen that shows it |
| `settings.spec.js` | Targets, rename, CSV and JSON export |
| `unsaved-changes.spec.js` | The dirty guard on new and existing meals |
| `accessibility.spec.js` | Label association, keyboard sorting, `aria-sort`, focus trapping |
| `mobile.spec.js` | Card layout, no horizontal overflow, collapsed nav, saving on a phone |
| `ocr.spec.js` | Label scanning and the paste-text path, with recognition stubbed |
| `ocr-real.spec.js` | The real tesseract.js integration. The default `npm run test:e2e` skips it; CI runs it in its own step of the `test` job |

## OCR

Real OCR output varies with fonts, lighting and compression, so it cannot
act as a regression signal. `ocr.spec.js` swaps `tesseract.js` for
`e2e/stubs/tesseract.js` through a Vite alias in `vite.config.e2e.js`, and
the test chooses what recognition returns:

```js
await setOcrResult(page, { text: OCR_FULL_LABEL });
await uploadLabelImage(page);
```

Everything around recognition stays real: file-type validation, decoding
the image onto a canvas, the progress indicator, parsing, applying values
to the form, error handling and worker termination. The stub also records
its calls, so a test can assert the worker was terminated rather than
leaked.

Stubbing means nothing would notice if the tesseract.js API changed, so
`ocr-real.spec.js` covers that separately against the real library:

```bash
E2E_REAL_OCR=1 npm run test:e2e -- ocr-real.spec.js
```

It renders a clean label to a PNG, scans it, and asserts only the calories
and protein figures. Asserting every field would turn it into a test of OCR
accuracy rather than of the integration. A second test blocks the worker
script and checks that the error says why.

The default `npm run test:e2e` skips it, because the other specs need the
stub. CI runs it in its own step of the `test` job, after part 1. The worker,
core and language data come from `node_modules`, served by the app itself.

## Checking that a test can fail

A regression test that cannot fail is worse than none, because it reads as
coverage. Confirm one by reintroducing the bug and watching it go red:

```bash
# Put step="0.1" back on the servings field in IngredientRow.jsx
npm run test:e2e -- meal-save.spec.js   # 3 tests must fail
```

Every test here was checked that way when it was written.
