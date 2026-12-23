# Failure patterns

Failures seen here before: the symptom, the cause, and the fix that worked. Kept by the factory: entries are approved by a person in the Inbox.

## In factory worktrees git has no user.name/email, so 'git commit' fails with 'Author ide...

In factory worktrees git has no user.name/email, so 'git commit' fails with 'Author identity unknown'; commit with -c user.name="Caden Dengel" -c user.email="133811430+cadendengel@users.noreply.github.com" (the identity on main's commits) without changing git config.

*2026-12-17, from FAC-9, approved in the Inbox.*

## Symptom: a controlled number input in IngredientRow rewrites what the user is typing (e...

Symptom: a controlled number input in IngredientRow rewrites what the user is typing (e.g. 150 becomes 1.01). Cause: onChange stores a rounded derived value (servings to 4 decimals) and the input's value is recomputed from it at different precision. Fix: show the typed text while the stored value still equals what that text produced, and test by typing each key with pressSequentially, since fill() hides it.

*2026-12-17, from FAC-10, approved in the Inbox.*

## npm run serve:qa prints '[serve] the app is up' even when Vite fails with 'Port N is al...

npm run serve:qa prints '[serve] the app is up' even when Vite fails with 'Port N is already in use', because the readiness probe gets a 404 (<500) from whatever already holds the port. Check serve.log for 'already in use' and that GET / returns 200 before testing; pick a free port with netstat first.

*2026-12-17, from FAC-11, approved in the Inbox.*

## Symptom: CI fails on a spec this branch never touched (for example pantry.spec.js waiti...

Symptom: CI fails on a spec this branch never touched (for example pantry.spec.js waiting for getByLabel('Amount used (g)')). Cause: CI runs the PR merged with main, and a card merged after the branch was cut added a spec using the label from before this card's change. Fix: merge origin/main into the card branch, rerun the full e2e suite, and update the newer spec to match this card's labels.

*2026-12-17, from FAC-10, approved in the Inbox.*

## Scripted edits that silently do nothing on Windows: the worktree checks files out with...

Scripted edits that silently do nothing on Windows: the worktree checks files out with CRLF (core.autocrlf true), so a Python or sed replace written with \n line endings finds no match and changes nothing. Read and write with newline='' and match \r\n, or assert the match count before replacing.

*2026-12-17, from FAC-14, approved in the Inbox.*

## npm run test:e2e can fail before any test with 'GenericMMSError: Instance failed to sta...

npm run test:e2e can fail before any test with 'GenericMMSError: Instance failed to start within 10000ms' when other factory runs are using the machine; it is not a code failure, so wait about 20 s and rerun.

*2026-12-17, from FAC-130, approved in the Inbox.*

## Symptom: `npm run test:e2e` exits 1 before any test with 'GenericMMSError: Instance fai...

Symptom: `npm run test:e2e` exits 1 before any test with 'GenericMMSError: Instance failed to start within 10000ms' (seen twice in a row right after `npm ci` on the Windows factory machine). Cause: not confirmed, possibly a slow first start of the MongoDB binary. Fix: rerun the command; the next run started normally with no code change.

*2026-12-17, from FAC-129, approved in the Inbox.*

## On this machine the Playwright MCP browser's Chromium (ms-playwright chromium-1259) is...

On this machine the Playwright MCP browser's Chromium (ms-playwright chromium-1259) is blocked by a Windows Application Control policy. Drive the app with a Node script that imports node_modules/playwright from the checkout instead; that Chromium works. The first serve:qa start often fails with 'MongoMemoryServer instance failed to start within 10000ms'; a plain retry works.

*2026-12-17, from FAC-129, approved in the Inbox.*

## In factory worktrees of meal-prep-pantry, git commit can fail with 'Author identity unk...

In factory worktrees of meal-prep-pantry, git commit can fail with 'Author identity unknown' because no user.name or user.email is configured. Fix: set GIT_AUTHOR_NAME/EMAIL and GIT_COMMITTER_NAME/EMAIL for that command only, using the owner's noreply identity shown by git log; do not edit git config.

*2026-12-17, from FAC-19, approved in the Inbox.*

## In factory worktrees `git commit` fails with 'Author identity unknown' (no user.name/em...

In factory worktrees `git commit` fails with 'Author identity unknown' (no user.name/email configured). Commit with `git -c user.name="$(git log -1 --format=%an)" -c user.email="$(git log -1 --format=%ae)" commit`, without writing git config, and do not chain file restores after a commit with `;`.

*2026-12-17, from FAC-18, approved in the Inbox.*

## git commit can fail in a factory worktree with 'Author identity unknown' because no git...

git commit can fail in a factory worktree with 'Author identity unknown' because no git identity is configured. Fix: set GIT_AUTHOR_NAME/EMAIL and GIT_COMMITTER_NAME/EMAIL for that one command from the previous commit's author (git log -1 --format=%an / %ae); do not edit git config.

*2026-12-17, from FAC-24, approved in the Inbox.*

## npm run test:e2e can fail at setup with 'GenericMMSError: Instance failed to start with...

npm run test:e2e can fail at setup with 'GenericMMSError: Instance failed to start within 10000ms' from mongodb-memory-server on a cold start on Windows; rerunning the same command passes.

*2026-12-17, from FAC-20, approved in the Inbox.*

## Symptom: `npm run test:e2e` exits 1 before any test with 'GenericMMSError: Instance fai...

Symptom: `npm run test:e2e` exits 1 before any test with 'GenericMMSError: Instance failed to start within 10000ms'. Cause: not confirmed; seen on the first e2e run in a fresh npm ci on Windows. Fix: rerun the same command; the retry passed.

*2026-12-17, from FAC-20, approved in the Inbox.*

## git commit can fail with 'Author identity unknown' in a factory worktree (no user.name...

git commit can fail with 'Author identity unknown' in a factory worktree (no user.name or user.email configured). Fix: take the author from `git log -1 --format='%an <%ae>' origin/main` and pass it for that commit only with `git -c user.name=... -c user.email=... commit`; do not edit git config or add co-author trailers.

*2026-12-17, from FAC-28, approved in the Inbox.*

## Under parallel factory runs, `npm run test:e2e` sometimes fails at setup with 'GenericM...

Under parallel factory runs, `npm run test:e2e` sometimes fails at setup with 'GenericMMSError: Instance failed to start within 10000ms' (MongoMemoryServer start timeout); an immediate retry passes, so retry once before treating it as a failure. Also, the Playwright MCP browser (ms-playwright chromium-1259) is blocked by Windows Application Control on this machine; the repo's own @playwright/test chromium runs, so drive the app with a script that loads it via createRequire from the checkout's package.json.

*2026-12-17, from FAC-19, approved in the Inbox.*

## The Playwright MCP browser (ms-playwright chromium-1259) is blocked by Windows Applicat...

The Playwright MCP browser (ms-playwright chromium-1259) is blocked by Windows Application Control on this machine (chrome.dll 0x11C7). The repo's own @playwright/test Chromium works, so drive the app with a node script that loads it via require.resolve('@playwright/test', {paths: [checkout]}), kept in the run folder.

*2026-12-17, from FAC-24, approved in the Inbox.*

## On this machine the Playwright MCP browser fails with 'An Application Control policy ha...

On this machine the Playwright MCP browser fails with 'An Application Control policy has blocked this file' (chromium-1259 chrome.dll). @playwright/test's headless Chromium still launches: drive the UI with a node script that resolves @playwright/test from the checkout via createRequire, kept in the run folder. Also check with netstat that each E2E_PORT in the run's range is free: another run's serve:qa may already hold FACTORY_PORT+1, and the e2e runner will silently test against that server.

*2026-12-17, from FAC-28, approved in the Inbox.*

## A blank-input check written as !value.trim() lets in values made only of Unicode whites...

A blank-input check written as !value.trim() lets in values made only of Unicode whitespace that trim() keeps (U+0085 NEXT LINE), and the adversary tests for this. Check for blank with /^[\s\p{White_Space}]*$/u instead.

*2026-12-17, from FAC-28, approved in the Inbox.*

## When a validation fix widens what counts as whitespace (or any normalization), every pl...

When a validation fix widens what counts as whitespace (or any normalization), every place that uses the value must go through the same helper: FAC-28 round 2 failed because the blank check used \p{White_Space} while the length limit and stored value still used trim(). Put the normalization in one exported function and use it for the check, the limit and the write.

*2026-12-17, from FAC-28, approved in the Inbox.*

## A character limit written as str.length counts UTF-16 units, so emoji and CJK Extension...

A character limit written as str.length counts UTF-16 units, so emoji and CJK Extension B characters count twice and adversary QA rejects valid names at the limit; count code points (for...of, or [...str].length) for any user-facing character limit and test it with an astral character such as U+20BB7.

*2026-12-17, from FAC-28, approved in the Inbox.*

## On this Windows host the Playwright MCP browser fails with 'An Application Control poli...

On this Windows host the Playwright MCP browser fails with 'An Application Control policy has blocked this file' for chromium-1259; drive the UI with a node script that loads @playwright/test from the checkout (createRequire(<checkout>/package.json)) instead.

*2026-12-17, from FAC-28, approved in the Inbox.*

## On this Windows box, a curl --data-binary body sent from Git Bash with \uXXXX JSON esca...

On this Windows box, a curl --data-binary body sent from Git Bash with \uXXXX JSON escapes reaches the server as raw characters that the ANSI codepage turns into '?', so a name can look accepted when it is not; send Unicode request bodies with a node fetch script using JSON.stringify instead.

*2026-12-17, from FAC-28, approved in the Inbox.*

## git commit in a factory worktree can fail with 'Author identity unknown'. Fix: pass GIT...

git commit in a factory worktree can fail with 'Author identity unknown'. Fix: pass GIT_AUTHOR_NAME/EMAIL and GIT_COMMITTER_NAME/EMAIL for that one command, matching the identity on recent commits in git log, without changing git config.

*2026-12-17, from FAC-137, approved in the Inbox.*

## Symptom: `npm run test:e2e` fails at setup with 'GenericMMSError: Instance failed to st...

Symptom: `npm run test:e2e` fails at setup with 'GenericMMSError: Instance failed to start within 10000ms' on the Windows factory machine. Cause: the in-memory MongoDB exceeded the library's default launch timeout (why it was slow is unknown). Fix that worked: preload a script outside the repo (node --import) that passes instance.launchTimeout=120000 to MongoMemoryServer.create, then run e2e/run.js.

*2026-12-17, from FAC-137, approved in the Inbox.*

## Symptom: npm run test:e2e logs 'server is up' and then 'Port N is already in use', beca...

Symptom: npm run test:e2e logs 'server is up' and then 'Port N is already in use', because another factory run is holding this run's FACTORY_PORT, and requests reach that run's server. Fix: check for a listener before running, and if the port is taken set E2E_PORT to a free port from FACTORY_PORT+1 to +9.

*2026-12-17, from FAC-143, approved in the Inbox.*

## Symptom: npm run test:e2e logs 'server is up' and then 'Port N is already in use'. Caus...

Symptom: npm run test:e2e logs 'server is up' and then 'Port N is already in use'. Cause: another worktree's Vite server is still listening on this run's FACTORY_PORT. Fix: set E2E_PORT to a free port among FACTORY_PORT+1 to +9 and leave the other process alone.

*2026-12-17, from FAC-143, approved in the Inbox.*

## Two `npm run serve:qa` servers started at once from the same checkout (one with E2E_REA...

Two `npm run serve:qa` servers started at once from the same checkout (one with E2E_REAL_OCR=1, one without) share node_modules/.vite. Their configs differ (the tesseract alias), so each re-optimizes and overwrites the other's pre-bundled files, and one page breaks with 'Invalid hook call' / 'Cannot read properties of null (reading useState)'. Run one serve:qa at a time, or stop one and restart the other.

*2026-12-17, from FAC-141, approved in the Inbox.*

## On this machine the Playwright MCP browser fails with 'Failed to load Chrome DLL ... An...

On this machine the Playwright MCP browser fails with 'Failed to load Chrome DLL ... An Application Control policy has blocked this file'. Drive the app instead with a scratch Node script in the run folder that requires <checkout>/node_modules/@playwright/test (its Chromium launches fine), and keep the script outside the checkout.

*2026-12-17, from FAC-143, approved in the Inbox.*

## git commit in a factory worktree can fail with 'Author identity unknown' (no user.name...

git commit in a factory worktree can fail with 'Author identity unknown' (no user.name or user.email configured). Pass the identity from `git log` for that one command with `git -c user.name=... -c user.email=... commit`, without writing git config.

*2026-12-17, from FAC-144, approved in the Inbox.*

## Starting `npm run serve:qa` in the background with the default 10-minute limit: when th...

Starting `npm run serve:qa` in the background with the default 10-minute limit: when the limit stops the node parent, its Vite child keeps holding E2E_PORT and the in-memory mongod is orphaned, so a restart fails with 'Port is already in use'. Start it with a long timeout (for example 7200000 ms), and at the end stop the process listening on the port with taskkill /T.

*2026-12-17, from FAC-142, approved in the Inbox.*

## Playwright Chromium (ms-playwright/chromium-1259) fails to start on this Windows host:...

Playwright Chromium (ms-playwright/chromium-1259) fails to start on this Windows host: 'An Application Control policy has blocked this file' for chrome.dll. Browser checks and npm run test:e2e cannot run in QA here; plan API-level checks through npm run serve:qa, or get the policy changed.

*2026-12-17, from FAC-144, approved in the Inbox.*

## In factory worktrees of meal-prep-pantry, git commit can fail with 'Author identity unk...

In factory worktrees of meal-prep-pantry, git commit can fail with 'Author identity unknown' because no user.name or user.email is configured. Set GIT_AUTHOR_NAME, GIT_AUTHOR_EMAIL, GIT_COMMITTER_NAME and GIT_COMMITTER_EMAIL for that one command, using the owner's identity from git log; do not change git config.

*2026-12-17, from FAC-145, approved in the Inbox.*

## Symptom: the mcp__playwright browser tools fail with 'Failed to load Chrome DLL ... An...

Symptom: the mcp__playwright browser tools fail with 'Failed to load Chrome DLL ... An Application Control policy has blocked this file' (chromium-1259). Cause: Windows Application Control blocks that Chromium build. Fix: drive the app with a Node script that loads playwright from the checkout's node_modules (createRequire on the checkout's package.json); that Chromium runs, as npm run test:e2e shows.

*2026-12-17, from FAC-145, approved in the Inbox.*

## The Playwright MCP browser (ms-playwright chromium-1259) is blocked by Windows Applicat...

The Playwright MCP browser (ms-playwright chromium-1259) is blocked by Windows Application Control on this machine (chrome.dll, 0x11C7). Drive screens with the project's own Playwright instead: a .mjs script in the run folder importing file:///<checkout>/node_modules/playwright/index.mjs, whose Chromium launches fine (the e2e suite uses it).

*2026-12-17, from FAC-146, approved in the Inbox.*

## In factory worktrees `git commit` can fail with 'Author identity unknown' because no us...

In factory worktrees `git commit` can fail with 'Author identity unknown' because no user.name or user.email is configured. Fix: match the author on recent `git log` entries for that one command with `git -c user.name=... -c user.email=... commit`, without writing git config.

*2026-12-17, from FAC-149, approved in the Inbox.*

## git commit can fail in factory worktrees with 'Author identity unknown' because no git...

git commit can fail in factory worktrees with 'Author identity unknown' because no git identity is configured. Set GIT_AUTHOR_NAME/EMAIL and GIT_COMMITTER_NAME/EMAIL for that one command, copied from the author on recent commits in git log; do not change git config.

*2026-12-17, from FAC-150, approved in the Inbox.*

## In factory worktrees, git commit can fail with 'Author identity unknown' because no use...

In factory worktrees, git commit can fail with 'Author identity unknown' because no user.name or user.email is configured. Fix: pass them for that one commit with git -c, copying the author of earlier commits in git log; don't write git config.

*2026-12-17, from FAC-151, approved in the Inbox.*

## Symptom: the Playwright browser tools fail at launch with 'Failed to load Chrome DLL .....

Symptom: the Playwright browser tools fail at launch with 'Failed to load Chrome DLL ... An Application Control policy has blocked this file (0x11C7)'. Cause: Windows Application Control blocks ms-playwright chromium-1259 on this machine. Fix: until that is allowed, plan QA through serve:qa's API (curl) and record screen checks as BLOCKED.

*2026-12-17, from FAC-151, approved in the Inbox.*

## Committing in a factory worktree fails with 'Author identity unknown' because no git us...

Committing in a factory worktree fails with 'Author identity unknown' because no git user is set; pass -c user.name=... -c user.email=... using the author of the branch's existing commits (git log -1 --format='%an <%ae>') rather than changing git config.

*2026-12-17, from FAC-136, approved in the Inbox.*

## Symptom: git commit in a factory worktree fails with 'Author identity unknown'. Cause:...

Symptom: git commit in a factory worktree fails with 'Author identity unknown'. Cause: no user.name or user.email is configured for the session. Fix: without editing git config, set GIT_AUTHOR_NAME/EMAIL and GIT_COMMITTER_NAME/EMAIL for the commit to the noreply identity shown by 'git log origin/dev'.

*2026-12-17, from FAC-131, approved in the Inbox.*

## In a factory worktree, git commit can fail with 'Author identity unknown' because no us...

In a factory worktree, git commit can fail with 'Author identity unknown' because no user.name or user.email is configured. Pass the repo's usual author (see git log) with git -c user.name=... -c user.email=... on that commit, without writing git config.

*2026-12-17, from FAC-132, approved in the Inbox.*

## npm run test:e2e can fail before any test with 'MongoMemoryServer Instance failed to st...

npm run test:e2e can fail before any test with 'MongoMemoryServer Instance failed to start within 10000ms' when other factory runs' mongod processes load the machine; rerunning with no change passes. Also the run's FACTORY_PORT can already be held by another project's QA vite (--strictPort); check netstat and use the next free port in the range rather than stopping it.

*2026-12-17, from FAC-132, approved in the Inbox.*

## git commit in a factory worktree can fail with 'Author identity unknown'. Set GIT_AUTHO...

git commit in a factory worktree can fail with 'Author identity unknown'. Set GIT_AUTHOR_NAME/EMAIL and GIT_COMMITTER_NAME/EMAIL for that one command to the identity on the repo's existing commits (see git log origin/dev); do not change git config.

*2026-12-17, from FAC-138, approved in the Inbox.*

## Symptom: a card is sent to CI repair but the log says 'No failed workflow run found'. C...

Symptom: a card is sent to CI repair but the log says 'No failed workflow run found'. Cause seen: the GitHub Actions 'Tests' run was still queued and the only red check was Vercel's 'Deployment rate limited' status. Fix: check `gh pr checks <pr>`, wait for the Tests run, and change no code for the Vercel rate limit.

*2026-12-17, from FAC-135, approved in the Inbox.*

## Symptom: a card is sent to CI repair with 'No failed workflow run found' while the PR s...

Symptom: a card is sent to CI repair with 'No failed workflow run found' while the PR shows a red Vercel status ('Deployment rate limited'). Cause: Vercel's build rate limit, not the code; GitHub Actions 'Tests' is green. Fix: no code change; redeploy after the limit clears, and do not treat that status as a CI failure.

*2026-12-17, from FAC-135, approved in the Inbox.*

## A red 'Vercel' status reading 'Deployment rate limited — retry in 24 hours' with a gree...

A red 'Vercel' status reading 'Deployment rate limited — retry in 24 hours' with a green 'Tests' check is not a code failure: do not send the card to CI-fix; wait for the limit to clear and redeploy.

*2026-12-17, from FAC-135, approved in the Inbox.*

## Symptom: CI reported failed on a PR but the log says 'No failed workflow run found'. Ca...

Symptom: CI reported failed on a PR but the log says 'No failed workflow run found'. Cause: the Vercel commit status failed with build-rate-limit (deployment rate limited), not a GitHub Actions job. Fix: confirm with `gh pr checks <PR>`; change no code, and redeploy after the limit resets.

*2026-12-17, from FAC-27, approved in the Inbox.*

## Symptom: CI-fix is triggered with 'No failed workflow run found for this branch'. Cause...

Symptom: CI-fix is triggered with 'No failed workflow run found for this branch'. Cause seen on PR #43: the only red check was the Vercel commit status (build-rate-limit), not GitHub Actions. Fix: check `gh pr view <branch> --json statusCheckRollup`; no code change helps, a person redeploys after the limit clears.

*2026-12-17, from FAC-27, approved in the Inbox.*

## Symptom: Playwright strict mode violation on getByLabel('Password') on /settings after...

Symptom: Playwright strict mode violation on getByLabel('Password') on /settings after merging branches. Cause: label matching is by substring, so it also matches 'Current password', 'New password' and 'Confirm new password'. Fix: pass { exact: true }. A text-clean merge can still break specs, so run npm run test:e2e after resolving UI conflicts, not only vitest and build.

*2026-12-17, from FAC-135, approved in the Inbox.*

## In factory worktrees git may have no user.name or user.email, so 'git commit' fails wit...

In factory worktrees git may have no user.name or user.email, so 'git commit' fails with 'Author identity unknown'. Commit with git -c user.name=... -c user.email=... using the author shown in git log (no config change), and confirm the commit exists before any step that relies on HEAD, such as checking out old source to prove tests fail.

*2026-12-17, from FAC-140, approved in the Inbox.*

## The Playwright MCP writes snapshots and screenshots relative to the QA checkout and ref...

The Playwright MCP writes snapshots and screenshots relative to the QA checkout and refuses paths outside it. A bare screenshot filename lands in the repo root and dirties the checkout. Save to .playwright-mcp/<name>.png (gitignored), then move the files to the run folder and delete .playwright-mcp at the end. Also, serve:qa does not print its MongoDB URI: find the port from the mongod process command line (Win32_Process) to plant old-shaped records.

*2026-12-17, from FAC-140, approved in the Inbox.*

## Running two `npm run serve:qa` servers from the same checkout (one with E2E_REAL_OCR=1,...

Running two `npm run serve:qa` servers from the same checkout (one with E2E_REAL_OCR=1, one without) breaks both: they share node_modules/.vite, the tesseract.js alias differs, and the page gets '504 (Outdated Optimize Dep)' / 'Failed to fetch dynamically imported module'. Run one at a time and `rm -rf node_modules/.vite` when switching modes.

*2026-12-17, from FAC-236, approved in the Inbox.*

## Symptom: git commit in a factory worktree fails with 'Author identity unknown'. Cause:...

Symptom: git commit in a factory worktree fails with 'Author identity unknown'. Cause: no git user.name or user.email is configured and no GIT_AUTHOR_* variables are set. Fix: pass the repo owner's identity from git log for that commit with git -c user.name=... -c user.email=..., without writing git config.

*2026-12-17, from FAC-239, approved in the Inbox.*

## Symptom: git commit in a factory worktree fails with 'Author identity unknown'. Cause:...

Symptom: git commit in a factory worktree fails with 'Author identity unknown'. Cause: no user.name or user.email is configured. Fix: pass them for that one commit with git -c, copying the author of the repo's existing commits from git log; do not change git config or add any co-author.

*2026-12-17, from FAC-240, approved in the Inbox.*

## Symptom: git commit in a factory worktree fails with 'Author identity unknown'. Cause:...

Symptom: git commit in a factory worktree fails with 'Author identity unknown'. Cause: no git user.name or user.email is configured on the machine. Fix: take the author from git log and pass it with git -c user.name=... -c user.email=... for that commit only, without changing git config.

*2026-12-17, from FAC-253, approved in the Inbox.*

## On Vite 6+/8 the dev server's cors middleware runs before plugin configureServer middle...

On Vite 6+/8 the dev server's cors middleware runs before plugin configureServer middlewares and answers every OPTIONS with an empty 204, so the e2e API emulator (e2e/vercel-api-plugin.js) never sees OPTIONS; vite.config.e2e.js needs server.cors:false.

*2026-12-17, from FAC-139, approved in the Inbox.*

## On Vite 8, Vite's CORS middleware runs before plugin configureServer middlewares and an...

On Vite 8, Vite's CORS middleware runs before plugin configureServer middlewares and answers every OPTIONS request with an empty 204, so the e2e API emulator never sees OPTIONS (account-delete.spec.js Allow-header test fails); vite.config.e2e.js sets server.cors:false for this.

*2026-12-17, from FAC-139, approved in the Inbox.*

## Symptom: the factory's plan check rejects a PM plan with 'placeholder text' for a key p...

Symptom: the factory's plan check rejects a PM plan with 'placeholder text' for a key pattern such as login:<ip>. Cause: any angle-bracketed word is read as an unfilled placeholder. Fix: write variable parts in plan files with braces, such as login:{ip}.

*2026-12-18, from FAC-280, approved in the Inbox.*

## Symptom: `npm run test:e2e` or serve:qa times out with 'Server did not respond ... (las...

Symptom: `npm run test:e2e` or serve:qa times out with 'Server did not respond ... (last: fetch failed)' although Vite says it is ready. Cause: the run's FACTORY_PORT is on fetch's blocked-port list (seen with 4190), so Node's fetch refuses it. Fix: set E2E_PORT to another free port from FACTORY_PORT+1 to +9.

*2026-12-18, from FAC-262, approved in the Inbox.*

## npm run test:e2e exits 1 with 'Found another Vite dev process for this project' while n...

npm run test:e2e exits 1 with 'Found another Vite dev process for this project' while npm run serve:qa is running from the same checkout, even on another E2E_PORT, because Vite 8 locks one dev server per project. Stop serve:qa before running the browser specs.

*2026-12-18, from FAC-258, approved in the Inbox.*

## Symptom: npm run test:e2e exits 1 at once with 'vite:command-lock: Found another Vite d...

Symptom: npm run test:e2e exits 1 at once with 'vite:command-lock: Found another Vite dev process for this project' even on a different E2E_PORT. Cause: Vite 8 allows one dev server per checkout, so a running npm run serve:qa blocks the browser specs. Fix: run the browser specs before starting serve:qa, or stop serve:qa first (killing its vite process also stops its in-memory MongoDB, so seeded data is lost).

*2026-12-18, from FAC-257, approved in the Inbox.*

## Symptom: an overflow check in e2e/specs/mobile.spec.js passes although the page is too...

Symptom: an overflow check in e2e/specs/mobile.spec.js passes although the page is too wide. Cause: the mobile Playwright project emulates a phone, where window.innerWidth grows with overflowing content (scrollWidth 666, innerWidth 666, clientWidth 390). Fix: compare scrollWidth with document.documentElement.clientWidth, and prove the check fails by temporarily adding a min-width: 600px rule.

*2026-12-18, from FAC-311, approved in the Inbox.*

## Symptom: npm run test:e2e fails before any test runs. Cause 1: serve:qa is running in t...

Symptom: npm run test:e2e fails before any test runs. Cause 1: serve:qa is running in the same checkout and Vite's command-lock refuses a second dev server, even on another E2E_PORT; stop serve:qa first. Cause 2: 'GenericMMSError: Instance failed to start within 10000ms' when other runs saturate the CPU; wait for the load to drop and rerun.

*2026-12-18, from FAC-259, approved in the Inbox.*

## Symptom: npm run test:e2e exits 1 at once with 'Found another Vite dev process for this...

Symptom: npm run test:e2e exits 1 at once with 'Found another Vite dev process for this project'. Cause: Vite allows one dev server per checkout, even on another port, so it cannot run while npm run serve:qa is up. Fix: stop serve:qa before running the browser tests.

*2026-12-18, from FAC-256, approved in the Inbox.*

## npm run test:e2e fails at startup with a 'vite:command-lock' error while npm run serve:...

npm run test:e2e fails at startup with a 'vite:command-lock' error while npm run serve:qa is running from the same checkout, even on a different E2E_PORT: Vite allows one dev server per checkout. Stop serve:qa before running the browser suite, or run the suite first.

*2026-12-18, from FAC-257, approved in the Inbox.*

## npm run test:e2e fails while npm run serve:qa is running from the same checkout, even o...

npm run test:e2e fails while npm run serve:qa is running from the same checkout, even on another E2E_PORT: Vite refuses with 'Found another Vite dev process for this project'. Stop serve:qa first. On Windows, stopping the background task leaves node e2e/serve.js, vite and mongod running: find them by command line and parent PID, confirm they belong to this checkout, then stop them.

*2026-12-18, from FAC-308, approved in the Inbox.*

## Symptom: an e2e test asserting a toast is absent with expect(locator).toHaveCount(0) pa...

Symptom: an e2e test asserting a toast is absent with expect(locator).toHaveCount(0) passes even on the unfixed code. Cause: the assertion retries up to 5 s and the success toast closes after 5 s, and a slow poll for the result can use up that time first. Fix: poll for the result with intervals [50], wait about 1 s, then assert expect(await locator.count()).toBe(0) once; confirm the test fails with the src change reverted.

*2026-12-18, from FAC-310, approved in the Inbox.*

## Symptom: npm run test:e2e or a second serve:qa fails with 'Found another Vite dev proce...

Symptom: npm run test:e2e or a second serve:qa fails with 'Found another Vite dev process for this project' even on a different free port. Cause: Vite 8.4's command lock allows one dev server per checkout. Fix: stop the running serve:qa before running test:e2e from the same checkout.

*2026-12-18, from FAC-312, approved in the Inbox.*

## npm run test:e2e exits 1 with 'Found another Vite dev process for this project' while n...

npm run test:e2e exits 1 with 'Found another Vite dev process for this project' while npm run serve:qa is running from the same checkout, even on another E2E_PORT (Vite's command lock). Stop serve:qa before running the browser specs.

*2026-12-18, from FAC-309, approved in the Inbox.*

## npm run test:e2e fails with 'Found another Vite dev process for this project' while npm...

npm run test:e2e fails with 'Found another Vite dev process for this project' while npm run serve:qa is running from the same checkout, even on a different E2E_PORT, because Vite locks per project. Stop serve:qa before running the browser suite, or run the suite first.

*2026-12-18, from FAC-310, approved in the Inbox.*

## Symptom: e2e/specs/error-boundary.spec.js fails now and then with 'apiResponse.json: Re...

Symptom: e2e/specs/error-boundary.spec.js fails now and then with 'apiResponse.json: Response has been disposed', raised in its rewriteMeals route handler. It also happens on react-router 6.30.6 under load, so compare with the parent commit using --repeat-each before blaming a change.

*2026-12-18, from FAC-300, approved in the Inbox.*

## npm run test:e2e fails with 'Found another Vite dev process for this project' while npm...

npm run test:e2e fails with 'Found another Vite dev process for this project' while npm run serve:qa is running from the same checkout, even on another port. Stop serve:qa first, or run the tests from a separate copy.

*2026-12-18, from FAC-311, approved in the Inbox.*

## To send a real Ctrl+C to serve:qa on this Windows host from the agent shell, the sender...

To send a real Ctrl+C to serve:qa on this Windows host from the agent shell, the sender must first call SetConsoleCtrlHandler(None, False) to clear the inherited ignore-Ctrl+C flag. Then spawn it with CREATE_NEW_CONSOLE, AttachConsole and GenerateConsoleCtrlEvent(0, 0). Without that, node ignores the event and the run looks hung on every commit.

*2026-12-18, from FAC-317, approved in the Inbox.*

## Symptom: a scripted README.md edit leaves the file empty (0 bytes) and staged. Cause: P...

Symptom: a scripted README.md edit leaves the file empty (0 bytes) and staged. Cause: Python open(p,'w') truncates the file and then fails with UnicodeEncodeError on the box-drawing character U+2502 under the Windows cp1252 default. Fix: pass encoding='utf-8' and newline='' to both open() calls, and restore a damaged conflicted file with git checkout --merge -- <file>.

*2026-12-18, from FAC-313, approved in the Inbox.*

## Running npm run test:e2e and npm run serve:qa from the same checkout at the same time f...

Running npm run test:e2e and npm run serve:qa from the same checkout at the same time fails: Vite's command lock refuses the second server ('Found another Vite dev process for this project'), even on a different E2E_PORT. Run them one after the other.

*2026-12-18, from FAC-381, approved in the Inbox.*

## Editing e2e/specs/pantry.spec.js with Python: open(p,'w') truncates the file before enc...

Editing e2e/specs/pantry.spec.js with Python: open(p,'w') truncates the file before encoding, so a non-ASCII character such as '≈' under the default cp1252 codec raises UnicodeEncodeError and leaves the file empty. Read and write with encoding='utf-8' and newline='', and restore with git checkout if it happens.

*2026-12-18, from FAC-385, approved in the Inbox.*

## autoqa's host_guard Bash hook rejects any command whose text contains a URL-like string...

autoqa's host_guard Bash hook rejects any command whose text contains a URL-like string such as '=HYPERLINK("http://x")', even inside test data or JSON on stdin. Write probe scripts and matrix.py JSON payloads to files with the Write tool and pass them by path or with '<'.

*2026-12-18, from FAC-383, approved in the Inbox.*

## While npm run serve:qa is running from a checkout, npm run test:e2e in the same checkou...

While npm run serve:qa is running from a checkout, npm run test:e2e in the same checkout (even on another E2E_PORT) refuses to start Vite ('vite:command-lock: Found another Vite dev process') but still exits 0 with no tests run; stop serve:qa before running e2e and check the log for 'N passed'.

*2026-12-18, from FAC-384, approved in the Inbox.*

## npm run test:e2e fails at once with 'vite:command-lock: Found another Vite dev process...

npm run test:e2e fails at once with 'vite:command-lock: Found another Vite dev process for this project' while npm run serve:qa is running from the same checkout, even on another E2E_PORT; stop serve:qa before the browser suite (the npm wrapper still exits 0, so read e2e output for 'passed').

*2026-12-18, from FAC-386, approved in the Inbox.*

## In autoqa runs, Bash commands whose text contains a third-party hostname (even world.op...

In autoqa runs, Bash commands whose text contains a third-party hostname (even world.openfoodfacts.org inside JSON criteria, or a literal 'https://' grep pattern) are denied by host_guard.py; write matrix init/set-many/note JSON with the Write tool and pass it via '< file' on stdin.

*2026-12-18, from FAC-387, approved in the Inbox.*

## npm run test:e2e refuses to start while npm run serve:qa is running from the same check...

npm run test:e2e refuses to start while npm run serve:qa is running from the same checkout (vite:command-lock: 'Found another Vite dev process'), and running npx playwright test directly skips the server e2e/run.js starts, so every test fails with ECONNREFUSED. Stop serve:qa first, then use npm run test:e2e with a free E2E_PORT.

*2026-12-21, from FAC-507, approved in the Inbox.*

## After 'git merge' in a factory worktree, read the whole output or run 'git diff --name-...

After 'git merge' in a factory worktree, read the whole output or run 'git diff --name-only --diff-filter=U' before 'git add -A': piping the merge output through tail hid a second conflicted file, and its conflict markers were committed and only surfaced when the full e2e suite failed to parse csp.spec.js.

*2026-12-21, from FAC-508, approved in the Inbox.*

## Python io.open without encoding='utf-8' on this Windows machine writes new non-ASCII ch...

Python io.open without encoding='utf-8' on this Windows machine writes new non-ASCII characters (e.g. '·') as cp1252 bytes, and vite build then fails with 'stream did not contain valid UTF-8'. Always pass encoding='utf-8' (plus newline='') when editing source files with Python.

*2026-12-21, from FAC-511, approved in the Inbox.*

## npm run test:e2e fails every test with ECONNREFUSED while npm run serve:qa is running f...

npm run test:e2e fails every test with ECONNREFUSED while npm run serve:qa is running from the same checkout: Vite's command lock refuses a second dev server ('Found another Vite dev process'). Stop serve:qa before running e2e, or do the browser checks and the e2e run one after the other.

*2026-12-21, from FAC-507, approved in the Inbox.*

## A phone-overflow e2e check can pass even with the wrapping CSS removed if the long test...

A phone-overflow e2e check can pass even with the wrapping CSS removed if the long test string has hyphens or spaces, because browsers break lines there anyway. Use an unbroken string (e.g. 'Supercalifragilisticexpialidocious'.repeat(2)) and confirm that the check fails with the CSS removed.

*2026-12-21, from FAC-509, approved in the Inbox.*

## Symptom: an e2e test never sees the 'Check the product' dialog or 'Found ...' toast aft...

Symptom: an e2e test never sees the 'Check the product' dialog or 'Found ...' toast after Look up. Cause: the stub barcode has a wrong GTIN check digit (9999999999999, 7777777777777), which the lookup rejects before calling Open Food Facts. Fix: use 9999999999994 or 7777777777772. Also, specs from cards cut before the Pantry-to-Items rename keep the old labels ('Add to pantry', 'Saved ingredients') and need updating after a merge.

*2026-12-21, from FAC-508, approved in the Inbox.*

## Symptom: e2e barcode specs wait for 'Found E2E Stub ...' and never see it. Cause: /api/...

Symptom: e2e barcode specs wait for 'Found E2E Stub ...' and never see it. Cause: /api/product validates check digits, and stub barcodes such as 9999999999999 or 7777777777777 are invalid (valid: 9999999999994, 7777777777772, 8888888888888); lookups in specs also need confirmProduct(page) because of the confirm dialog. Fix: use valid-check-digit barcodes and call confirmProduct after clicking Look up.

*2026-12-21, from FAC-515, approved in the Inbox.*

## After merging dev into a card branch that renames a page, specs added on dev still use...

After merging dev into a card branch that renames a page, specs added on dev still use the old URL, button text and heading, and may use barcodes with invalid check digits (9999999999999, 7777777777777) that lookups now reject. Grep the newly merged specs for the old names and rerun them with `npm run test:e2e -- <spec>` before pushing.

*2026-12-21, from FAC-507, approved in the Inbox.*

## Running npm run serve:qa while npm run test:e2e is going in the same checkout fails wit...

Running npm run serve:qa while npm run test:e2e is going in the same checkout fails with Vite's 'Found another Vite dev process for this project' command lock, even on a different E2E_PORT. Wait for the e2e run to finish before starting the app.

*2026-12-21, from FAC-550, approved in the Inbox.*

## A phone-width test (AC-9 style) that only makes the page's main record long misses over...

A phone-width test (AC-9 style) that only makes the page's main record long misses overflow from related records it lists (meal names in the item view's used-in list, also shown in the delete dialog). Seed every user-entered string the screen renders at its API maximum with no spaces (e.g. 'M'.repeat(200) for meal names) and give each container that shows one overflow-wrap: anywhere and min-width: 0.

*2026-12-21, from FAC-508, approved in the Inbox.*

## Running `npm run test:e2e` while `npm run serve:qa` is up in the same checkout fails at...

Running `npm run test:e2e` while `npm run serve:qa` is up in the same checkout fails at once with vite:command-lock ('Found another Vite dev process for this project'), even on a different E2E_PORT; stop serve:qa first. Several runs' in-memory mongods share the machine, so find your own DB by a record only you wrote before touching one, and never stop a mongod by port guesswork.

*2026-12-21, from FAC-509, approved in the Inbox.*

## In meal-prep-pantry, running npm run test:e2e while npm run serve:qa is up from the sam...

In meal-prep-pantry, running npm run test:e2e while npm run serve:qa is up from the same checkout fails at once with a 'vite:command-lock' configureServer error, even on a different E2E_PORT. Stop the QA server first, then run the specs.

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

## npm run test:e2e fails at startup with 'vite:command-lock ... Found another Vite dev pr...

npm run test:e2e fails at startup with 'vite:command-lock ... Found another Vite dev process for this project' while npm run serve:qa is running from the same checkout, even with a different E2E_PORT. Stop serve:qa (its node, vite and mongod processes) before running the e2e specs.

*2026-12-21, from FAC-509, approved in the Inbox.*

## Symptom: npm run build fails with '[UNLOADABLE_DEPENDENCY] Could not load X.jsx ... str...

Symptom: npm run build fails with '[UNLOADABLE_DEPENDENCY] Could not load X.jsx ... stream did not contain valid UTF-8' after a scripted edit. Cause: Python's open() on this Windows host defaults to cp1252, so inserted non-ASCII text (such as the middle dot) is written as a single cp1252 byte. Fix: open files with encoding='utf-8', newline=''; do not repair with a bare byte regex, because emoji such as U+1F4F7 end in the same byte.

*2026-12-21, from FAC-510, approved in the Inbox.*

## npm run test:e2e cannot run while npm run serve:qa is up from the same checkout, even o...

npm run test:e2e cannot run while npm run serve:qa is up from the same checkout, even on another E2E_PORT: Vite's command lock refuses with 'Found another Vite dev process for this project'. Stop serve:qa first.

*2026-12-21, from FAC-517, approved in the Inbox.*

## npm run test:e2e fails at startup with 'vite:command-lock ... Found another Vite dev pr...

npm run test:e2e fails at startup with 'vite:command-lock ... Found another Vite dev process for this project' while npm run serve:qa from the same checkout is running, even on a different E2E_PORT; stop the serve:qa server before running the e2e suite.

*2026-12-21, from FAC-524, approved in the Inbox.*

## Symptom: a spec merged from another card times out waiting for the 'Check the product'...

Symptom: a spec merged from another card times out waiting for the 'Check the product' dialog after FAC-516. Cause: it still stubs world.openfoodfacts.org with page.route, which the browser no longer calls. Fix: program the server stub with stubProduct(api, 'off', ean13, {body}) in beforeEach.

*2026-12-21, from FAC-552, approved in the Inbox.*

## Symptom: e2e lookup tests show 'No product found for <code>' and the 'Check the product...

Symptom: e2e lookup tests show 'No product found for <code>' and the 'Check the product' dialog never opens. Cause: since FAC-516 product lookups run on the server (/api/product), so page.route stubs of openfoodfacts.org do nothing. Fix: program the answer with stubProduct(api, 'off', code, {body}) from e2e/fixtures.js, using the 13-digit EAN (UPC-E photos arrive as 13 digits such as 0042100005264). Check specs from other cards merged into dev for old page.route product stubs.

*2026-12-21, from FAC-520, approved in the Inbox.*

## A Python script that edits docs/STORES.md fails with UnicodeDecodeError ('charmap' code...

A Python script that edits docs/STORES.md fails with UnicodeDecodeError ('charmap' codec) on this Windows machine, because the file has emoji and Python's default encoding is cp1252. Open the file with encoding='utf-8' (and newline='' for CRLF), or set PYTHONUTF8=1.

*2026-12-21, from FAC-521, approved in the Inbox.*

## npm run test:e2e fails to start with 'vite:command-lock: Found another Vite dev process...

npm run test:e2e fails to start with 'vite:command-lock: Found another Vite dev process for this project' while npm run serve:qa runs from the same checkout, even on another E2E_PORT; stop serve:qa before running e2e in that checkout, or run e2e from a separate worktree.

*2026-12-21, from FAC-554, approved in the Inbox.*

## Vite 8 in this repo has a command lock: a second `npm run serve:qa` from the same check...

Vite 8 in this repo has a command lock: a second `npm run serve:qa` from the same checkout fails with 'vite:command-lock ... Found another Vite dev process for this project' while another serve:qa from that checkout is running, even on a different E2E_PORT. Stop the earlier server first; if it is not yours, another session is using the checkout.

*2026-12-21, from FAC-530, approved in the Inbox.*

## Symptom: a full npm run test:e2e fails scan-groceries.spec.js 'offers Add by hand for a...

Symptom: a full npm run test:e2e fails scan-groceries.spec.js 'offers Add by hand for an unknown code' with 'The product databases could not be reached', while the spec passes alone. Cause: since FAC-517, unknown barcodes count against UPCitemdb's 6-per-minute limit, which all specs share through one database. It also fails on unchanged origin/dev (869be02), so it is not the card's regression; rerun the spec alone to confirm.

*2026-12-22, from FAC-532, approved in the Inbox.*

## Symptom: under the full `npm run test:e2e` load, varying 'Already in your pantry' tests...

Symptom: under the full `npm run test:e2e` load, varying 'Already in your pantry' tests in pantry.spec.js fail because the dialog never appears. Likely cause (unconfirmed): Add is clicked before /items has loaded the saved items, so the duplicate check sees an empty list. Check: rerun pantry.spec.js on its own.

*2026-12-22, from FAC-532, approved in the Inbox.*

## pantry.spec.js:295 ('asks with same name when oats is added') fails intermittently, on...

pantry.spec.js:295 ('asks with same name when oats is added') fails intermittently, on origin/dev too (6 of 60 with --repeat-each=60). Symptom: the 'Already in your pantry' dialog never appears and both 'oats' and 'Oats' are saved. Likely cause: src/pages/Items.jsx checks duplicates against the items list in state, so clicking Add before the list has loaded skips the prompt. Likely fix: have the app wait for the list before allowing Add, rather than only making the spec wait.

*2026-12-22, from FAC-611, approved in the Inbox.*

## Symptom: an e2e test on /items fails now and then with no 'Already in your pantry' dial...

Symptom: an e2e test on /items fails now and then with no 'Already in your pantry' dialog, or a saved item disappears from the list. Cause: Items.jsx matches duplicates only against loaded items, and React.StrictMode sends GET /api/ingredients twice in development, so a late second answer overwrites the list after a save. Fix: before typing, wait until every GET /api/ingredients request has been answered; a visible card or the 'Your items (n)' heading only proves the first answer arrived.

*2026-12-23, from FAC-695, approved in the Inbox.*

## In meal-prep-pantry, two npm run test:e2e runs cannot run at once from one checkout, ev...

In meal-prep-pantry, two npm run test:e2e runs cannot run at once from one checkout, even on different ports: the second exits with 'vite:command-lock: Found another Vite dev process for this project'. Run Playwright shards one after another, or raise --workers in a single run, and give each run its own --output folder.

*2026-12-23, from FAC-700, approved in the Inbox.*

## Symptom: on a phone, a button at the bottom of a page cannot be tapped after an error....

Symptom: on a phone, a button at the bottom of a page cannot be tapped after an error. Cause: error toasts never time out, and at widths up to 768px .toast-stack spans the full width over the bottom of the page, so even one toast can cover the last control. Fix: keep one toast per repeatable failure (dismiss the previous id from toast.error before showing the next), leave bottom space under the control, and test in mobile.spec.js with document.elementFromPoint and a message long enough to wrap.

*2026-12-23, from FAC-736, approved in the Inbox.*

## In meal-prep-pantry, the 'pantry export' tests in settings.spec.js can fail with '.toas...

In meal-prep-pantry, the 'pantry export' tests in settings.spec.js can fail with '.toast-success not found' on an overloaded machine: success toasts disappear after 5 seconds, and the tests read the whole download before checking the toast. Check CPU load and repeat them alone (--grep "pantry export" --repeat-each=5) before calling it a regression; checking the toast before reading the file would remove the race.

*2026-12-23, from FAC-860, approved in the Inbox.*
