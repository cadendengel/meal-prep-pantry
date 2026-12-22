# Directions for the factory's builders

Meal Prep Pantry: a React (Vite) front end and Vercel serverless functions in `api/`, on MongoDB.
Deployed by Vercel: every merge to `main` goes to production, every pull request gets a preview.

## Build and test

- Install: `npm ci`
- Unit tests: `npm test` (Vitest; no database needed)
- Browser tests: `npm run test:e2e` (Playwright against the real API handlers and an in-memory
  MongoDB it starts itself; first run only: `npx playwright install chromium`). One spec:
  `npm run test:e2e -- meal-save.spec.js`, or `-- --grep "<words>"`.
- Build: `npm run build`
- Run the whole app locally: `npm run serve:qa` (http://localhost:3210, empty in-memory database,
  `E2E_PORT` for another port; under the factory it is set to the run's own port, and
  `npm run test:e2e` uses it too). `npm run dev` serves the front end only.

## Pre-push checks

Run `npm test` and `npm run build`, and the browser specs for every screen you changed. CI
(GitHub Actions, "Tests") runs all three on the pull request, then `npm audit --omit=dev
--audit-level=high`, which fails on a high or critical known flaw in a shipped package; a red check
never merges.

## Conventions

- Commits: conventional (`feat(scope): ...`, `fix(scope): ...`, `test(e2e): ...`, `docs: ...`).
- A change that a user can see gets a browser test in `e2e/specs/`; a calculation or validation
  change gets a unit test beside its module.
- API handler tests go in `lib/__tests__/`, never under `api/`, and use the fakes in
  `lib/__tests__/handlerFakes.js`.
- API handlers validate every payload in `lib/validation.js`, and every query filters on the
  authenticated `userId`. Keep both.
- Records saved by older versions stay in the database: code that reads a field must handle it
  missing, null or in its old shape.
- Shared logic lives in `src/utils/` (meal math in `mealCalc.js`, units in `units.js`), each with tests
  in `src/utils/__tests__/`: extend those rather than recomputing in a component.

## High-risk areas (a person reviews these)

- `lib/auth.js`, `api/auth/`, `api/user/`: login, tokens, passwords, account deletion.
- `lib/mongodb.js` and index creation: production data.
- `vercel.json`: routing in production.
- Never commit secrets; `.env*` files stay local (see `.env.example`).
