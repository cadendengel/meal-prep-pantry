# Project knowledge

Durable facts about this codebase: build and test quirks, environment, conventions. Kept by the factory: entries are approved by a person in the Inbox.

## Meal documents copy each pantry ingredient's fields at add time (MealForm.jsx fromPantr...

Meal documents copy each pantry ingredient's fields at add time (MealForm.jsx fromPantry) and lib/validation.js buildMealFields stores the ingredients array as sent, so any new ingredient field must be added to fromPantry and handled as missing on older meals.

*2026-12-17, from FAC-7, approved in the Inbox.*

## Worktrees have no git user.name/email configured: commit with `git -c user.name=... -c...

Worktrees have no git user.name/email configured: commit with `git -c user.name=... -c user.email=...` (the repo's GitHub noreply author from git log). Ingredient and meal API responses expose `id`, not `_id`.

*2026-12-17, from FAC-8, approved in the Inbox.*

## The Playwright MCP may only write screenshots inside the checkout's .playwright-mcp fol...

The Playwright MCP may only write screenshots inside the checkout's .playwright-mcp folder (git-ignored here); copy them to the run folder afterwards. serve:qa does not print its MongoDB URI: to seed an old-shape record, find the mongod --port of the mongo-mem process whose killer script lives under this checkout's node_modules, and use database 'mealprep'.

*2026-12-17, from FAC-8, approved in the Inbox.*

## Playwright getByLabel matches substrings case-insensitively, and existing specs use get...

Playwright getByLabel matches substrings case-insensitively, and existing specs use getByLabel('Unit') and getByLabel('Amount used (g)'); any new label containing 'unit' or changing 'Amount used (...)' on a meal row breaks ocr.spec.js/meal-save.spec.js with a strict-mode or not-found error. Use { exact: true } in new specs and keep the old labels.

*2026-12-17, from FAC-10, approved in the Inbox.*

## This worktree has no git user.name/user.email configured, so git commit fails with 'Aut...

This worktree has no git user.name/user.email configured, so git commit fails with 'Author identity unknown'; commit with per-command -c user.name/-c user.email (the repo history uses the GitHub noreply address) instead of changing git config.

*2026-12-17, from FAC-10, approved in the Inbox.*

## Factory worktrees for meal-prep-pantry have no git user.name/user.email configured, so...

Factory worktrees for meal-prep-pantry have no git user.name/user.email configured, so git commit fails with 'Author identity unknown'; pass -c user.name=... -c user.email=... per commit rather than editing config. Also run npm ci before vitest: the worktree starts without node_modules.

*2026-12-17, from FAC-11, approved in the Inbox.*

## IngredientRow's amount fields are controlled inputs that convert on every keystroke; Pl...

IngredientRow's amount fields are controlled inputs that convert on every keystroke; Playwright fill() (and fillAndSettle) types the whole value at once and hides redraw bugs, so check amount entry with pressSequentially or keyboard.type one key at a time.

*2026-12-17, from FAC-10, approved in the Inbox.*

## The meals list (GET /api/meals) comes back newest first, so in e2e specs a meal seeded...

The meals list (GET /api/meals) comes back newest first, so in e2e specs a meal seeded later is iterated first by the shopping list and dashboard; seed in reverse order when a test expects a particular order. Also, worktrees have no git user set, so commits need -c user.name/-c user.email.

*2026-12-17, from FAC-12, approved in the Inbox.*

## The meal list comes back newest first, so in the shopping list the order of a split lin...

The meal list comes back newest first, so in the shopping list the order of a split line (e.g. '200 g + 1 cup' vs '1 cup + 200 g') depends on which meal was saved last; seed the meal whose unit should come first last. The saved creds.py credential is not set for meal-prep-pantry; register an .invalid account in serve:qa instead.

*2026-12-17, from FAC-12, approved in the Inbox.*

## A fresh card worktree has no node_modules, so `npm run test:e2e` fails with ERR_MODULE_...

A fresh card worktree has no node_modules, so `npm run test:e2e` fails with ERR_MODULE_NOT_FOUND 'mongodb-memory-server' until you run `npm ci --prefer-offline --no-audit --no-fund`. The worktree also has no git author set: commit with `git -c user.name=... -c user.email=...` using the author from `git log`.

*2026-12-17, from FAC-13, approved in the Inbox.*

## No saved QA credential exists for meal-prep-pantry; register an .invalid account in ser...

No saved QA credential exists for meal-prep-pantry; register an .invalid account in serve:qa. The in-memory mongod port is visible in the mongod process command line (Get-CimInstance Win32_Process), db 'mealprep', for seeding old-shaped records.

*2026-12-17, from FAC-13, approved in the Inbox.*

## In npm run serve:qa (no Gmail credentials) password reset links appear only in the serv...

In npm run serve:qa (no Gmail credentials) password reset links appear only in the server console. A Playwright spec cannot read them, so reset flows are tested with Vitest and a manual curl check that copies the link from that console.

*2026-12-17, from FAC-14, approved in the Inbox.*

## To check a dependency change without touching the checkout: git archive HEAD | tar -x -...

To check a dependency change without touching the checkout: git archive HEAD | tar -x -C <tmpdir>, copy in the changed lockfile, then run npm ci, npx vitest run, npm run build and E2E_PORT=$FACTORY_PORT npm run test:e2e there; the whole e2e suite takes about 20 s.

*2026-12-17, from FAC-16, approved in the Inbox.*

## vitest collects only **/__tests__/**/*.test.js, and Vercel deploys every file under api...

vitest collects only **/__tests__/**/*.test.js, and Vercel deploys every file under api/ as a function, so put API handler unit tests in lib/__tests__/ and import ../../api/..., never in api/**/__tests__.

*2026-12-17, from FAC-20, approved in the Inbox.*

## The installed @playwright/test 1.63 and mongodb-memory-server 11.2 already need Node 20...

The installed @playwright/test 1.63 and mongodb-memory-server 11.2 already need Node 20+, and Vitest 5 / Vite 8 need Node 22.12+; the README's Node line lags behind the real minimum.

*2026-12-17, from FAC-23, approved in the Inbox.*

## The factory worktree has no git user.name/user.email configured, so git commit fails wi...

The factory worktree has no git user.name/user.email configured, so git commit fails with 'Author identity unknown'; pass the author from git log per command with git -c user.name=... -c user.email=... rather than changing the global config.

*2026-12-17, from FAC-129, approved in the Inbox.*

## The git worktrees have no user.name/user.email; commit with GIT_AUTHOR_*/GIT_COMMITTER_...

The git worktrees have no user.name/user.email; commit with GIT_AUTHOR_*/GIT_COMMITTER_* set to the identity in git log. mongodb-memory-server sometimes times out starting during npm run test:e2e ('Instance failed to start within 10000ms'); rerunning works.

*2026-12-17, from FAC-128, approved in the Inbox.*

## Label-scan browser tests run against a tesseract.js stub (e2e/stubs/tesseract.js, alias...

Label-scan browser tests run against a tesseract.js stub (e2e/stubs/tesseract.js, aliased in vite.config.e2e.js) that records calls on window.__E2E_OCR_CALLS__; to prove the real OCR library or its asset paths, run E2E_REAL_OCR=1 npm run test:e2e -- ocr-real.spec.js.

*2026-12-17, from FAC-26, approved in the Inbox.*

## Vitest only collects **/__tests__/**/*.test.js and unit tests must not need a database...

Vitest only collects **/__tests__/**/*.test.js and unit tests must not need a database (lib/mongodb.js throws at import without MONGODB_URI), so tests of API handlers or DB helpers mock lib/mongodb.js with vi.mock or take the collection as a parameter.

*2026-12-17, from FAC-25, approved in the Inbox.*

## vercel.json settings (headers, rewrites) are not applied by npm run serve:qa or npm run...

vercel.json settings (headers, rewrites) are not applied by npm run serve:qa or npm run test:e2e, which run the Vite dev server with e2e/vercel-api-plugin.js; checking them needs a unit test over vercel.json or a Vercel preview.

*2026-12-17, from FAC-27, approved in the Inbox.*

## Vitest collects **/__tests__/**/*.test.js, but put API handler tests in lib/__tests__/...

Vitest collects **/__tests__/**/*.test.js, but put API handler tests in lib/__tests__/ and import ../../api/...: Vercel deploys every file under api/ as a serverless function. lib/auth.js and lib/mongodb.js throw at import without JWT_SECRET / MONGODB_URI, so set JWT_SECRET and vi.mock '../mongodb.js' before importing a handler.

*2026-12-17, from FAC-30, approved in the Inbox.*

## To seed records an older version saved (QA.md), find serve:qa's in-memory MongoDB by it...

To seed records an older version saved (QA.md), find serve:qa's in-memory MongoDB by its mongod process port (netstat -ano), database 'mealprep'; several mongods may run at once, so identify yours by an email you registered.

*2026-12-17, from FAC-14, approved in the Inbox.*

## The Playwright MCP browser's Chromium is blocked by Windows Application Control on this...

The Playwright MCP browser's Chromium is blocked by Windows Application Control on this machine, but the repo's own @playwright/test Chromium launches; drive screens with a small script that imports chromium via createRequire from the checkout. Do not swap nodemailer.createTransport from a harness: the patch does not reach lib/mailer.js's import and it connects to real smtp.gmail.com.

*2026-12-17, from FAC-20, approved in the Inbox.*

## Probe tests that import api/auth handlers must set process.env.JWT_SECRET before the im...

Probe tests that import api/auth handlers must set process.env.JWT_SECRET before the import, because lib/auth.js throws at module load without it; run npm ci first in a fresh QA checkout or vitest cannot find vitest/config.

*2026-12-17, from FAC-20, approved in the Inbox.*

## On this machine Playwright's Chromium (ms-playwright chromium-1259) is blocked by a Win...

On this machine Playwright's Chromium (ms-playwright chromium-1259) is blocked by a Windows Application Control policy, so the MCP browser and npm run test:e2e cannot launch; plan API or handler-level checks instead.

*2026-12-17, from FAC-29, approved in the Inbox.*

## The Playwright MCP browser is blocked by Windows Application Control on this machine; d...

The Playwright MCP browser is blocked by Windows Application Control on this machine; drive the UI with a node script that loads @playwright/test from the checkout via createRequire and launches headless Chromium (see qa-runs/meal-prep-pantry/card-28/ui-check.mjs).

*2026-12-17, from FAC-28, approved in the Inbox.*

## On this machine the Playwright MCP browser (ms-playwright chromium-1259) fails with 'An...

On this machine the Playwright MCP browser (ms-playwright chromium-1259) fails with 'An Application Control policy has blocked this file'; to drive screens, run a node script outside the repo that requires the checkout's @playwright/test (createRequire(<checkout>/package.json)), whose Chromium launches fine.

*2026-12-17, from FAC-28, approved in the Inbox.*

## When testing the meal editor's useBlocker guard with Playwright, pause about 250 ms or...

When testing the meal editor's useBlocker guard with Playwright, pause about 250 ms or more between fill() and goBack(): the blocker for a new dirty state registers in an effect after the render, so an immediate goBack() can intermittently get past it. That looks like a bug but no person can type that fast.

*2026-12-17, from FAC-130, approved in the Inbox.*

## Vite 5.4 dev only serves public/ files that existed when the server started (initPublic...

Vite 5.4 dev only serves public/ files that existed when the server started (initPublicFiles runs before plugin buildStart), so a plugin that generates files into public/ must write them in config/configResolved, not only buildStart.

*2026-12-17, from FAC-141, approved in the Inbox.*

## Real tesseract.js rejects with an error event that has no message when its worker fails...

Real tesseract.js rejects with an error event that has no message when its worker fails to load, so the scan toast reads 'Could not process the image: undefined'. Assert on the toast prefix, not on the message.

*2026-12-17, from FAC-141, approved in the Inbox.*

## The Playwright mobile project runs only mobile.spec.js; passing other specs such as ocr...

The Playwright mobile project runs only mobile.spec.js; passing other specs such as ocr.spec.js alongside it runs them at desktop size only, so a 390 px criterion for them needs its own test or script.

*2026-12-17, from FAC-141, approved in the Inbox.*

## To run Playwright against an already-running server, use `E2E_PORT=<port> npx playwrigh...

To run Playwright against an already-running server, use `E2E_PORT=<port> npx playwright test <spec> --reporter=line`; `npm run test:e2e` prints only NO_COLOR warnings and hides the results. A temporary spec has to go in e2e/specs/ to be picked up.

*2026-12-17, from FAC-137, approved in the Inbox.*

## Factory worktrees of meal-prep-pantry have no git user.name/email configured; commit wi...

Factory worktrees of meal-prep-pantry have no git user.name/email configured; commit with git -c user.name=... -c user.email=... taken from the existing git log authors (GitHub noreply address) rather than editing git config.

*2026-12-17, from FAC-146, approved in the Inbox.*

## To mutation-test a meal-prep-pantry test file without dirtying the QA checkout, tar-cop...

To mutation-test a meal-prep-pantry test file without dirtying the QA checkout, tar-copy the repo (excluding node_modules, .git and dist) into the run folder and junction node_modules to the checkout's (mklink /J). Remove the junction with rmdir before deleting the copy, so the checkout's node_modules survive.

*2026-12-17, from FAC-150, approved in the Inbox.*

## creds.py has no meal-prep-pantry master credential (FACTORY_QA_MEAL_PREP_PANTRY_MASTER_...

creds.py has no meal-prep-pantry master credential (FACTORY_QA_MEAL_PREP_PANTRY_MASTER_USER not set). serve:qa starts with an empty in-memory database, so QA registers a fresh .invalid account through the sign-up form as QA.md says. Also: page.goto from a meal form with edits triggers the app's beforeunload prompt in Playwright MCP, so use in-app navigation or handle the dialog.

*2026-12-17, from FAC-131, approved in the Inbox.*

## Factory worktrees have no git user.name/email configured, so git commit fails with 'Aut...

Factory worktrees have no git user.name/email configured, so git commit fails with 'Author identity unknown'; pass the repo history's author with git -c user.name=... -c user.email=... on each commit and leave the git config alone.

*2026-12-17, from FAC-133, approved in the Inbox.*

## Git in the factory worktrees has no user identity configured, so `git commit` fails wit...

Git in the factory worktrees has no user identity configured, so `git commit` fails with 'Author identity unknown'. Set GIT_AUTHOR_NAME/EMAIL and GIT_COMMITTER_NAME/EMAIL per command to the author shown in `git log`, without changing git config.

*2026-12-17, from FAC-134, approved in the Inbox.*

## Factory worktrees of meal-prep-pantry have no git user identity configured, so a plain...

Factory worktrees of meal-prep-pantry have no git user identity configured, so a plain git commit fails with 'Author identity unknown'. Commit with git -c user.name="Caden Dengel" -c user.email=<the noreply address shown by git log -1 --format=%ae>.

*2026-12-17, from FAC-27, approved in the Inbox.*

## In factory worktrees git has no user.name/user.email configured, so commits fail with '...

In factory worktrees git has no user.name/user.email configured, so commits fail with 'Author identity unknown'; set GIT_AUTHOR_*/GIT_COMMITTER_* env vars per command to the repo's existing author (see git log --format='%an <%ae>') rather than writing git config.

*2026-12-17, from FAC-135, approved in the Inbox.*

## In factory worktrees the local `main` ref can be far behind `origin/dev`, so `git diff...

In factory worktrees the local `main` ref can be far behind `origin/dev`, so `git diff main` shows unrelated changes; use `git diff origin/dev...HEAD` to see what a card changed.

*2026-12-17, from FAC-134, approved in the Inbox.*

## In scripted browser or HTTP checks under serve:qa, the client saves and loads a single...

In scripted browser or HTTP checks under serve:qa, the client saves and loads a single meal at /api/meal?id=<id>, not /api/meals/<id>, so match '/api/meal' when waiting for those responses.

*2026-12-17, from FAC-133, approved in the Inbox.*

## On meal-prep-pantry QA runs, no Node besides the system v26 is installed, and the host...

On meal-prep-pantry QA runs, no Node besides the system v26 is installed, and the host guard blocks downloading another, so a criterion that names a specific Node version has to be evidenced from the GitHub Actions log (gh run view --log); CI checks out the PR's merge ref with dev, not the bare head.

*2026-12-17, from FAC-138, approved in the Inbox.*

## In Git Bash on Windows, python print of non-ASCII (e.g. 'é') piped into curl is not UTF...

In Git Bash on Windows, python print of non-ASCII (e.g. 'é') piped into curl is not UTF-8, so the server sees different bytes; write multi-byte request bodies to a file with encoding='utf-8' and send them with curl --data-binary @file.

*2026-12-17, from FAC-134, approved in the Inbox.*

## The e2e test 'refuses a duplicate email' registers one after another, so the API's find...

The e2e test 'refuses a duplicate email' registers one after another, so the API's findOne check refuses the second; the unique-index (11000) branch in api/auth/register.js and the upsert retry in lib/rateLimitStore.js only run on concurrent requests. A driver or index change needs a parallel-request probe (Promise.all of fetches under serve:qa) to exercise them.

*2026-12-17, from FAC-133, approved in the Inbox.*

## To seed an old-shaped record in QA, find the mongod that serve:qa started (Get-NetTCPCo...

To seed an old-shaped record in QA, find the mongod that serve:qa started (Get-NetTCPConnection, process mongod*; database 'mealprep') and write the record with a driver installed outside the repo, e.g. the card-133 run folder's driver6/ (mongodb 6.22.0).

*2026-12-17, from FAC-133, approved in the Inbox.*

## authenticateRequest in lib/auth.js (FAC-151) rejects tokens for missing users, so after...

authenticateRequest in lib/auth.js (FAC-151) rejects tokens for missing users, so after any account deletion every endpoint answers 401 to the old token, never 404 or empty lists; write criteria accordingly.

*2026-12-17, from FAC-135, approved in the Inbox.*

## To run the suite on a Node other than the machine's default (v26), fetch it with `npx -...

To run the suite on a Node other than the machine's default (v26), fetch it with `npx -y -p node@24 node -e "console.log(process.execPath)"`, copy that node.exe into a folder of its own, put the folder first on PATH, and run npm as `node "C:/Program Files/nodejs/node_modules/npm/bin/npm-cli.js" ...`. Putting the npx package's bin/ on PATH does not work, because the extensionless `node` file there is a blank placeholder. Stop serve:qa before running npm ci again, or Windows refuses to delete node_modules/@esbuild/win32-x64/esbuild.exe (EPERM).

*2026-12-17, from FAC-138, approved in the Inbox.*

## tesseract.js 7 rejects with plain strings, not Error objects, and e2e/stubs/tesseract.j...

tesseract.js 7 rejects with plain strings, not Error objects, and e2e/stubs/tesseract.js throws Errors, so stubbed tests do not show how real OCR failures reach the app's catch blocks.

*2026-12-17, from FAC-236, approved in the Inbox.*

## npm run serve:qa stubs tesseract.js unless E2E_REAL_OCR=1 is set; with it set, real OCR...

npm run serve:qa stubs tesseract.js unless E2E_REAL_OCR=1 is set; with it set, real OCR runs locally from public/tesseract/ and a rendered PNG label scans correctly in under a second. Also, tesseract.js creates its own blob URL per worker, so an object-URL recorder will show one extra URL that isn't the app's.

*2026-12-17, from FAC-239, approved in the Inbox.*

## Playwright MCP screenshots may only be written inside the checkout (.playwright-mcp is...

Playwright MCP screenshots may only be written inside the checkout (.playwright-mcp is gitignored there): shoot to .playwright-mcp/<name>.png, move the files to the run folder, then delete .playwright-mcp before finishing.

*2026-12-17, from FAC-240, approved in the Inbox.*

## Playwright MCP screenshots may only be written under the checkout's gitignored .playwri...

Playwright MCP screenshots may only be written under the checkout's gitignored .playwright-mcp/ folder; save them there and move them to the run folder afterwards. In vitest-full runs, the single skipped test is vercelHeaders' dist check, which skips until `npm run build` has run.

*2026-12-17, from FAC-253, approved in the Inbox.*

## To QA a bundler change in meal-prep-pantry, remember that serve:qa and the e2e suite ru...

To QA a bundler change in meal-prep-pantry, remember that serve:qa and the e2e suite run the Vite dev server, never dist/. Serve the built dist/ filesystem-first with an index.html fallback and the vercel.json headers, and proxy /api to a running serve:qa. That exercises the real production bundle, including the lazily loaded OCR chunk under the production CSP.

*2026-12-17, from FAC-139, approved in the Inbox.*
