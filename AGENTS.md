# AGENTS.md — guidance for AI coding agents (assignment-two)

## Project

- Next.js 16.4.6 portfolio website (course ISBA2438, assignment two).
  **JavaScript only** — no TypeScript files. React 19, Tailwind CSS 4,
  App Router. Scaffolded with create-next-app, template `app-tw` (JS variant).
- **Assignment 3 data layer:** all records live in **PostgreSQL**, accessed
  through **Prisma 6.19.3** (pinned to the 6.x line; 7.x is driver-adapter
  based and avoided). Infrastructure is **Docker Compose** (`db` =
  postgres:17-alpine with a named volume + healthcheck; `app` = the Next.js
  container built from `Dockerfile`). `data/*.json` are a read-only import
  source — the app never touches them at runtime.
- Assignment contract (graded): pages at `/`, `/about-me`,
  `/contact-me-server-form`, `/projects`, plus dynamically routed project
  pages at `/projects/[slug]`. Contact form submissions must be persisted
  (now as `ContactSubmission` rows; originally JSON).
- Extensions (blogs + contact): `/contact-me` page → `POST /api/contacts`
  (persists a `ContactSubmission` row, same as `/api/contact`);
  Basic-Auth-protected `/admin/blogs`
  (full CRUD) → `POST/PUT/DELETE /api/blogs[/id]`; public `/blogs` +
  dynamically routed `/blogs/[slug]` → `GET /api/blogs` (public posts only).
- Extensions (community Q&A): `/questions` + `/questions/[id]` pages,
  `POST /api/questions`, `POST /api/answers`, owner `PUT/DELETE` on
  `/api/questions/[id]` + `/api/answers/[id]`, `POST /api/qa/reclaim`.
  Guests post under server-assigned names; identity = `qa_guest` cookie +
  one-time recovery code. `/admin/questions` (moderation: edit + delete
  only) reuses the admin auth.
- Extensions (contact admin): `GET /api/contacts` + `PUT/DELETE
  /api/contacts/[id]` (admin-only) behind `/admin/contacts`.
- Extensions (projects admin): `GET /api/projects` (public) +
  `POST`, `PUT/DELETE /api/projects/[id]` (admin-only) behind
  `/admin/projects`; the public `/projects` pages read runtime data.

## Commands (Windows PowerShell)

- Dev server: `npm.cmd run dev` → http://localhost:3000
- Production build: `npm.cmd run build` (needs **no database**; needs the
  generated Prisma client — `postinstall` runs `prisma generate`, and if
  npm blocks install scripts, run `npx.cmd prisma generate` once)
- Lint: `npm.cmd run lint`
- Start built app: `npm.cmd run start`
- Database: `npm.cmd run db:up` / `db:down` (docker compose), `db:migrate`
  (deploy checked-in migrations), `db:migrate:dev`, `db:seed` (demo rows,
  ids 9000+), `db:import-json` (real `data/*.json` → DB, insert-if-absent),
  `db:reset` (destructive; interactive confirm or `--yes`).
- Docker: `docker compose up -d --build` starts db + app together; the app
  container runs `prisma migrate deploy` before serving. `APP_PORT=…`
  overrides the published port. NOTE: `docker` is not on this machine's
  PATH — use `C:\Program Files\Docker\Docker\resources\bin\docker.exe` or
  prepend that directory to `$env:Path`.
- **Important:** plain `npm` / `npx` fail on this machine — PowerShell's
  execution policy blocks `npm.ps1`. Always use `npm.cmd` / `npx.cmd`.

## Structure

- `app/` — routes. One folder per segment; `page.js` renders the page.
- `app/api/contact/route.js` + `app/api/contacts/route.js` — thin POST
  handlers delegating to `lib/contactRoute.js`.
- `lib/prisma.js` — Prisma singleton (cached on `globalThis` for HMR),
  `isUniqueViolation`, and `withTransactionRetry` (retries the WHOLE
  interactive transaction on P2002 races / P2028 tx-start contention with
  raised `maxWait`/`timeout` — Prisma's 2s default fails under parallel
  first-posts).
- `prisma/schema.prisma` — `Guest` (PK = `ownerId`, `guestName @unique`,
  `credentialHashes String[]`), `Question`/`Answer` (FKs → Guest with
  `onDelete: Restrict`; Answer → Question with `onDelete: Cascade`),
  `ContactSubmission`, `BlogPost`/`Project` (unique slugs, `String[]`
  tags/tech). Migrations are checked in under `prisma/migrations/`.
- `prisma/seed.js` — idempotent DEMO seed (self-contained content, ids
  9000+, one transaction, never reads `data/*.json`).
- `scripts/import-json-to-db.mjs` — one-time REAL-data importer: guests
  first keyed by exact `ownerId`, then questions/answers/projects/posts/
  contacts with explicit ids; every question/answer owner must be in the
  import (with well-formed sha256 recovery credentials) or be the curator
  `ownerId 0` — a guest that exists only in the DB proves nothing and
  FAILS the import; an existing guest id is accepted ONLY with
  credential-hash overlap (matching names prove nothing); a question id
  that already exists with different content is kept (admin edits win)
  and its new answers are NOT attached; conflicting slugs/names are
  renamed or skipped with a warning, never merged; sequence bumps via
  `setval` NEVER move a counter backwards (one atomic statement: GREATEST
  of max id and the sequence's current position, under a brief
  ACCESS EXCLUSIVE table lock so a concurrent post's nextval can't be
  clobbered); one transaction; `--dry-run` writes
  nothing; `--dir` / `IMPORT_DIR` env for alternate sources (containers,
  conflict tests via `scripts/test-import-conflicts.mjs`).
- `lib/contactStore.js` — contact validation + `ContactSubmission` CRUD.
- `lib/auth.js` — two equivalent credentials paths: **HTTP Basic Auth**
  (verifies the `Authorization` header against `ADMIN_USERNAME` + scrypt
  `ADMIN_PASSWORD_HASH`, timing-safe) and a **signed session cookie**
  (`admin_session`, HMAC-SHA256 of an `{exp}` payload, HttpOnly
  SameSite=Lax, no Max-Age so it dies with the browser session; server-side
  token expiry 7 days; key = `SESSION_SECRET` or the password hash). Both
  `isAuthorized(request)` and `isAuthorizedFromHeaders()` accept either.
  `unauthorizedResponse()` sends `401` + `WWW-Authenticate: Basic`.
- `app/api/blogs/route.js` — GET (public posts for anonymous, all posts
  with valid auth) + POST (auth; slug auto-generated from title, unique
  index + suffix retry under concurrency).
- `app/api/blogs/[id]/route.js` — PUT/DELETE (auth; `params` awaited).
- `app/api/auth/challenge/route.js` — 302 to `/admin/blogs` when
  authorized, else 401 + `WWW-Authenticate` (HTML retry page); top-level
  navigation target for the browser Basic Auth popup (which Chrome/Edge
  do not show for `fetch()`).
- `app/api/auth/login/route.js` — POST `{username, password}` → 200 +
  `Set-Cookie: admin_session` on success, 401 otherwise; DELETE clears the
  cookie.
- `app/admin/login/page.js` + `components/LoginForm.jsx` — styled login
  form posting to `/api/auth/login`; the primary sign-in UX (the browser
  Basic popup is a fallback, not required).
- `app/projects/[slug]/page.js` — dynamic route with **no
  `generateStaticParams`**: slugs resolve at request time inside
  `<Suspense>` (so image builds need no DB and runtime-created slugs render
  without a rebuild); unknown slugs `notFound()`. `/projects` + detail
  fetch runtime data through `lib/publicProjects.js` (`cache: "no-store"`).
- `app/questions/page.js` + `app/questions/[id]/page.js` — community Q&A
  pages (same on-demand pattern); server components fetch through
  `lib/qaPublic.js` (relays the `qa_guest` cookie AND admin credentials —
  session cookie / `Authorization` header — via `lib/selfApi.js`, so a
  signed-in admin gets moderation edit/delete on the public pages;
  `cache: "no-store"`) and render pure display children (`QuestionCard`,
  `AnswerCard`) plus client forms/actions. Blog/project pages relay NO
  admin credentials (private posts must never reach `/blogs`).
- `lib/qaStore.js` — Q&A validation + Prisma CRUD. `authorName` is NEVER
  stored — every read joins `owner.guestName`; `ownerId` is the ownership
  anchor.
- `lib/qaGuest.js` — guest registry over Prisma, `qa_guest` cookie issuing,
  viewer resolution (credential hash lookup via `has:`), recovery-code
  reclaim. `createGuestWithCredentials(db)` runs inside the caller's
  transaction; name uniqueness is enforced by the DB + whole-tx retry.
- `lib/draftStorage.js` + `components/useDraftForm.js` — debounced
  localStorage draft autosave/restore/discard used by `AskForm` and
  `AnswerForm` (keys `qa.draft.question`, `qa.draft.answer.<questionId>`).
  Publishing passes the exact submitted payload to
  `markPublished(submitted)`; `planPublish` (pure, unit-tested in
  `scripts/test-draft-plan.mjs`) keeps text typed while the POST was in
  flight — the form is only wiped when nothing newer was typed.
- `app/api/questions/route.js` (GET public + POST guest; POST wraps
  guest-creation + question-insert in ONE `withTransactionRetry`
  transaction — a failed question never burns a guest), `app/api/questions/[id]/route.js`
  (GET public + PUT/DELETE owner/admin), `app/api/answers/route.js`
  (GET by `?questionId=` + POST guest; question existence is checked
  BEFORE any guest is created, then guest + answer commit atomically),
  `app/api/answers/[id]/route.js` (PUT/DELETE owner/admin),
  `app/api/qa/reclaim/route.js` (POST recovery code → 200 + `Set-Cookie`
  with the code itself as credential; 401 invalid, no cookie).
- `components/AdminNavLinks.jsx` — cross-link row shared by all four admin
  pages (`/admin/blogs`, `/admin/contacts`, `/admin/projects`,
  `/admin/questions`).
- `app/blogs/[slug]/page.js` — dynamic route, same on-demand pattern as
  projects (no `generateStaticParams`, Suspense-wrapped); private/unknown
  slugs `notFound()`. `generateMetadata` fetches runtime data so tab titles
  reflect edits/creations without a rebuild (same for `app/projects/[slug]`
  and `app/questions/[id]`).
- `app/layout.js` — `NavBar` is wrapped in `<Suspense>`: it reads
  `usePathname()`, which needs a boundary once dynamic routes render on
  demand under `cacheComponents`.
- `components/` — `NavBar.jsx`, `ThemeToggle.jsx`, `ui.js` (shared style
  constants), `ProjectCard.jsx`, `ContactForm.jsx`, `AdminGate.jsx`,
  `BlogAdmin.jsx`, `ContactAdmin.jsx`, `ProjectAdmin.jsx`, `QaAdmin.jsx`,
  `AskForm.jsx`, `AnswerForm.jsx`, `QuestionCard.jsx`, `AnswerCard.jsx`,
  `QuestionOwnerActions.jsx`, `AnswerOwnerActions.jsx`, `ReclaimPanel.jsx`,
  `RecoveryCodeNotice.jsx`, `ScrollToAskButton.jsx`, `useDraftForm.js`
  (the client components).
- `components/ContactForm.jsx` takes an `endpoint` prop (default
  `/api/contact`); `/contact-me` passes `/api/contacts`.
- `data/*.json` — legacy import source only (projects, blog posts,
  contacts, qa, guests). Kept in-repo; never read by the app. `guests.json`
  is git-ignored (credential hashes) — keep it ignored AND dockerignored.
- `docker-compose.yml` + `Dockerfile` + `.dockerignore` + `.env.example` —
  compose runs `db` (postgres:17-alpine, volume `pgdata`, healthcheck,
  `127.0.0.1:5432`) and `app` (multi-stage build; runner = standalone
  Next.js + full node_modules + prisma/ + scripts/; CMD runs
  `prisma migrate deploy` first). Secrets/admin settings enter via compose
  env from `.env`; nothing sensitive is baked into image layers.
- `scripts/hash-password.mjs` — one-off dev script that prints an
  `ADMIN_PASSWORD_HASH` line for `.env.local` (`node scripts/hash-password.mjs`
  or pass the password as an argument). `.env.local` is git-ignored.
- `scripts/test-db-flows.mjs` — DB-backed integration suite (replaces
  `smoke-api.mjs` + `test-crash-recovery.mjs`): contact/blog/project/Q&A
  flows with row-count invariants, concurrent same-slug writes, concurrent
  first-posts (distinct guests), ownership 403s, cascade deletes, reclaim
  flow, sequence hygiene. Needs `TEST_BASE` + a reachable DB.
- `scripts/test-site-health.mjs` — HTTP health sweep (routes, theme,
  contact sends, recovery flow) with DB-era error-handling checks.

## Hard constraints (assignment contract — breaking any of these is a defect)

- Route paths must match the spec exactly, including
  `/contact-me-server-form` (do not "clean up" the name).
- At least two projects must be reachable via `/projects/[slug]`, driven by
  `slug` values in `data/projects.json`.
- Form submissions must persist as `ContactSubmission` rows (both
  `/api/contact` and `/api/contacts`); a rejected/failed submission must
  leave the table unchanged. Invalid input is rejected BEFORE any insert,
  so it consumes no id; a storage failure mid-insert can leave a sequence
  gap (Postgres sequences do not roll back) but ids are never reused.
- Concurrent writes are safe at the DATABASE level: unique indexes on
  `guestName`/`slug` plus whole-transaction retry (`withTransactionRetry`)
  and suffix-regeneration for slugs. Do not re-add file-level queues or
  remove the retry.
- Never commit `.env.local`, `.env`, or any real admin password. The
  scrypt hash in `.env.local` (host) / `.env` (compose) is the only
  credential artifact; rotate it by re-running `scripts/hash-password.mjs`.
- Blog writes (POST/PUT/DELETE on `/api/blogs*`) require valid Basic Auth
  or a session cookie and must leave the `BlogPost` table unchanged on
  failure; public pages and anonymous `GET /api/blogs` must never expose
  private posts and must never write.
- Read-only pages (`/`, `/about-me`, `/projects`, `/projects/[slug]`,
  `/blogs`, `/blogs/[slug]`, `/contact-me`, `/contact-me-server-form`,
  `/questions`, `/questions/[id]`) must never write to the database.
- Q&A guest identity: never put credential hashes or recovery codes in any
  API response; `canEdit`/`viewer` are computed server-side per request, and
  every owner PUT/DELETE re-verifies ownership (403 for others' content).
  A failed reclaim returns 401 with no `Set-Cookie`. `authorName` always
  comes from the owning `Guest` — never store or return a stale copy.
- Seed (`prisma/seed.js`) and import (`scripts/import-json-to-db.mjs`) are
  insert-if-absent and must never overwrite admin edits or merge guest
  identities; existing guest ids are accepted only with credential-hash
  overlap (unclear identity aborts the import); imports with missing
  referenced guests must FAIL, not stub.
- Expected errors return concise JSON error messages with correct status
  codes (`400` invalid input, `404` unknown slug, `500` storage failure) —
  never a raw stack trace in the response body.

## Next.js 16 gotchas (verified against bundled docs)

- `cacheComponents: true` is set in `next.config.mjs`. Our dynamic segments
  deliberately have **no `generateStaticParams`** (so image builds need no
  DB): all params access happens inside `<Suspense>` boundaries — the page
  bodies AND the layout's `NavBar` (`usePathname()`).
- `params` in pages/layouts/route handlers is a **Promise** — always
  `await params` (never read it synchronously).
- Unknown slugs 404 via a defensive `notFound()` in the page. Do NOT use
  `export const dynamicParams` — it is rejected when `cacheComponents` is on.
- Dev overlay "insights" (e.g. on `/projects/[slug]` navigation) are dev-only
  performance hints, not errors. Unknown slugs: hard 404 in dev; in
  production PPR streams a 200 shell that renders the not-found UI.
- `Date.now()` (or any time-dependent call, e.g. session expiry checks) is
  forbidden during the prerender pass under `cacheComponents`. In a
  Suspense-wrapped server component, call `await connection()` from
  `next/server` BEFORE the time-dependent logic (see `AdminContent` in
  `app/admin/blogs/page.js`) — this opts the component into dynamic
  rendering and the prerender error goes away.
- `data/*.json` must never be imported by app code — the only DB-era use
  is `scripts/import-json-to-db.mjs` (and they are dockerignored, so an
  image build with a stale static import would fail loudly).

## Conventions

- Path alias `@/*` → repo root (see `jsconfig.json`).
- `"use client"` only where interactivity is required; everything else stays a
  Server Component.
- Shared Tailwind style constants live in `components/ui.js` (green accent,
  glow hover on clickable cards, `focus-visible` rings); the light/OLED-dark
  dual theme is toggled by `ThemeToggle` (localStorage `theme`, dark default,
  inline no-flash script in `app/layout.js`).
- Keep page copy realistic — replace all `[Your Name]` / "Replace this…"
  placeholders before submission.

## Verification workflow

1. `npm.cmd run build` must succeed **without a database**.
2. `npm.cmd run lint` must pass.
3. `docker compose up -d db` + `npm.cmd run db:migrate`, then
   `npm.cmd run db:seed` + `npm.cmd run db:import-json` (both rerun-safe).
4. Run `node scripts/test-db-flows.mjs` and
   `node scripts/test-site-health.mjs` against a running server
   (`TEST_BASE` / `SITE_BASE` env), then walk `TEST-MATRIX.md` sections
   A–O in order.
5. After any fix, re-run the entire failed section, not just the row.
6. Before recording the demo, `npm.cmd run db:reset` (clean DB + seed),
   `db:import-json`, then re-run sections D, E, G, H, I, J, K and L
   end-to-end. Verify container durability once per session:
   `docker compose down` → `up -d` keeps all records.

<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->
