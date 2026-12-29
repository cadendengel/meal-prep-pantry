# Project knowledge

Durable facts about this codebase: build and test quirks, environment, conventions; only for a repo no workspace covers (otherwise they go to the workspace's lessons.md). Kept by the factory: entries are approved by a person in the Inbox.

Moved to the workspaces hub (meal-prep-pantry/lessons.md) on 2026-12-20. New project lessons go there.

## To test vercel.json headers locally, serve dist/ with a small node server that adds the...

To test vercel.json headers locally, serve dist/ with a small node server that adds the vercel.json headers and proxies /api to npm run serve:qa (Vite dev server ignores vercel.json and the e2e CSP helper relaxes script-src/style-src); vite binds localhost (IPv6), so proxy to 'localhost', not 127.0.0.1.

*2026-12-29, from FAC-27.*

## On Windows, a trial net listen() does not prove a port is free: binding localhost succe...

On Windows, a trial net listen() does not prove a port is free: binding localhost succeeds while another process holds the same port on 127.0.0.1, 0.0.0.0 or ::. Check by connecting to both 127.0.0.1 and ::1 instead.

*2026-12-29, from FAC-262.*

## To QA a cross-instance limit under serve:qa, start a second Vite on the same in-memory...

To QA a cross-instance limit under serve:qa, start a second Vite on the same in-memory MongoDB: MONGODB_URI=mongodb://127.0.0.1:<the mongod --port spawned by this run's serve.js> E2E_PORT=<next port> NODE_ENV=development node node_modules/vite/bin/vite.js --config vite.config.e2e.js --bypass-lock (Vite 8 refuses a second dev server per project without --bypass-lock). Several runs share the machine, so find your own mongod through the parent process of the Vite listening on your port.

*2026-12-29, from FAC-313.*
