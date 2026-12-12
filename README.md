# ISBA 2438 — Assignment 2 Portfolio

A personal portfolio website for Krishi Konindala built with Next.js (App
Router), React, and Tailwind CSS. Part 1 covers the static pages and
dynamically routed project pages; **Part 2 adds an API-backed contact form
and full blog management** — a protected admin panel with full post CRUD,
plus a public blog that renders posts with dynamic per-post routes.
**Part 3 (this branch) moves all records into PostgreSQL** via Prisma and
Docker Compose — see "Database & Docker" below.

## Fresh setup (clean checkout)

Prerequisites: **Node.js 20.9 or newer** (enforced via `engines` in
`package.json`; developed on Node 26), npm, and **Docker Desktop**
(`docker compose version` works). On Windows PowerShell use `npm.cmd` /
`npx.cmd` (plain `npm` can be blocked by the execution policy).

### Path A — Docker Compose (database + app in one step)

```powershell
git clone https://github.com/krishi-k19/assignment-two.git
cd assignment-two

# 1. Environment (single source of credentials for db + app)
Copy-Item .env.example .env
#    edit .env: POSTGRES_USER, POSTGRES_PASSWORD, POSTGRES_DB,
#               ADMIN_USERNAME, ADMIN_PASSWORD_HASH
#    generate the hash: node scripts/hash-password.mjs "<your-password>"

# 2. Build + start (the app container applies migrations automatically)
$env:APP_PORT = "34567"          # any free host port (default 3000)
docker compose up -d --build

# 3. Demo content (idempotent — rerun-safe)
npm.cmd install
npx.cmd prisma generate          # only needed if npm blocked postinstall
npm.cmd run db:seed              # demo rows (ids 9000+)
npm.cmd run db:import-json       # real data from data/*.json (optional)
```

Open `http://localhost:34567` — data lives in the named volume `pgdata`
and survives `docker compose down` + `up`.

### Path B — host-side development

```powershell
git clone https://github.com/krishi-k19/assignment-two.git
cd assignment-two

npm.cmd install                  # postinstall runs prisma generate
npx.cmd prisma generate          # only if npm warned about blocked scripts

Copy-Item .env.example .env      # then edit: Postgres + admin credentials
npm.cmd run db:up                # start Postgres (127.0.0.1:5432)
npm.cmd run db:migrate           # apply checked-in migrations
npm.cmd run db:seed              # demo rows (optional)
npm.cmd run db:import-json       # real data (optional)
npm.cmd run dev                  # → http://localhost:3000
```

`.env.local` (git-ignored) overrides `.env` for host-side commands —
see [Admin setup](#admin-setup) below for the credential file details.

## Try it: ask, answer, and see the saved rows

1. **Post a question** — open `http://localhost:<port>/questions`, write a
   title + details, click **Post question**. The question appears at the
   top of the list under a server-assigned guest name, and a **recovery
   code notice** appears — save it: it is the only way to reclaim this
   identity in another browser. A draft autosaves to localStorage while
   you type; text typed while posting is never wiped.
2. **Answer it** — open your question from the list (or use another
   browser for a second visitor identity), write an answer under **Your
   answer**, click **Post answer**. The answer shows under the question
   with its own author name.
3. **See the saved results:**
   - UI: your edit/delete buttons appear only on YOUR question/answers
     (ownership is checked server-side per request, not in the client).
   - API: `curl http://localhost:<port>/api/questions` (list) and
     `/api/questions/<id>` (detail with answers) return the exact rows.
   - Database:

     ```powershell
     'SELECT "id", "title", "topic", "createdAt" FROM "Question" ORDER BY "id" DESC LIMIT 5;' |
       docker compose exec -T db psql -U <POSTGRES_USER> -d assignment_two
     'SELECT a."id", a."details", g."guestName" AS author
        FROM "Answer" a JOIN "Guest" g ON g."ownerId" = a."ownerId"
        ORDER BY a."id" DESC;' |
       docker compose exec -T db psql -U <POSTGRES_USER> -d assignment_two
     ```

     The SQL is piped to psql's stdin (`-T` turns off the TTY so the pipe
     works), which keeps the quotes out of shell argument parsing — the
     same command runs on Windows PowerShell 5.1 and PowerShell 7+. Column
     names are the Prisma schema field names (camelCase — Postgres folds
     unquoted identifiers to lowercase, so they must be double-quoted).
     Author names are never stored on questions/answers — every read
     joins the owning `Guest` row, so the name always matches the owner.

## Local setup (details)

`npm install`/`npm ci` runs `prisma generate` via postinstall. On npm
versions that block install scripts (npm warns about "install scripts not
yet covered by allowScripts"), run the generation once manually:

```powershell
npx.cmd prisma generate   # required before build/dev if postinstall was skipped
```


Production mode:

```powershell
npm.cmd run build      # compile + prerender
npm.cmd run start      # serve the production build on http://localhost:3000
npm.cmd run lint       # ESLint (passes with 0 errors)
```

## Admin setup

Blog administration is protected by credentials stored in `.env.local`
(git-ignored — never commit it). The password is stored only as a
**scrypt hash**.

1. Generate a hash (prints an `ADMIN_PASSWORD_HASH=...` line):

   ```powershell
   node scripts/hash-password.mjs
   # or: node scripts/hash-password.mjs "<your-password>"
   ```

2. Create `.env.local` in the project root:

   ```text
   ADMIN_USERNAME=<your-admin-username>
   ADMIN_PASSWORD_HASH=<paste-the-full-scrypt-line-from-step-1>
   ```

3. Restart the server, open [`/admin/blogs`](app/admin/blogs/page.js), click
   **Sign in**, and log in at `/admin/login`. Signing in sets an
   HttpOnly, HMAC-signed session cookie (7-day expiry). The original
   username/password verification stays available for `curl` via HTTP Basic
   Auth on every write endpoint.

## Database & Docker (Assignment 3)

PostgreSQL runs via Docker Compose alongside the app container. All
persistent data lives in the database; the JSON files in `data/` become a
one-time import source and are **never baked into the image** (see
[.dockerignore](.dockerignore)).

### One-time environment setup

1. Install Docker Desktop and make sure `docker compose version` works.
2. Copy the example env file and fill it in:

   ```powershell
   Copy-Item .env.example .env   # then edit: Postgres password, admin login
   ```

   `.env` is git-ignored and is the **single source of credentials**: docker
   compose interpolates the `POSTGRES_*`/`ADMIN_*` variables, the app
   container receives `DATABASE_URL` (host `db`) and the admin settings
   injected by compose, and host-side commands (`npm.cmd run dev`, Prisma
   CLI) read the same file with the `localhost` `DATABASE_URL`. Keep
   `.env.local` only if you want host-specific overrides — it wins over
   `.env`.
3. Never commit `.env`, real passwords, or `data/guests.json`.

### Daily commands

| Command | What it does |
|---|---|
| `npm.cmd run db:up` | Start just the database (for host-side dev) |
| `npm.cmd run db:down` | Stop the database (volume is kept) |
| `npm.cmd run db:migrate` | Apply the checked-in migrations (`prisma migrate deploy`) |
| `npm.cmd run db:migrate:dev` | Create a new migration while developing |
| `npm.cmd run db:seed` | Insert the idempotent **demo** examples (`prisma/seed.js`) |
| `npm.cmd run db:import-json` | Import the **real** data from `data/*.json` (insert-if-absent, preserves ids + ownership) |
| `npm.cmd run db:import-json -- --dry-run` | Preview the import without writing |
| `npm.cmd run db:reset` | **Destructive** — prompts, then drops all data and replays migrations + seed |
| `docker compose up --build` | Start db **and** app container together (migrations apply automatically) |
| `docker compose down` | Stop both (volume is kept) |
| `docker compose down -v` | **Destroys all database data** |

### Data safety rules

- The app container reaches Postgres as host `db` over the compose network;
  `5432` is published to `127.0.0.1` only.
- Records survive `docker compose down` + `up` (named volume `pgdata`);
  only `down -v` or the later `npm run db:reset` (interactive warning +
  explicit confirmation) deletes them.
- Seed (`prisma db seed`) and the real-data importer (`npm run
  db:import-json`) are **insert-if-absent**: reruns skip existing rows, so
  admin edits are never overwritten, and both preserve guest `ownerId`s so
  Q&A ownership cannot be mixed. Identity is verified before anything is
  imported: a guest id that already exists must share a credential hash
  with the import (matching names prove nothing) — if it does not, the
  import aborts rather than handing posts to a stranger. A question id
  that already exists with different content is kept (admin edits win) and
  its new answers are not attached; a slug or guest name already taken by
  a different row is skipped or renamed with a warning, never merged.
  Seed examples are self-contained demo content with ids in the
  9000+ range — separate from real imports by construction.
- Private JSON reaches the importer without image layers seeing it: copy
  `data/` into the running container as a temp dir and import from there:

  ```powershell
  docker compose cp data/. app:/tmp/json-import
  docker compose exec -e IMPORT_DIR=/tmp/json-import app npm run db:import-json
  ```

  The importer reads `IMPORT_DIR` (defaults to `./data` on the host) and
  the image itself never contains guest hashes or submissions.

## Pages and routes

Public pages read through the **same public APIs** the clients use —
`/projects` and `/projects/[slug]` via `GET /api/projects`, `/blogs` and
`/blogs/[slug]` via `GET /api/blogs`, `/questions` and `/questions/[id]`
via `GET /api/questions` / `GET /api/questions/[id]` — instead of a
second, page-only data path. Safety properties are preserved by
construction: the server components relay only the visitor's own
`qa_guest` cookie (so `canEdit` stays a server-computed ownership check
per request) and never the admin session cookie (so private blog posts
can never leak onto the public pages; admins manage them in
`/admin/blogs`).

| Route | What visitors see |
|---|---|
| `/` | Home — hero, intro, CTA buttons to Projects and Contact ([app/page.js](app/page.js)) |
| `/about-me` | Bio, skills, experience ([app/about-me/page.js](app/about-me/page.js)) |
| `/projects` | Cards for every project in the database ([app/projects/page.js](app/projects/page.js)) |
| `/projects/[slug]` | Project detail; e.g. `/projects/product-inventory-cli`, `/projects/vulrank`, `/projects/cyclone-cnn` ([app/projects/%5Bslug%5D/page.js](app/projects/%5Bslug%5D/page.js)) |
| `/contact-me` | Contact form that posts to `/api/contacts` ([app/contact-me/page.js](app/contact-me/page.js)) |
| `/contact-me-server-form` | Original graded contact form that posts to `/api/contact` ([app/contact-me-server-form/page.js](app/contact-me-server-form/page.js)) |
| `/blogs` | Public list of published posts ([app/blogs/page.js](app/blogs/page.js)) |
| `/blogs/[slug]` | Blog post detail; e.g. `/blogs/from-computer-science-to-business-analytics`, `/blogs/what-building-vulrank-taught-me` ([app/blogs/%5Bslug%5D/page.js](app/blogs/%5Bslug%5D/page.js)) |
| `/questions` | Community Q&A: ask form, topic filter, question cards ([app/questions/page.js](app/questions/page.js)) |
| `/questions/[id]` | Question detail with answers, owner edit/delete, answer form ([app/questions/%5Bid%5D/page.js](app/questions/%5Bid%5D/page.js)) |
| `/admin/blogs` | Protected blog manager (list, create, edit, delete, publish/private) ([app/admin/blogs/page.js](app/admin/blogs/page.js)) |
| `/admin/login` | Admin sign-in form ([app/admin/login/page.js](app/admin/login/page.js)) |

Unknown slugs: a project or blog slug that does not exist (or a blog post
marked private) renders the branded not-found page — a hard `404` in dev;
the production build streams a `200` shell whose content is the not-found
UI (Next.js partial prerendering behavior under `cacheComponents`).

## Contact flow

- `/contact-me` renders the shared [`ContactForm`](components/ContactForm.jsx)
  with `endpoint="/api/contacts"`.
- `/contact-me-server-form` renders the same component with the default
  `endpoint="/api/contact"`.
- Both routes delegate to one handler ([lib/contactRoute.js](lib/contactRoute.js))
  and insert into the **same `ContactSubmission` table**, with ids assigned
  by the Postgres sequence. Invalid input is rejected before any insert and
  never touches the sequence; a storage failure mid-insert can leave a
  gap (Postgres sequences do not roll back), but ids are never reused.
- Validation ([lib/contactStore.js](lib/contactStore.js)), currently
  implemented:
  - **Name / message** — must be strings; rejected only when blank after
    trimming (`"Name is required."` / `"Message is required."`). No minimum
    or maximum length.
  - **Email** — rejected unless it has exactly one `@`, a nonempty local
    part, a domain of at least two nonempty dot-separated labels, and no
    whitespace anywhere. Padded addresses (`"  a@b.com  "`), internal
    spaces, tabs, one-label domains, and double `@`s are all rejected —
    the value is never trimmed into acceptance.
  - Non-string values (`{"name": {...}}`) return a 400 field error instead
    of being coerced.
- Field errors return `400 { "errors": { field: message } }` and render
  inline under each input; a valid submit returns `201` and shows the
  success panel. A rejected or failed request leaves the table unchanged
  (no row — invalid input never reaches the database; verified by row
  counts in `test-db-flows.mjs`).
- Concurrent submissions are safe at the database level: Postgres sequences
  hand out unique ids atomically.

## Blog flow

- The admin panel ([components/BlogAdmin.jsx](components/BlogAdmin.jsx)) is
  a client component that talks to the API:
  `POST /api/blogs` (create), `PUT /api/blogs/[id]` (edit / visibility),
  `DELETE /api/blogs/[id]` (remove), `GET /api/blogs` (list).
- Every write requires auth (session cookie or Basic Auth); unauthenticated
  writes get `401` and leave the `BlogPost` table unchanged.
- Validation ([lib/blogStore.js](lib/blogStore.js)): `title` and `content`
  are required strings; `slug`, `excerpt`, and `tags` are optional
  (tags must be an array of strings, max 10); `isPublic` must be a boolean
  (or `"true"`/`"false"`), defaulting to public. Invalid input returns
  `400` field errors and inserts nothing.
- **Slugs** are generated from the title (lowercase, hyphenated, trimmed to
  80 chars) and de-duplicated with a numeric suffix — creating a second
  "Runtime Rendered Post" yields `runtime-rendered-post-2`. The `slug`
  column has a unique index; concurrent same-slug creates retry with the
  next suffix, so duplicates are impossible. A slug only changes if you
  explicitly edit it.
- Each post is stored in the `BlogPost` table as `{ id, slug, title,
  excerpt, content, tags, isPublic, createdAt, updatedAt }`.
- **Visibility**: anonymous `GET /api/blogs` returns only `isPublic: true`
  posts (newest first); an authorized request returns all. `/blogs` renders
  cards from the public list, and `/blogs/[slug]` streams the post's
  content — private and unknown slugs serve the not-found UI. Posts created
  at runtime are picked up by the dynamic route without a rebuild (slugs
  resolve on demand; the image build needs no database).

## Verification and development notes

- [`TEST-MATRIX.md`](TEST-MATRIX.md) — full QA acceptance matrix
  (sections A–P) covering every page, the API contracts, auth, guest
  ownership, the database/container lifecycle, with expected statuses.
- Automated suites: `scripts/test-db-flows.mjs` (row-count invariants,
  concurrency, ownership, cascade, reclaim) and
  `scripts/test-site-health.mjs` (routes, theme, contact sends, recovery
  flow) — run against a server on any free port via `TEST_BASE`/`SITE_BASE`.
- [`PROMPT-LOG.md`](PROMPT-LOG.md) — chronological log of the prompts used
  to build the project.
- [`AGENTS.md`](AGENTS.md) — architecture notes and hard constraints for
  coding agents (Prisma singleton, transaction retry, `cacheComponents`
  gotchas, secret handling).

Manual smoke checklist (run after `db:reset` + `db:import-json`):

1. **Valid contact submission** — fill Name, clean email
   (`ada@example.com`), and Message `Hi` on `/contact-me` → success panel
   shows; a row lands in `ContactSubmission`.
2. **Invalid contact submission** — submit a padded email
   (`"  ada@example.com  "`) or a blank name/message → red inline field
   error, **no** row added and no id consumed.
3. **Publish and open a post** — in `/admin/blogs`, create a post (slug
   auto-generated), then open `/blogs/<slug>` — the post renders without a
   rebuild; the post also appears in the `/blogs` list.
4. **Private post** — toggle a post to private via the admin panel → it
   disappears from `/blogs` and its slug serves the not-found page.
5. **Unknown slug** — visit `/blogs/does-not-exist` or
   `/projects/does-not-exist` → branded "Page not found" page, no crash.
6. **Durability** — `docker compose down` then `up -d` → every record is
   still there (named volume `pgdata`).

## License

Released under the [MIT License](LICENSE) — © 2026 Krishi Konindala.
