# TEST-MATRIX.md — QA acceptance matrix for the portfolio

Every row must pass before submission. Run against a server on
http://localhost:3000 (`npm.cmd run dev`, or `npm.cmd run start` after
`npm.cmd run build`). Expected HTTP status in the **Status** column.

**Data layer (Assignment 3):** all records live in PostgreSQL
(`docker compose up -d db`). "Untouched" checks are now **DB row-count
checks**, not file hashes. `data/*.json` are a read-only import source —
the app never reads or writes them at runtime.

Automated suites (run against a server on a free port):

```powershell
$env:TEST_BASE = "http://localhost:<port>"; node scripts\test-db-flows.mjs     # sections D–E, G–H (API), J–K, M–N invariants
$env:SITE_BASE = "http://localhost:<port>"; node scripts\test-site-health.mjs  # routes, contact sends, recovery flow
```

## A. Landing page `/`

| # | Case | Action | Expected | Status |
|---|---|---|---|---|
| A1 | Page loads | open `/` | 200; hero heading with name, short intro | 200 |
| A2 | Nav complete | inspect header on `/` | links to Home, About Me, My Projects, Contact | 200 |
| A3 | CTAs | click both hero buttons | land on `/projects` and `/contact-me` | 200 |
| A4 | Static render | `npm.cmd run build` output | `/` prerendered (static), no server marker | 200 |

## B. About Me `/about-me`

| # | Case | Action | Expected | Status |
|---|---|---|---|---|
| B1 | Page loads | open `/about-me` | 200; `h1` "About Me"; bio, skills, experience filled in | 200 |
| B2 | Own metadata | check browser tab | title is "About Me" | 200 |
| B3 | Read-only | GET-only browsing | no DB rows created (contact/blog/qa counts unchanged) | 200 |

## C. Projects `/projects` + `/projects/[slug]`

| # | Case | Action | Expected | Status |
|---|---|---|---|---|
| C1 | Listing | open `/projects` | card for every DB project (imported + seed) | 200 |
| C2–C4 | Card links + detail | click through each card | `/projects/<slug>` renders title, tagline, description, tech, repo/demo, back link | 200 |
| C5 | Unknown slug | open `/projects/does-not-exist` | branded not-found page, no crash. 404 in dev; production PPR streams a 200 shell with the not-found UI | 404/200 |
| C6 | Data-driven add | create a project via admin/API (no rebuild) | third card appears; `/projects/<new-slug>` renders on demand | 200 |
| C7 | On-demand slugs | check build output | no `generateStaticParams`: slugs resolve at request time inside Suspense; `next build` succeeds with the DB **stopped** | — |
| C8 | Read-only | browse `/projects` + detail | no DB writes | 200 |

## D. Contact form `/contact-me-server-form`

| # | Case | Action | Expected | Status |
|---|---|---|---|---|
| D1 | Page loads | open `/contact-me-server-form` | 200; form with Name, Email, Message | 200 |
| D2 | Required fields | submit empty form | browser blocks; no request sent | — |
| D3 | Happy path | submit valid message | success message; row in `ContactSubmission` | 201 |
| D4 | Repeat submit | submit again | second success; +1 row each time (autoincrement ids) | 201 |
| D5 | Server validation | submit invalid email | inline field error from server | 400 |
| D6 | Network resilience | stop server, submit | friendly "Network error" message, no crash | — |

## E. API `POST /api/contact` (+ `/api/contacts`) — automated by `test-db-flows.mjs`

| # | Case | Expected | Status |
|---|---|---|---|
| E1–E3 | Valid submissions | 201 `{"ok":true,"id":N}`; row in `ContactSubmission`; ids monotonic (sequence-based, never reused after failures) | 201 |
| E4, E6–E8 | Invalid input (missing name / blank message / multiple errors / malformed JSON) | 400 per-field `errors`; **DB row count unchanged** (rejected writes insert nothing) | 400 |
| E5 | Email edge cases | nonempty local + ≥2 nonempty domain labels + no whitespace accepted; everything else 400 | 201/400 |
| E9 | No id reuse | after rejected attempts (invalid input), next id = sequence next — invalid input never reaches the DB; a failed transaction may leave a sequence gap (Postgres) but ids are never reused | 201 |
| E11–E12 | Trimming | stored values trimmed; no length rules beyond blank-after-trim | 201 |
| E13 | Concurrency | 25 parallel valid POSTs | all 201; 25 rows; unique ids; no lost updates (Postgres ACID) |

## F. Cross-cutting

| # | Case | Expected | Pass |
|---|---|---|---|
| F1–F2 | Build + lint | both exit 0; build needs **no database** | ☐ |
| F3 | Route spec | all assignment routes exist with exact names | ☐ |
| F4 | Per-page titles | tab titles track DB content (runtime `generateMetadata`) | ☐ |
| F5 | 404 page | `/no-such-page` renders not-found | 404 |
| F6 | JS only | no `.ts`/`.tsx` sources | ☐ |
| F7–F8 | Dark mode + mobile | readable, no horizontal scroll | ☐ |
| F9 | Storage | records in PostgreSQL tables (`"Guest"`, `"Question"`, `"Answer"`, `"ContactSubmission"`, `"BlogPost"`, `"Project"`) | ☐ |

## G. `/contact-me` + `POST /api/contacts` — automated by `test-db-flows.mjs`

Same contract as section E; both endpoints write the same table. Concurrency row: parallel POSTs all 201 with unique ids.

## H. Basic Auth + `/api/blogs` CRUD — automated by `test-db-flows.mjs`

| # | Case | Expected | Status |
|---|---|---|---|
| H1 | Anon list | public posts only, newest first | 200 |
| H2–H3 | Write requires auth | 401 + `WWW-Authenticate`; DB untouched | 401 |
| H4–H6 | Create + auto slug + dedupe | 201; slug from title; concurrent same-slug posts all succeed with distinct `-2`, `-3`… slugs (unique index + retry) | 201 |
| H7, H15–H17 | Validation | 400 + DB row count unchanged | 400 |
| H8–H9 | Auth list + edit | private posts visible to admin only; PUT updates `updatedAt` | 200 |
| H10–H12 | Unknown/bad id + delete | 404 / 400 / 200-then-404 | 200/404/400 |
| H13–H13d | Challenge + login + session cookie | 401/302; login sets `admin_session`; cookie authorizes API + pages | 200/401 |
| H14 | isPublic coercion | string `"false"` → private (never truthy) | 201 |

## I. Admin `/admin/blogs` + public `/blogs` + `/blogs/[slug]`

| # | Case | Expected | Status |
|---|---|---|---|
| I1–I3 | Gate + signed in + create | sign-in panel; admin list; created post appears instantly | 200/201 |
| I4–I5 | Blog list + post page | public posts only; detail renders | 200 |
| I6 | Runtime routing | new post reachable at `/blogs/<slug>` without rebuild | 200 |
| I7 | Private hidden | private post: absent from list; slug serves not-found UI | 200/404 |
| I8 | Unknown slug | branded not-found, no crash | 404/200 |
| I9–I10 | Nav + read-only public pages | links correct; no DB writes while browsing | 200 |

## J. Community Q&A `/questions` + `/questions/[id]` — automated by `test-db-flows.mjs`

| # | Case | Expected | Status |
|---|---|---|---|
| J1–J2 | Listing + list API | 200; seeded questions with curator author (joined from `Guest`) | 200 |
| J3–J4 | Detail page + API | 200; nested `answers` with per-answer `authorName` | 200 |
| J5–J6 | Unknown id (page + API) | not-found UI / 404 JSON | 404/200 |
| J7 | Read-only | no DB writes from GET endpoints or public pages | 200 |

## K. Guest identity & ownership — automated by `test-db-flows.mjs`

| # | Case | Expected | Status |
|---|---|---|---|
| K1 | First post | 201; `Set-Cookie: qa_guest`; recovery code shown once; guest row created (`Guest.ownerId` autoincrement) | 201 |
| K2 | Ownership UI | Edit/Delete only on own posts | 200 |
| K3 | No identity | 401; DB unchanged | 401 |
| K4 | Invalid post | 400; **no guest row burned** (transaction rollback) | 400 |
| K5–K6 | Reclaim accept/reject | 200 + fresh cookie mapping to the same `ownerId` / 401 + no cookie | 200/401 |
| K7 | Concurrent first-posts | N parallel first posts: all 201, N guests, all names/ownerIds distinct (whole-transaction retry on name races) | 201 |

## L. Q&A admin moderation `/admin/questions`

| # | Case | Expected | Status |
|---|---|---|---|
| L1–L2 | Gate + admin view | sign-in prompt; full moderation list | 200 |
| L3–L4 | Admin edit + delete answer | change persists; rows consistent | 200 |
| L5 | Cascade delete | deleting a question cascades its answers (`ON DELETE CASCADE` — verify `Answer` count drops) | 200 |
| L6 | Guest delete guard | DB-level: deleting a `Guest` who owns questions/answers is refused (`ON DELETE RESTRICT`) | — |

## M. Contact admin `/admin/contacts` + `/api/contacts` CRUD

| # | Case | Expected | Status |
|---|---|---|---|
| M1 | API gate | anonymous GET → 401 + `WWW-Authenticate` | 401 |
| M2–M4 | List + edit + delete | newest-first list; edit stamps `updatedAt`; delete removes the row | 200 |
| M5 | Creation path | only the public form creates rows | 201 |

## N. Project admin `/admin/projects` + `/api/projects` CRUD — automated by `test-db-flows.mjs`

| # | Case | Expected | Status |
|---|---|---|---|
| N1 | Public API | 200; all projects with numeric ids | 200 |
| N2 | Anon gate | 401; DB untouched | 401 |
| N3–N4 | Create + slug dedupe | 201; detail renders with no rebuild; duplicate slugs suffixed | 201 |
| N5 | Validation | 400; DB row count unchanged | 400 |
| N6–N8 | Edit + delete + unknown slug | 200 / 200 / not-found UI | 200/404 |
| N9 | Sequence hygiene | after imports with explicit ids, next autoincrement id > max imported id (no PK collisions) | 201 |

## O. Design system & cross-cutting

| # | Case | Expected | Status |
|---|---|---|---|
| O1–O3 | Theme + responsive + accent | theme persists (no flash); hamburger nav; green accent + glow + rings | 200 |
| O4 | Drafts | autosave/restore/discard in ask/answer forms | 200 |
| O5 | Admin nav | cross-links on all four admin pages | 200 |
| O6 | Hygiene | lint + build clean | ☐ |

## P. Database & containers (new for Assignment 3)

| # | Case | Action | Expected | Status |
|---|---|---|---|---|
| P1 | Fresh migration | `docker compose up -d db` then `npm.cmd run db:migrate` | checked-in `20261208000000_init` applies; schema matches `prisma/schema.prisma` | 0 |
| P2 | Demo seed | `npm.cmd run db:seed` | demo rows (ids 9000+) inserted; **rerun skips everything** (insert-if-absent) | 0 |
| P3 | Real import | `npm.cmd run db:import-json` | `data/*.json` imported preserving ids + guest `ownerId`s; **rerun skips everything**; name taken by another guest → import renamed, never merged | 0 |
| P3b | Guest id conflict | import where a guest id already exists but shares **no credential hash** (even with the same name) | import ABORTS loudly ("identity unclear") — no posts handed to a stranger; DB unchanged | 1 |
| P3c | Question id conflict | import where a question id already exists with **different content** (even with the same title) | question kept (admin edits win); its new answers are **NOT attached** (warning); DB unchanged | 0 |
| P3d | DB-only owner | qa.json row owned by a guest that exists in the DB but is **absent from the import** | import ABORTS — ownership cannot be proven without the guest's recovery credentials; DB unchanged | 1 |
| P4 | Missing guest | qa.json row referencing a guest absent from guests.json | import FAILS loudly (except curator `ownerId 0`) — no fabricated ownership | 1 |
| P5 | Reset guard | `npm.cmd run db:reset` | destructive warning; requires typing `RESET`; refuses non-TTY without `--yes` | — |
| P6 | Image build | `docker compose up -d --build` | image builds without a running DB; app container runs `migrate deploy` then serves | 200 |
| P7 | Container flows | POST contact / GET projects + open `/projects`, `/blogs`, `/questions` through the app container | pages render DB data (no self-fetch over HTTP); rows land in the same DB; container admin accepts the `.env` credentials | 200/201 |
| P8 | Restart persistence | `docker compose restart db`, and full `down` → `up -d` | records survive both (named volume `pgdata`); app shows transient errors only during the restart window | 200 |
| P9 | Container import | `docker compose cp data/. app:/tmp/json-import` + `exec -e IMPORT_DIR=… app npm run db:import-json` | import runs inside the container; image itself never contains the JSON | 0 |
| P10 | Build without DB | `npm.cmd run build` with the db container stopped | succeeds (no `generateStaticParams`, Suspense boundaries for on-demand params) | 0 |

## Verification workflow

1. `docker compose up -d db` → `npm.cmd run db:migrate` → seed/import as
   needed → `npm.cmd run dev` (or `build` + `start`).
2. Run `scripts/test-db-flows.mjs` + `scripts/test-site-health.mjs`
   against the server (they automate sections D–H, J–K, M–N, P's API
   invariants), then walk the remaining sections by hand.
3. Any failed row → fix → re-run the **entire** section.
4. Before recording the demo, start from a clean database:
   `npm.cmd run db:reset` (drops everything, replays migrations + seed),
   then `npm.cmd run db:import-json` for the real content, and re-run
   sections D–E, G–I, J–L end-to-end.
