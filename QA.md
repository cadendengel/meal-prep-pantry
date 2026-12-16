# Directions for QA

## Where to test

In the QA checkout: `npm ci`, then start the app in the background with
`npm run serve:qa`. Under the factory `E2E_PORT` is already set to the run's own port (other runs
may be going at the same time); by hand, `E2E_PORT=<a free port> npm run serve:qa`. It serves this checkout with the real API
handlers and an empty in-memory MongoDB, and prints `[serve] the app is up at ...` when ready.
Stop it when you are done.

- Accounts: register any account through the app with an `.invalid` email address
  (`qa1@example.invalid`). No real account is ever used.
- Password resets send no mail: the reset link is printed to the server's console.
- Seed data through the app's own screens or its API (`/api/...` with the account's token). For a
  record an older version could have saved (a missing or null field), write it to the in-memory
  database directly and say so.
- Phone checks: 390 px wide; small phones: 360 px; desktop: 1280 px.

## Tests

`npm test` (unit) and `npm run test:e2e` (browser, its own server and database). Both must pass.

## Never

Production (the Vercel deployment, MongoDB Atlas) is never touched from QA.
