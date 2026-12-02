# NEXUS 2.0 — Swiss Terminal

React 19 / TypeScript / Express / WebSocket workspace with organizations, conversations, 15-second employee transfers, pinning, media, stickers, simulated broadcasts, themes, and the original interactive golden Three.js ASCII hands on `/help`.

## Public demonstration

- App: https://nexus-2-0.pages.dev/
- Help: https://nexus-2-0.pages.dev/help
- Source: https://github.com/yesenovyesen-hub/NEXUS_FINGER-

The public Cloudflare Pages deployment is explicitly a **browser-only demonstration**. It uses fictional seed data and IndexedDB on the visitor's own device. Demo employees are selectable personas, not real accounts. Messages, media, transfers, and broadcasts never reach WhatsApp or another visitor. There is no public production Node API, shared database, or cross-device WebSocket synchronization. Browser storage deletion resets the workspace. Do not enter confidential data into the demonstration.

`npm run build:demo` builds this isolated mode into `client/dist`. The shared domain store and transfer state machine are reused; the local application's HTTP and WebSocket implementation remains available. The public demo does not require a local computer or development server.

## Local full-stack

Requires Node 22.12+ (or current Node 24/26) and npm.

```sh
npm ci
npm run dev
```

Root installation installs the locked server/client dependencies too. Frontend defaults to `http://127.0.0.1:5174`, backend to port 3001. Vite proxies `/api` and `/ws`. Production mode disables demo user switching; use email/password authentication and a random `JWT_SECRET` of at least 32 characters. `.env.example` contains placeholders only.

```sh
npm run typecheck
npm test
npm run build
npm start
```

The Node runtime currently persists data in `server/data/nexus-db.json` and media in `server/uploads`. Both require a persistent volume for an external server deployment. SQL migrations exist, but setting `DATABASE_URL` alone does **not** connect the runtime store to PostgreSQL. The S3 adapter is a scaffold; it is not claimed as operational storage. Do not run this filesystem backend on temporary Worker storage or assume `nodejs_compat` makes it persistent.

WhatsApp remains simulation unless a private deployment is deliberately configured with production Meta credentials and authorization. Never expose that deployment through the public demo. CORS origins must be explicitly listed for a private production server.

## Deployment and verification

Cloudflare Pages: production branch `main`, repository root, build command `npm run build:demo`, output `client/dist`. `client/public/_redirects` preserves SPA routing and direct `/help` refresh. Direct upload is supported with `npm run deploy:demo` after Wrangler authentication.

The release audit covers TypeScript, backend integration tests, frontend component tests, isolated demo domain tests, both build modes, dependency audits, and public desktop/mobile browser smoke tests. The golden ASCII engine is lazy-loaded; rendering pauses offscreen and GPU resources are disposed when unmounted.

Private recovered prototypes, local databases, uploads, environment secrets, dependencies, build outputs and audit screenshots are excluded from Git. Public seed data contains no personal phone numbers, customer records, or production credentials.
