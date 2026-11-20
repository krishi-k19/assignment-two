# TEST-MATRIX.md â€” QA acceptance matrix for the portfolio

Every row must pass before submission. Run against a server on
http://localhost:3000 (`npm.cmd run dev`, or `npm.cmd run start` after
`npm.cmd run build`). Expected HTTP status in the **Status** column.

Legend for File columns (`data/contact-submissions.json`,
`data/blog-posts.json`): **â€“** untouched Â· **âœŽ** created/modified Â· **â†¯**
must remain byte-identical after the request.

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
| B1 | Page loads | open `/about-me` | 200; `h1` "About Me"; bio, skills, experience sections filled in (no placeholder text left) | 200 |
| B2 | Own metadata | check browser tab | title is "About Me", not "My Portfolio" | 200 |
| B3 | Read-only | snapshot `data/` before/after | no files created or modified | 200 |

## C. Projects `/projects` + `/projects/[slug]`

| # | Case | Action | Expected | Status |
|---|---|---|---|---|
| C1 | Listing | open `/projects` | card for every entry in `data/projects.json` (title, tagline, tech chips) | 200 |
| C2 | Card links | click each card | lands on `/projects/student-grade-tracker` and `/projects/personal-budget-planner` | 200 |
| C3 | Detail page | open `/projects/student-grade-tracker` | title, tagline, description, tech, repo/demo links, "Back to all projects" link | 200 |
| C4 | Second detail | open `/projects/personal-budget-planner` | same fields, different content (data-driven, not copied markup) | 200 |
| C5 | Unknown slug | open `/projects/does-not-exist` | branded "Page not found" page, no crash. Status: 404 in dev; in production PPR streams a 200 shell with the not-found UI (platform behavior under `cacheComponents`) | 404/200 |
| C6 | Data-driven add | append a third object with unique `slug` to `projects.json` (dev server) | third card appears; `/projects/<new-slug>` renders | 200 |
| C7 | Prerendered | `npm.cmd run build` output | `[â€¦/projects/[slug]]` prerenders both (all) slugs via `generateStaticParams` | 200 |
| C8 | Read-only | snapshot `data/contact-submissions.json` before/after browsing | byte-identical (â†¯) | 200 |

## D. Contact form `/contact-me-server-form`

| # | Case | Action | Expected | Status |
|---|---|---|---|---|
| D1 | Page loads | open `/contact-me-server-form` | 200; form with Name, Email, Message fields and submit button | 200 |
| D2 | Required fields | submit empty form | browser blocks (required attrs); no request sent | â€” |
| D3 | Happy path | submit name + valid email + message â‰¥ 10 chars | success message shown; form clears | 201 |
| D4 | Repeat submit | submit again (D3) | second success; two records on disk | 201 |
| D5 | Server validation shown | submit with invalid email | inline field error from server; name/message no longer have length rules (only blank-after-trim rejects) | 400 |
| D6 | Network resilience | stop server, submit | friendly "Network error" message, no crash | â€” |

## E. API `POST /api/contact` + JSON persistence

Setup: put request bodies in temp files (inline JSON with spaces is mangled
by PowerShell 5.1):

```powershell
$body = "$env:TEMP\body.json"
Set-Content "$env:TEMP\body-valid.json" '{"name":"Ada Lovelace","email":"ada@example.com","message":"Hello, I love your portfolio!"}' -Encoding ascii
Set-Content "$env:TEMP\body-invalid.json" '{"name":"Bad","email":"nope","message":"hi"}' -Encoding ascii
Set-Content "$env:TEMP\body-malformed.json" '{oops' -Encoding ascii
```

Each row: replace `@BODYFILE` with the file above. Verify file integrity by
comparing `Get-FileHash data\contact-submissions.json` before/after failed
rows.

| # | Case | Action (curl.exe, PowerShell-safe single quotes) | Expected | Status |
|---|---|---|---|---|
| E1 | Valid submission | `curl.exe -s -i -X POST http://localhost:3000/api/contact -H "Content-Type: application/json" -d "@body-valid.json"` | body `{"ok":true,"id":1}`; file gets the record | 201 |
| E2 | Record shape | inspect `data/contact-submissions.json` | array with `{id, name, email, message, submittedAt}`; `submittedAt` ISO-8601 UTC; strings trimmed | 201 |
| E3 | Monotonic ids | repeat E1 | next record `id: 2` | 201 |
| E4 | Missing name | body file with `name` omitted | `errors.name` "Name is required."; nothing else leaks | 400 |
| E5 | Email rules | body file with each of: `a@b.c`, `.a@b.com`, `a.@b.com`, `a..b@c.com`, `a@-b.com`, `a@b.123` | all ACCEPTED (exactly one `@`, nonempty local, â‰¥2 nonempty domain labels, no whitespace) | 201 |
| E5b | Email rejections | body file with each of: `a@b` (one label), `a@b..c` + `a@b.c.` (empty label), `not-an-email` (no `@`), `a@b@c.com` (two `@`), `a b@c.com` / `a@b c.com` (internal whitespace), `"  ada@example.com  "` / trailing tab (padding) | `errors.email` for every variant; file byte-identical (â†¯) | 400 |
| E6 | Blank message | body with whitespace-only message | `errors.message` "Message is required."; file byte-identical (â†¯) | 400 |
| E7 | Multiple errors | body file with blank name + invalid email + blank message | `errors.name`, `errors.email`, and `errors.message` all present | 400 |
| E8 | Malformed JSON | `@body-malformed.json` | concise JSON error; file byte-identical (â†¯) | 400 |
| E9 | No id reuse | E1â€“E4 mix â†’ valid submit | id = max existing + 1 (never re-uses a failed attempt's id) | 201 |
| E10 | Wrong method | `curl.exe -i http://localhost:3000/api/contact` | 405, no file change (â†¯) | 405 |
| E11 | Whitespace trim | `"name":"  Ada  "` | stored as `"Ada"` | 201 |
| E12 | Length rules removed | name/message of any length (only blank-after-trim rejects) | accepted; stored as submitted (trimmed) | 201 |
| E13 | Concurrent submissions | fire 25 simultaneous valid POSTs (node `Promise.all` script) | every request 201; file has 25 records with unique contiguous ids 1â€“25; no lost updates | 201 |

## F. Cross-cutting

| # | Case | Action | Expected | Pass |
|---|---|---|---|---|
| F1 | Build | `npm.cmd run build` | exit 0, no type/lint errors | â˜ |
| F2 | Lint | `npm.cmd run lint` | exit 0 | â˜ |
| F3 | Route spec | `glob` `app/**/page.js` | `/`, `/about-me`, `/contact-me-server-form`, `/contact-me`, `/projects`, `/projects/[slug]`, `/blogs`, `/blogs/[slug]`, `/admin/blogs` all exist with exact names | â˜ |
| F4 | Per-page titles | visit each page | tab title matches page (metadata per route) | â˜ |
| F5 | 404 page | open `/no-such-page` | not-found page renders | 404 |
| F6 | JS only | search repo for `.ts`/`.tsx` sources | none (jsconfig.json, .js/.jsx only) | â˜ |
| F7 | Dark mode | toggle OS appearance | layout stays readable (uses `dark:` variants) | â˜ |
| F8 | Mobile | 375px viewport | nav and pages usable, no horizontal scroll | â˜ |
| F9 | Submissions format | open `data/contact-submissions.json` | valid JSON array, pretty-printed | â˜ |

## G. Contact Me `/contact-me` + `POST /api/contacts` (reuses `/api/contact` plumbing)

| # | Case | Action | Expected | Status |
|---|---|---|---|---|
| G1 | Page loads | open `/contact-me` | 200; form with Name, Email, Message fields and submit button | 200 |
| G2 | Valid submission | `curl.exe -s -X POST http://localhost:3000/api/contacts -H "Content-Type: application/json" -d "@body-valid.json"` | body `{"ok":true,"id":N}`; record lands in `data/contact-submissions.json` â€” **the same file** as `/api/contact` | 201 |
| G3 | Shared monotonic ids | submit valid via `/api/contact` then via `/api/contacts` | ids continue max-existing + 1 across both endpoints | 201 |
| G4 | Server validation | `@body-invalid.json` to `/api/contacts` | `errors.email` + `errors.message`; file byte-identical (â†¯) | 400 |
| G5 | Malformed JSON | `@body-malformed.json` to `/api/contacts` | concise JSON error; file byte-identical (â†¯) | 400 |
| G6 | Wrong method | `curl.exe -i http://localhost:3000/api/contacts` | 405, no file change (â†¯) | 405 |
| G7 | Concurrency | 15 parallel valid POSTs to `/api/contacts` (node `Promise.all`) | every request 201; contiguous unique ids; no lost updates | 201 |
| G8 | Old route intact | re-run sections D and E | `/contact-me-server-form` + `/api/contact` behave exactly as before the refactor | 200/201/400 |
| G9 | Wrong types rejected | POST `{"name":{"a":1},"email":123,"message":true}` | 400 `must be a string` field errors (no silent coercion); file â†¯ | 400 |

## H. Basic Auth + `/api/blogs` (GET/POST) + `/api/blogs/[id]` (PUT/DELETE)

Setup: `.env.local` holds `ADMIN_USERNAME` and `ADMIN_PASSWORD_HASH`
(scrypt, generated by `scripts/hash-password.mjs`; never committed). All
authed curl rows use `-u admin:<password>`. Verify file integrity with
`Get-FileHash data\blog-posts.json` before/after failed rows.

| # | Case | Action | Expected | Status |
|---|---|---|---|---|
| H1 | Anon list = public only | `curl.exe http://localhost:3000/api/blogs` | 200 `{posts:[...]}`; only `isPublic:true`, newest first | 200 |
| H2 | Write requires auth | POST /api/blogs without creds | 401 JSON error + `WWW-Authenticate: Basic` header; file â†¯ | 401 |
| H3 | Wrong password | POST / PUT with `-u admin:wrongpass` | 401; file â†¯ | 401 |
| H4 | Create | POST valid `{title, content, ...}` with creds | 201 `{ok:true, id, slug}`; record in `data/blog-posts.json` with `createdAt`/`updatedAt` ISO-8601 UTC | 201 |
| H5 | Auto slug | POST without `slug` | slug generated from title (lowercase, hyphenated) | 201 |
| H6 | Slug dedupe | POST a title that produces an existing slug | slug gets `-2` suffix, never overwrites | 201 |
| H7 | Field validation | POST with empty title and content | `errors.title` + `errors.content`; file â†¯ | 400 |
| H8 | Auth list = all | `curl.exe -u ... http://localhost:3000/api/blogs` | includes private posts | 200 |
| H9 | Edit | `PUT /api/blogs/1 -d '{"title":"New"}'` | 200; title + `updatedAt` change; `slug` and `createdAt` stable | 200 |
| H10 | Unknown id | `PUT`/`DELETE /api/blogs/999` with creds | 404 `{"error":"Blog post not found."}`; file â†¯ | 404 |
| H11 | Bad id | `PUT /api/blogs/abc` with creds | 400 id error | 400 |
| H12 | Delete | `DELETE /api/blogs/{id}` with creds, then again | first 200 + record gone; repeat 404; file â†¯ on the repeat | 200/404 |
| H13 | Challenge endpoint | `GET /api/auth/challenge` without / with creds | 401 + `WWW-Authenticate` HTML retry page / 302 redirect to `/admin/blogs` | 401/302 |
| H13 | Challenge endpoint | `GET /api/auth/challenge` without / with creds | 401 + `WWW-Authenticate` HTML retry page / 302 redirect to `/admin/blogs` | 401/302 |
| H13b | Login page flow | click Sign in on `/admin/blogs` â†’ `/admin/login` â†’ submit admin creds | styled login form; valid creds redirect to `/admin/blogs` showing the admin panel; invalid creds show an inline error | 200 |
| H13c | Login API | `POST /api/auth/login` wrong / right creds | 401 `{"error":"Invalid username or password."}` / 200 + `Set-Cookie: admin_session=â€¦` (HttpOnly, SameSite=Lax, no Max-Age â†’ browser-session cookie; server-side token expiry 7 days) | 401/200 |
| H13d | Cookie authorizes API + pages | replay the `admin_session` cookie on `GET /api/blogs` and `/admin/blogs` | private posts visible in API; admin panel renders (no gate); Basic header also still accepted everywhere | 200 |
| H14 | isPublic string coercion | POST with `"isPublic":"false"` / `"true"` / `false` | post is private / public / private respectively (never `Boolean("false")` â†’ public) | 201 |
| H15 | isPublic garbage | POST with `"isPublic":"maybe"` | 400 `errors.isPublic`; file â†¯ | 400 |
| H16 | Wrong-type blog fields | POST/PUT with `{"title":123}` or `{"tags":["ok",5]}` | 400 `must be a string` / `Tags must be a list of strings.`; file â†¯ | 400 |
| H17 | Update without fields | `PUT /api/blogs/1 -d '{"unknown":"x"}'` | 400 `errors.form`; file â†¯ | 400 |

## I. Admin `/admin/blogs` + public `/blogs` + dynamic `/blogs/[slug]`

| # | Case | Action | Expected | Status |
|---|---|---|---|---|
| I1 | Admin gate | open `/admin/blogs` signed out | sign-in panel, no post data, no crash | 200 |
| I2 | Admin signed in | sign in (browser popup or challenge), reload | post list with Edit / Make private / Delete controls and New post form | 200 |
| I3 | Create via admin UI | fill New post form, publish | 201; post appears in list instantly | 201 |
| I4 | Blog list | open `/blogs` | cards for **public** posts only (title, date, tags, excerpt) | 200 |
| I5 | Dynamic post page | open `/blogs/{slug}` of a public post | title, date, tags, paragraphs, "Back to all posts" | 200 |
| I6 | Runtime routing | create a post via API/admin, then open `/blogs/{new-slug}` without rebuilding | page renders (dynamic segment picks up runtime slugs) | 200 |
| I7 | Private hidden | toggle a post private, open `/blogs` then `/blogs/{its-slug}` | absent from list; its slug serves the not-found UI | 200/404 |
| I8 | Unknown slug | open `/blogs/does-not-exist` | branded not-found page, no crash | 404/200 |
| I9 | Nav | inspect header on `/` | Blog link â†’ `/blogs`; Contact â†’ `/contact-me`; `/contact-me-server-form` still directly reachable | 200 |
| I10 | Read-only public pages | snapshot both data files before/after browsing `/blogs` + `/blogs/[slug]` | byte-identical (â†¯) | 200 |


## J. Community Q&A `/questions` + `/questions/[id]` + GET APIs

| # | Case | Action | Expected | Status |
|---|---|---|---|---|
| J1 | Listing loads | open `/questions` | 200; seed questions visible with curator author name | 200 |
| J2 | List API | `GET /api/questions` | 200; `{ viewer, questions }` with `answerCount` per item | 200 |
| J3 | Detail page | open `/questions/1` | 200; question, details, answers rendered | 200 |
| J4 | Detail API | `GET /api/questions/1` | 200; nested `answers` array | 200 |
| J5 | Unknown id | open `/questions/9999` | not-found UI, no crash. 404 in dev; production PPR streams a 200 shell with the not-found UI | 404/200 |
| J6 | Unknown id API | `GET /api/questions/9999` | 404 JSON error | 404 |
| J7 | Read-only | snapshot `data/` before/after browsing | no writes from GET endpoints or public pages | 200 |

## K. Guest identity & ownership

| # | Case | Action | Expected | Status |
|---|---|---|---|---|
| K1 | First post | answer a question as a new visitor | 201; `Set-Cookie: qa_guest`; recovery code shown exactly once; playful author name (e.g. `curious-otter-42`) | 201 |
| K2 | Ownership UI | revisit as the same guest | Edit/Delete only on own posts; seeds never editable | 200 |
| K3 | No identity | `PUT`/`DELETE` own-content API with cookies cleared | 401, file byte-identical | 401 |
| K4 | Invalid post | submit blank answer / oversized fields | 400 with field errors; `data/qa.json` byte-identical; no id consumed | 400 |
| K5 | Reclaim | clear cookies, `POST /api/qa/reclaim` with the saved code | 200 + `Set-Cookie` + original identity restored | 200 |
| K6 | Reclaim reject | `POST /api/qa/reclaim` with a wrong code | 401, no cookie, no identity | 401 |

## L. Q&A admin moderation `/admin/questions`

| # | Case | Action | Expected | Status |
|---|---|---|---|---|
| L1 | Gate | open `/admin/questions` signed out | sign-in prompt, no moderation UI | 200 |
| L2 | Admin view | open signed in | every question + answer shows Edit/Delete, expandable list | 200 |
| L3 | Admin edit | edit any question | change persists on the public page | 200 |
| L4 | Admin delete answer | delete one answer | removed; `data/qa.json` consistent | 200 |
| L5 | Cascade delete | delete a question with answers | question + all its answers removed in one write | 200 |

## M. Contact admin `/admin/contacts` + `/api/contacts` CRUD

| # | Case | Action | Expected | Status |
|---|---|---|---|---|
| M1 | API gate | `GET /api/contacts` anonymous | 401 + `WWW-Authenticate: Basic` | 401 |
| M2 | List page | open `/admin/contacts` signed in | submissions newest-first with name, email, message, date | 200 |
| M3 | Edit | edit a submission | change persisted; `updatedAt` stamped | 200 |
| M4 | Delete | delete a submission | removed from the list and the JSON file | 200 |
| M5 | Creation path | submit via `/contact-me` | new entry still created by the public form only | 201 |

## N. Project admin `/admin/projects` + `/api/projects` CRUD

| # | Case | Action | Expected | Status |
|---|---|---|---|---|
| N1 | Public API | `GET /api/projects` | 200; seeded projects with numeric `id`s | 200 |
| N2 | Anon gate | `POST /api/projects` anonymous | 401, file untouched | 401 |
| N3 | Create | admin POST valid project | 201; card on `/projects` and detail at `/projects/<slug>` with no rebuild | 201 |
| N4 | Slug dedupe | POST a second project with the same title | slug gets a numeric suffix | 201 |
| N5 | Validation | POST blank title or `repo: "notaurl"` | 400 with field errors; file byte-identical | 400 |
| N6 | Edit | admin PUT | 200; change visible on the public pages | 200 |
| N7 | Delete | admin DELETE | 200; gone from `/projects` and its detail page | 200 |
| N8 | Unknown slug | open `/projects/does-not-exist` | not-found UI, no crash | 404/200 |

## O. Design system & cross-cutting

| # | Case | Action | Expected | Status |
|---|---|---|---|---|
| O1 | Theme | toggle sun/moon, reload | choice persists, no flash of wrong theme on load | 200 |
| O2 | Responsive | shrink below 640px | hamburger nav appears and works | 200 |
| O3 | Accent | inspect buttons/links/cards | green accent, glow hover on clickable cards, focus-visible rings | 200 |
| O4 | Drafts | type in the ask/answer forms, reload | autosave indicator, restore notice, confirmed discard; draft cleared after successful publish only | 200 |
| O5 | Admin nav | visit each admin page | cross-link row to all four admin sections | 200 |
| O6 | Hygiene | `npm.cmd run lint`, `npm.cmd run build` | both clean | 200 |

## Verification workflow

1. `npm.cmd run build`, then serve (`npm.cmd run start`) — or just
   `npm.cmd run dev`.
2. Run sections A–O in order; A–C and J–N build on each other.
3. Any failed row → fix → re-run the **entire** section (not just the row).
4. Before recording the demo, re-run sections D and E from a clean
   `data/contact-submissions.json` (`echo [] > data\contact-submissions.json`),
   G–I from a clean `data/blog-posts.json`, and J–L from the committed
   `data/qa.json` with `data/guests.json` deleted (restart the server after
   deleting it so the in-memory id counter resets).
