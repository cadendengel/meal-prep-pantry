# Project knowledge

Durable facts about this codebase: build and test quirks, environment, conventions; only for a repo no workspace covers (otherwise they go to the workspace's lessons.md). Kept by the factory: entries are approved by a person in the Inbox.

Moved to the workspaces hub (meal-prep-pantry/lessons.md) on 2026-12-20. New project lessons go there.

## To test vercel.json headers locally, serve dist/ with a small node server that adds the...

To test vercel.json headers locally, serve dist/ with a small node server that adds the vercel.json headers and proxies /api to npm run serve:qa (Vite dev server ignores vercel.json and the e2e CSP helper relaxes script-src/style-src); vite binds localhost (IPv6), so proxy to 'localhost', not 127.0.0.1.

*2026-12-29, from FAC-27.*
