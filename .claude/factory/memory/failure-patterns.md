# Failure patterns

Failures seen here before: the symptom, the cause, and the fix that worked. Kept by the factory: entries are approved by a person in the Inbox.

## Symptom: a controlled number input in IngredientRow rewrites what the user is typing (e...

Symptom: a controlled number input in IngredientRow rewrites what the user is typing (e.g. 150 becomes 1.01). Cause: onChange stores a rounded derived value (servings to 4 decimals) and the input's value is recomputed from it at different precision. Fix: show the typed text while the stored value still equals what that text produced, and test by typing each key with pressSequentially, since fill() hides it.

*2026-12-17, from FAC-10, approved in the Inbox.*

## Symptom: CI fails on a spec this branch never touched (for example pantry.spec.js waiti...

Symptom: CI fails on a spec this branch never touched (for example pantry.spec.js waiting for getByLabel('Amount used (g)')). Cause: CI runs the PR merged with main, and a card merged after the branch was cut added a spec using the label from before this card's change. Fix: merge origin/main into the card branch, rerun the full e2e suite, and update the newer spec to match this card's labels.

*2026-12-17, from FAC-10, approved in the Inbox.*

## Scripted edits that silently do nothing on Windows: the worktree checks files out with...

Scripted edits that silently do nothing on Windows: the worktree checks files out with CRLF (core.autocrlf true), so a Python or sed replace written with \n line endings finds no match and changes nothing. Read and write with newline='' and match \r\n, or assert the match count before replacing.

*2026-12-17, from FAC-14, approved in the Inbox.*

## A blank-input check written as !value.trim() lets in values made only of Unicode whites...

A blank-input check written as !value.trim() lets in values made only of Unicode whitespace that trim() keeps (U+0085 NEXT LINE), and the adversary tests for this. Check for blank with /^[\s\p{White_Space}]*$/u instead.

*2026-12-17, from FAC-28, approved in the Inbox.*

## When a validation fix widens what counts as whitespace (or any normalization), every pl...

When a validation fix widens what counts as whitespace (or any normalization), every place that uses the value must go through the same helper: FAC-28 round 2 failed because the blank check used \p{White_Space} while the length limit and stored value still used trim(). Put the normalization in one exported function and use it for the check, the limit and the write.

*2026-12-17, from FAC-28, approved in the Inbox.*

## A character limit written as str.length counts UTF-16 units, so emoji and CJK Extension...

A character limit written as str.length counts UTF-16 units, so emoji and CJK Extension B characters count twice and adversary QA rejects valid names at the limit; count code points (for...of, or [...str].length) for any user-facing character limit and test it with an astral character such as U+20BB7.

*2026-12-17, from FAC-28, approved in the Inbox.*

## On this Windows box, a curl --data-binary body sent from Git Bash with \uXXXX JSON esca...

On this Windows box, a curl --data-binary body sent from Git Bash with \uXXXX JSON escapes reaches the server as raw characters that the ANSI codepage turns into '?', so a name can look accepted when it is not; send Unicode request bodies with a node fetch script using JSON.stringify instead.

*2026-12-17, from FAC-28, approved in the Inbox.*

## Starting `npm run serve:qa` in the background with the default 10-minute limit: when th...

Starting `npm run serve:qa` in the background with the default 10-minute limit: when the limit stops the node parent, its Vite child keeps holding E2E_PORT and the in-memory mongod is orphaned, so a restart fails with 'Port is already in use'. Start it with a long timeout (for example 7200000 ms), and at the end stop the process listening on the port with taskkill /T.

*2026-12-17, from FAC-142, approved in the Inbox.*

## Symptom: Playwright strict mode violation on getByLabel('Password') on /settings after...

Symptom: Playwright strict mode violation on getByLabel('Password') on /settings after merging branches. Cause: label matching is by substring, so it also matches 'Current password', 'New password' and 'Confirm new password'. Fix: pass { exact: true }. A text-clean merge can still break specs, so run npm run test:e2e after resolving UI conflicts, not only vitest and build.

*2026-12-17, from FAC-135, approved in the Inbox.*

## The Playwright MCP writes snapshots and screenshots relative to the QA checkout and ref...

The Playwright MCP writes snapshots and screenshots relative to the QA checkout and refuses paths outside it. A bare screenshot filename lands in the repo root and dirties the checkout. Save to .playwright-mcp/<name>.png (gitignored), then move the files to the run folder and delete .playwright-mcp at the end. Also, serve:qa does not print its MongoDB URI: find the port from the mongod process command line (Win32_Process) to plant old-shaped records.

*2026-12-17, from FAC-140, approved in the Inbox.*

## Symptom: the factory's plan check rejects a PM plan with 'placeholder text' for a key p...

Symptom: the factory's plan check rejects a PM plan with 'placeholder text' for a key pattern such as login:<ip>. Cause: any angle-bracketed word is read as an unfilled placeholder. Fix: write variable parts in plan files with braces, such as login:{ip}.

*2026-12-18, from FAC-280, approved in the Inbox.*

## Symptom: `npm run test:e2e` or serve:qa times out with 'Server did not respond ... (las...

Symptom: `npm run test:e2e` or serve:qa times out with 'Server did not respond ... (last: fetch failed)' although Vite says it is ready. Cause: the run's FACTORY_PORT is on fetch's blocked-port list (seen with 4190), so Node's fetch refuses it. Fix: set E2E_PORT to another free port from FACTORY_PORT+1 to +9.

*2026-12-18, from FAC-262, approved in the Inbox.*

## Symptom: an overflow check in e2e/specs/mobile.spec.js passes although the page is too...

Symptom: an overflow check in e2e/specs/mobile.spec.js passes although the page is too wide. Cause: the mobile Playwright project emulates a phone, where window.innerWidth grows with overflowing content (scrollWidth 666, innerWidth 666, clientWidth 390). Fix: compare scrollWidth with document.documentElement.clientWidth, and prove the check fails by temporarily adding a min-width: 600px rule.

*2026-12-18, from FAC-311, approved in the Inbox.*

## Symptom: an e2e test asserting a toast is absent with expect(locator).toHaveCount(0) pa...

Symptom: an e2e test asserting a toast is absent with expect(locator).toHaveCount(0) passes even on the unfixed code. Cause: the assertion retries up to 5 s and the success toast closes after 5 s, and a slow poll for the result can use up that time first. Fix: poll for the result with intervals [50], wait about 1 s, then assert expect(await locator.count()).toBe(0) once; confirm the test fails with the src change reverted.

*2026-12-18, from FAC-310, approved in the Inbox.*

## Symptom: e2e/specs/error-boundary.spec.js fails now and then with 'apiResponse.json: Re...

Symptom: e2e/specs/error-boundary.spec.js fails now and then with 'apiResponse.json: Response has been disposed', raised in its rewriteMeals route handler. It also happens on react-router 6.30.6 under load, so compare with the parent commit using --repeat-each before blaming a change.

*2026-12-18, from FAC-300, approved in the Inbox.*

## To send a real Ctrl+C to serve:qa on this Windows host from the agent shell, the sender...

To send a real Ctrl+C to serve:qa on this Windows host from the agent shell, the sender must first call SetConsoleCtrlHandler(None, False) to clear the inherited ignore-Ctrl+C flag. Then spawn it with CREATE_NEW_CONSOLE, AttachConsole and GenerateConsoleCtrlEvent(0, 0). Without that, node ignores the event and the run looks hung on every commit.

*2026-12-18, from FAC-317, approved in the Inbox.*

## After 'git merge' in a factory worktree, read the whole output or run 'git diff --name-...

After 'git merge' in a factory worktree, read the whole output or run 'git diff --name-only --diff-filter=U' before 'git add -A': piping the merge output through tail hid a second conflicted file, and its conflict markers were committed and only surfaced when the full e2e suite failed to parse csp.spec.js.

*2026-12-21, from FAC-508, approved in the Inbox.*

## A phone-overflow e2e check can pass even with the wrapping CSS removed if the long test...

A phone-overflow e2e check can pass even with the wrapping CSS removed if the long test string has hyphens or spaces, because browsers break lines there anyway. Use an unbroken string (e.g. 'Supercalifragilisticexpialidocious'.repeat(2)) and confirm that the check fails with the CSS removed.

*2026-12-21, from FAC-509, approved in the Inbox.*

## After merging dev into a card branch that renames a page, specs added on dev still use...

After merging dev into a card branch that renames a page, specs added on dev still use the old URL, button text and heading, and may use barcodes with invalid check digits (9999999999999, 7777777777777) that lookups now reject. Grep the newly merged specs for the old names and rerun them with `npm run test:e2e -- <spec>` before pushing.

*2026-12-21, from FAC-507, approved in the Inbox.*

## A phone-width test (AC-9 style) that only makes the page's main record long misses over...

A phone-width test (AC-9 style) that only makes the page's main record long misses overflow from related records it lists (meal names in the item view's used-in list, also shown in the delete dialog). Seed every user-entered string the screen renders at its API maximum with no spaces (e.g. 'M'.repeat(200) for meal names) and give each container that shows one overflow-wrap: anywhere and min-width: 0.

*2026-12-21, from FAC-508, approved in the Inbox.*

## Symptom: a meal row linked to an item (itemId) shows different totals once the item is...

Symptom: a meal row linked to an item (itemId) shows different totals once the item is deleted. Cause: the stored row is only the copy from the meal's last save, while reads show the item's current values. Fix: before deleting the item, write its current values into every linked row (api/ingredient.js DELETE, snapshotItemInRows). Any value derived from a linked record must be snapshotted when the link breaks.

*2026-12-21, from FAC-509, approved in the Inbox.*

## Python edits of README.md on this Windows machine fail to match text with em-dashes unl...

Python edits of README.md on this Windows machine fail to match text with em-dashes unless the file is opened with encoding='utf-8' (the default codepage is cp1252); a multi-file edit script that asserts mid-way can leave earlier files written and later ones not, so check git diff --stat before committing.

*2026-12-21, from FAC-517, approved in the Inbox.*

## Symptom: a decoder wrapper's unit tests pass but real photos are dropped (FAC-520: UPC-...

Symptom: a decoder wrapper's unit tests pass but real photos are dropped (FAC-520: UPC-E). Cause: the test mocked the library's output in an assumed shape (8-digit UPC-E) while zxing-wasm 3.1.9 returns it pre-expanded as 13 digits. Fix: capture real output by running the real reader in node (vi.importActual plus wasmBinary from node_modules) on a fixture the library's writer generated, and assert on that, not on a hand-written mock.

*2026-12-21, from FAC-520, approved in the Inbox.*

## A Python script that edits docs/STORES.md fails with UnicodeDecodeError ('charmap' code...

A Python script that edits docs/STORES.md fails with UnicodeDecodeError ('charmap' codec) on this Windows machine, because the file has emoji and Python's default encoding is cp1252. Open the file with encoding='utf-8' (and newline='' for CRLF), or set PYTHONUTF8=1.

*2026-12-21, from FAC-521, approved in the Inbox.*

## Symptom: a full npm run test:e2e fails scan-groceries.spec.js 'offers Add by hand for a...

Symptom: a full npm run test:e2e fails scan-groceries.spec.js 'offers Add by hand for an unknown code' with 'The product databases could not be reached', while the spec passes alone. Cause: since FAC-517, unknown barcodes count against UPCitemdb's 6-per-minute limit, which all specs share through one database. It also fails on unchanged origin/dev (869be02), so it is not the card's regression; rerun the spec alone to confirm.

*2026-12-22, from FAC-532, approved in the Inbox.*

## Symptom: on a phone, a button at the bottom of a page cannot be tapped after an error....

Symptom: on a phone, a button at the bottom of a page cannot be tapped after an error. Cause: error toasts never time out, and at widths up to 768px .toast-stack spans the full width over the bottom of the page, so even one toast can cover the last control. Fix: keep one toast per repeatable failure (dismiss the previous id from toast.error before showing the next), leave bottom space under the control, and test in mobile.spec.js with document.elementFromPoint and a message long enough to wrap.

*2026-12-23, from FAC-736, approved in the Inbox.*

## In meal-prep-pantry, the 'pantry export' tests in settings.spec.js can fail with '.toas...

In meal-prep-pantry, the 'pantry export' tests in settings.spec.js can fail with '.toast-success not found' on an overloaded machine: success toasts disappear after 5 seconds, and the tests read the whole download before checking the toast. Check CPU load and repeat them alone (--grep "pantry export" --repeat-each=5) before calling it a regression; checking the toast before reading the file would remove the race.

*2026-12-23, from FAC-860, approved in the Inbox.*

## Symptom: git commit in a factory worktree fails with 'Author identity unknown'. Cause:...

Symptom: git commit in a factory worktree fails with 'Author identity unknown'. Cause: no git user.name or user.email is configured and no GIT_AUTHOR_* variables are set. Fix: use the owner's noreply identity from the repo's existing commits (git log -1 --format='%an <%ae>', on the branch, origin/dev or origin/main) for that one command only: either `git -c user.name="$(git log -1 --format=%an)" -c user.email="$(git log -1 --format=%ae)" commit`, or set GIT_AUTHOR_NAME, GIT_AUTHOR_EMAIL, GIT_COMMITTER_NAME and GIT_COMMITTER_EMAIL. Do not change git config or add co-author trailers. Do not chain file restores after a commit with `;`, and confirm the commit exists before any step that relies on HEAD, such as checking out old source to prove tests fail.

*2026-12-17, from FAC-9, FAC-19, FAC-18, FAC-24, FAC-28, FAC-137, FAC-144, FAC-145, FAC-149, FAC-150, FAC-151, FAC-136, FAC-131, FAC-132, FAC-138, FAC-140, FAC-239, FAC-240, FAC-253, added to on 2026-12-27.*


## Symptom: `npm run test:e2e` exits 1 at setup, before any test, with 'GenericMMSError: I...

Symptom: `npm run test:e2e` exits 1 at setup, before any test, with 'GenericMMSError: Instance failed to start within 10000ms' from mongodb-memory-server (MongoMemoryServer). Cause: the in-memory MongoDB exceeded the library's default launch timeout; why is not confirmed. It was seen when other factory runs' mongod processes load the machine, and on a cold start or the first e2e run after a fresh `npm ci` on Windows (once twice in a row). It is not a code failure. Fix: wait about 20 s and rerun the same command with no change. Another fix that worked: preload a script outside the repo (node --import) that passes instance.launchTimeout=120000 to MongoMemoryServer.create, then run e2e/run.js. Also, the run's FACTORY_PORT can already be held by another project's QA vite (--strictPort); check netstat and use the next free port in the range rather than stopping it.

*2026-12-17, from FAC-130, FAC-129, FAC-20, FAC-137, FAC-132, added to on 2026-12-27.*


## Symptom: the Playwright MCP browser tools (mcp__playwright) fail at launch with 'Failed...

Symptom: the Playwright MCP browser tools (mcp__playwright) fail at launch with 'Failed to load Chrome DLL ... An Application Control policy has blocked this file (0x11C7)'. Cause: Windows Application Control on this machine blocks chrome.dll of ms-playwright chromium-1259. Fix: drive the app with a Node script, kept in the run folder outside the checkout, that loads the checkout's own Playwright, whose headless Chromium launches (npm run test:e2e uses it): createRequire(<checkout>/package.json), require.resolve('@playwright/test', {paths: [checkout]}), or import file:///<checkout>/node_modules/playwright/index.mjs. Two runs instead took browser checks as impossible (one of them npm run test:e2e too), planned API-level checks (curl) through npm run serve:qa and recorded screen checks as BLOCKED until the policy is changed. Also: the first serve:qa or test:e2e start can fail with 'Instance failed to start within 10000ms' (MongoMemoryServer) under parallel runs; retry once before treating it as a failure. And check with netstat that each E2E_PORT in the run's range is free: another run's serve:qa may already hold FACTORY_PORT+1, and the e2e runner will silently test against that server.

*2026-12-17, from FAC-129, FAC-19, FAC-24, FAC-28, FAC-143, FAC-144, FAC-145, FAC-146, FAC-151, added to on 2026-12-27.*


## Symptom: npm run test:e2e logs 'server is up', or npm run serve:qa prints '[serve] the...

Symptom: npm run test:e2e logs 'server is up', or npm run serve:qa prints '[serve] the app is up', although Vite fails with 'Port N is already in use', and requests reach another run's server. Cause: another factory run or worktree's Vite server is still listening on this run's FACTORY_PORT, and the readiness probe accepts any answer below 500 (such as a 404) from whatever holds the port. Fix: check for a listener with netstat before running; if the port is taken, set E2E_PORT to a free port from FACTORY_PORT+1 to +9 and leave the other process alone. Before testing, check serve.log for 'already in use' and that GET / returns 200.

*2026-12-17, from FAC-11, FAC-143, added to on 2026-12-27.*


## Symptom: with two `npm run serve:qa` servers running from the same checkout (one with E...

Symptom: with two `npm run serve:qa` servers running from the same checkout (one with E2E_REAL_OCR=1, one without), pages break with 'Invalid hook call' / 'Cannot read properties of null (reading useState)', or '504 (Outdated Optimize Dep)' / 'Failed to fetch dynamically imported module'. Cause: they share node_modules/.vite, but their configs differ (the tesseract.js alias), so each re-optimizes and overwrites the other's pre-bundled files. Fix: run one serve:qa at a time, or stop one and restart the other, and `rm -rf node_modules/.vite` when switching modes.

*2026-12-17, from FAC-141, FAC-236, added to on 2026-12-27.*


## Symptom: a card is sent to CI repair but the log says 'No failed workflow run found', w...

Symptom: a card is sent to CI repair but the log says 'No failed workflow run found', while the PR shows a red Vercel status ('Deployment rate limited — retry in 24 hours', build-rate-limit). Cause: Vercel's build rate limit, not the code; the GitHub Actions 'Tests' run is green or still queued. Fix: confirm with `gh pr checks <pr>` or `gh pr view <branch> --json statusCheckRollup`, and wait for the Tests run if it is queued. Change no code and do not treat that status as a CI failure or send the card to CI-fix; a person redeploys after the limit clears.

*2026-12-17, from FAC-135, FAC-27, added to on 2026-12-27.*


## On Vite 6+/8 the dev server's CORS middleware runs before plugin configureServer middle...

On Vite 6+/8 the dev server's CORS middleware runs before plugin configureServer middlewares and answers every OPTIONS request with an empty 204, so the e2e API emulator (e2e/vercel-api-plugin.js) never sees OPTIONS and the account-delete.spec.js Allow-header test fails. vite.config.e2e.js needs, and sets, server.cors:false for this.

*2026-12-17, from FAC-139, added to on 2026-12-27.*


## Symptom: npm run test:e2e or npm run serve:qa fails at once with 'vite:command-lock: Fo...

Symptom: npm run test:e2e or npm run serve:qa fails at once with 'vite:command-lock: Found another Vite dev process for this project', even on another E2E_PORT; or every test fails with ECONNREFUSED. The npm wrapper may still exit 0 with no tests run, so check the log for 'N passed'. Cause: Vite 8 allows one dev server per checkout, so serve:qa and test:e2e, two serve:qa or two test:e2e runs clash. Fix: run them one after the other: stop serve:qa first, or run the suite first, or use a separate worktree. Run shards one by one or raise --workers in one run; give each run its own --output folder. Do not run npx playwright test directly: it skips the server e2e/run.js starts (ECONNREFUSED). If the other server is not yours, another session is using the checkout.
Stopping serve:qa: on Windows, stopping the background task leaves node e2e/serve.js, vite and mongod running; find them by command line and parent PID, confirm they belong to this checkout, then stop them. Killing vite also stops the in-memory MongoDB, so seeded data is lost. Never stop a mongod by port guesswork; find your own DB by a record only you wrote.
Another cause of test:e2e failing before any test: 'GenericMMSError: Instance failed to start within 10000ms' when other runs saturate the CPU; wait for the load to drop and rerun.

*2026-12-18, from FAC-258, FAC-257, FAC-259, FAC-256, FAC-308, FAC-312, FAC-309, FAC-310, FAC-311, FAC-381, FAC-384, FAC-386, FAC-507, FAC-550, FAC-509, FAC-508, FAC-517, FAC-524, FAC-554, FAC-530, FAC-700, added to on 2026-12-27.*


## Symptom: a scripted Python edit (seen with README.md and e2e/specs/pantry.spec.js) leav...

Symptom: a scripted Python edit (seen with README.md and e2e/specs/pantry.spec.js) leaves the file empty (0 bytes), and it can end up staged. Cause: open(p,'w') truncates the file before encoding, then fails with UnicodeEncodeError on a non-ASCII character (such as U+2502 or '≈') under the Windows cp1252 default. Fix: pass encoding='utf-8' and newline='' to both the read and the write open() calls. Restore a damaged file with git checkout, or a damaged conflicted file with git checkout --merge -- <file>.

*2026-12-18, from FAC-313, FAC-385, added to on 2026-12-27.*


## Symptom: npm run build (vite build) fails with '[UNLOADABLE_DEPENDENCY] Could not load...

Symptom: npm run build (vite build) fails with '[UNLOADABLE_DEPENDENCY] Could not load X.jsx ... stream did not contain valid UTF-8' after a scripted edit. Cause: Python's open() / io.open on this Windows machine defaults to cp1252, so inserted non-ASCII text (such as the middle dot '·') is written as a single cp1252 byte. Fix: always open source files with encoding='utf-8', newline=''; do not repair with a bare byte regex, because emoji such as U+1F4F7 end in the same byte.

*2026-12-21, from FAC-511, FAC-510, added to on 2026-12-27.*


## In autoqa runs the host_guard.py Bash hook denies any command whose text contains a URL...

In autoqa runs the host_guard.py Bash hook denies any command whose text contains a URL-like string or third-party hostname, even inside test data, JSON criteria or a grep pattern (such as '=HYPERLINK("http://x")', world.openfoodfacts.org or a literal 'https://'). Write probe scripts and matrix.py JSON payloads (init, set-many, note) to files with the Write tool and pass them by path or with '< file' on stdin.

*2026-12-18, from FAC-383, FAC-387, added to on 2026-12-27.*


## Symptom: an e2e barcode test never sees the 'Check the product' dialog or the 'Found E2...

Symptom: an e2e barcode test never sees the 'Check the product' dialog or the 'Found E2E Stub ...' toast after Look up. Cause: the stub barcode has a wrong GTIN check digit (9999999999999, 7777777777777), which /api/product rejects before calling Open Food Facts. Fix: use valid codes (9999999999994, 7777777777772, 8888888888888), and call confirmProduct(page) after clicking Look up, because of the confirm dialog. Also, specs from cards cut before the Pantry-to-Items rename keep the old labels ('Add to pantry', 'Saved ingredients') and need updating after a merge.

*2026-12-21, from FAC-508, FAC-515, added to on 2026-12-27.*


## Symptom: e2e lookup tests, often in a spec merged from another card, show 'No product f...

Symptom: e2e lookup tests, often in a spec merged from another card, show 'No product found for <code>' or time out waiting for the 'Check the product' dialog. Cause: since FAC-516 product lookups run on the server (/api/product), so page.route stubs of world.openfoodfacts.org do nothing. Fix: program the server stub with stubProduct(api, 'off', code, {body}) from e2e/fixtures.js, in beforeEach, using the 13-digit EAN (UPC-E photos arrive as 13 digits such as 0042100005264). Check specs from other cards merged into dev for old page.route product stubs.

*2026-12-21, from FAC-552, FAC-520, added to on 2026-12-27.*


## Symptom: e2e tests on /items (varying 'Already in your pantry' tests in pantry.spec.js,...

Symptom: e2e tests on /items (varying 'Already in your pantry' tests in pantry.spec.js, such as pantry.spec.js:295 'asks with same name when oats is added') fail now and then, more under the full `npm run test:e2e` load: the dialog never appears and both 'oats' and 'Oats' are saved, or a saved item disappears from the list. It also failed on origin/dev (6 of 60 with --repeat-each=60). Cause: src/pages/Items.jsx matches duplicates only against the items loaded in state, so clicking Add before the list has loaded skips the prompt; and React.StrictMode sends GET /api/ingredients twice in development, so a late second answer overwrites the list after a save. Fix: in the app, wait for the list before allowing Add, rather than only making the spec wait; in specs, before typing, wait until every GET /api/ingredients request has been answered (a visible card or the 'Your items (n)' heading only proves the first answer arrived). To check, rerun pantry.spec.js on its own.

*2026-12-22, from FAC-532, FAC-611, FAC-695, added to on 2026-12-27.*
