// Database-backed integration tests. Replaces the old file-snapshot
// scripts (smoke-api.mjs, test-crash-recovery.mjs): every "rejected write
// leaves data untouched" guarantee is now checked against PostgreSQL row
// counts, plus DB-only invariants the JSON layer could not prove —
// concurrent first-posts, same-slug races, cascade deletes, and sequence
// hygiene after imports.
//
// Requires: a server on TEST_BASE (default http://localhost:3100) with a
// reachable database (docker compose up -d db, npx prisma migrate deploy).
import { PrismaClient } from "@prisma/client";
import { createHmac, createHash } from "crypto";
import { readFileSync, existsSync } from "fs";
import path from "path";
import { loadDotEnv } from "./lib/envFile.mjs";

loadDotEnv();

const BASE = process.env.TEST_BASE ?? "http://localhost:3100";
const prisma = new PrismaClient();

let passed = 0;
let failed = 0;
function check(name, condition, extra = "") {
  if (condition) {
    passed += 1;
    console.log(`ok   - ${name}`);
  } else {
    failed += 1;
    console.log(`FAIL - ${name}${extra ? ` :: ${extra}` : ""}`);
  }
}

function loadEnvLocal() {
  const envPath = path.join(process.cwd(), ".env.local");
  if (!existsSync(envPath)) return {};
  const values = {};
  for (const line of readFileSync(envPath, "utf8").split(/\r?\n/)) {
    const match = /^([A-Z0-9_]+)=(.*)$/.exec(line.trim());
    if (match) values[match[1]] = match[2].trim();
  }
  return values;
}

const env = { ...process.env, ...loadEnvLocal() };
const ADMIN_USER = env.ADMIN_USERNAME ?? "";
const ADMIN_PASS_HASH = env.ADMIN_PASSWORD_HASH ?? "";

// The password is only stored as a scrypt hash, so tests authenticate with
// an HMAC-signed session cookie minted the same way /api/auth/login does.
function mintedAdminSession() {
  const secret = (env.SESSION_SECRET || ADMIN_PASS_HASH).trim();
  const payload = Buffer.from(
    JSON.stringify({ exp: Math.floor(Date.now() / 1000) + 3600 })
  ).toString("base64url");
  const signature = createHmac("sha256", secret)
    .update(payload)
    .digest("base64url");
  return `admin_session=${payload}.${signature}`;
}

async function call(pathname, method = "GET", body, { cookie, admin } = {}) {
  const headers = {};
  if (body !== undefined) headers["content-type"] = "application/json";
  if (cookie) headers.cookie = cookie;
  if (admin) headers.cookie = mintedAdminSession();
  const response = await fetch(`${BASE}${pathname}`, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const setCookie = response.headers.get("set-cookie");
  let json = null;
  try {
    json = await response.json();
  } catch {
    json = null;
  }
  return { status: response.status, json, setCookie };
}

function cookieValue(setCookie, name) {
  const match = new RegExp(`${name}=([^;]+)`).exec(setCookie ?? "");
  return match ? match[1] : null;
}

async function main() {
  check("admin credentials available", Boolean(ADMIN_USER && ADMIN_PASS_HASH));

  console.log("--- contact flow ---");
  {
    const before = await prisma.contactSubmission.count();
    const invalid = await call("/api/contacts", "POST", {
      name: "",
      email: "noatsign",
      message: "  ",
    });
    const afterInvalid = await prisma.contactSubmission.count();
    check("invalid contact -> 400 with field errors", invalid.status === 400 && invalid.json?.errors?.email, JSON.stringify(invalid.json));
    check("rejected contact leaves DB untouched", before === afterInvalid, `${before} -> ${afterInvalid}`);

    const valid = await call("/api/contacts", "POST", {
      name: "DB Flow Probe",
      email: "dbflow@example.com",
      message: "Integration test message.",
    });
    const afterValid = await prisma.contactSubmission.count();
    check("valid contact -> 201", valid.status === 201 && valid.json?.ok === true, JSON.stringify(valid.json));
    check("accepted contact adds exactly one row", afterValid === before + 1, `${before} -> ${afterValid}`);
    const stored = await prisma.contactSubmission.findUnique({ where: { id: valid.json?.id } });
    check("stored row has correct fields", stored?.name === "DB Flow Probe" && stored?.email === "dbflow@example.com");

    const punctuated = await call("/api/contacts", "POST", {
      name: "DB Flow Probe",
      email: "x@y.!",
      message: "Bad label probe.",
    });
    check(
      "email with a punctuated domain label -> 400 + DB untouched",
      punctuated.status === 400 && punctuated.json?.errors?.email && (await prisma.contactSubmission.count()) === afterValid,
      JSON.stringify(punctuated.json)
    );

    const angleLocal = await call("/api/contacts", "POST", {
      name: "DB Flow Probe",
      email: "a<>@example.com",
      message: "Bad local part probe.",
    });
    check(
      "email with angle brackets in local part -> 400 + DB untouched",
      angleLocal.status === 400 && angleLocal.json?.errors?.email && (await prisma.contactSubmission.count()) === afterValid,
      JSON.stringify(angleLocal.json)
    );

    const unauth = await call(`/api/contacts/${valid.json.id}`, "PUT", { name: "x", email: "x@y.com", message: "hijack" });
    check("unauthenticated contact edit -> 401", unauth.status === 401, String(unauth.status));

    const updated = await call(`/api/contacts/${valid.json.id}`, "PUT", {
      name: "DB Flow Probe Edited",
      email: "dbflow@example.com",
      message: "Edited.",
    }, { admin: true });
    check("admin contact edit -> 200 + updatedAt", updated.status === 200 && updated.json?.submission?.updatedAt, JSON.stringify(updated.json));

    const removed = await call(`/api/contacts/${valid.json.id}`, "DELETE", undefined, { admin: true });
    const afterDelete = await prisma.contactSubmission.count();
    check("admin contact delete -> 200 + row gone", removed.status === 200 && afterDelete === before, `${afterDelete} vs ${before}`);
  }

  console.log("--- blog flow ---");
  {
    const before = await prisma.blogPost.count();
    const unauth = await call("/api/blogs", "POST", { title: "Nope", content: "Nope" });
    check("unauthenticated blog POST -> 401", unauth.status === 401, String(unauth.status));
    check("rejected blog write leaves DB untouched", (await prisma.blogPost.count()) === before);

    const invalid = await call("/api/blogs", "POST", { title: "", content: "" }, { admin: true });
    check("invalid blog -> 400 + DB untouched", invalid.status === 400 && (await prisma.blogPost.count()) === before);

    const created = await call("/api/blogs", "POST", {
      title: "DB Flow Post",
      excerpt: "probe",
      content: "Content for the flow probe.",
      tags: ["Probe"],
    }, { admin: true });
    check("valid blog -> 201 + slug", created.status === 201 && created.json?.slug, JSON.stringify(created.json));

    const RACE = 5;
    const races = await Promise.all(
      Array.from({ length: RACE }, () =>
        call("/api/blogs", "POST", {
          title: "DB Flow Race",
          content: "Same-slug race body.",
          slug: "db-flow-race",
        }, { admin: true })
      )
    );
    const raceRows = await prisma.blogPost.findMany({ where: { slug: { startsWith: "db-flow-race" } } });
    check("concurrent same-slug posts all succeed", races.every((r) => r.status === 201), races.map((r) => r.status).join(","));
    check("concurrent same-slug posts get distinct slugs", new Set(raceRows.map((r) => r.slug)).size === RACE, raceRows.map((r) => r.slug).join(","));
    check("no duplicate slugs in DB", raceRows.length === RACE, String(raceRows.length));
    check(
      "race slugs stay within 80 characters",
      raceRows.every((r) => r.slug.length <= 80),
      raceRows.map((r) => `${r.slug}(${r.slug.length})`).join(",")
    );

    const longTitle = `DB Flow ${"very-long-title-segment-".repeat(7)}`;
    const longSlugPost = await call("/api/blogs", "POST", {
      title: longTitle,
      content: "Slug cap probe.",
    }, { admin: true });
    check(
      "long-title slug capped at 80 characters",
      longSlugPost.status === 201 && longSlugPost.json?.slug?.length <= 80,
      `len ${longSlugPost.json?.slug?.length}`
    );
    await prisma.blogPost.delete({ where: { id: longSlugPost.json?.id } }).catch(() => {});

    const priv = await call("/api/blogs", "POST", {
      title: "DB Flow Private",
      content: "Secret.",
      isPublic: false,
    }, { admin: true });
    const publicList = await call("/api/blogs");
    const adminList = await call("/api/blogs", "GET", undefined, { admin: true });
    check("private post hidden from anonymous list", !publicList.json?.posts?.some((p) => p.id === priv.json.id));
    check("private post visible to admin list", adminList.json?.posts?.some((p) => p.id === priv.json.id));
    check("public list omits private content fields", !publicList.json?.posts?.some((p) => p.isPublic === false));

    const updated = await call(`/api/blogs/${created.json.id}`, "PUT", { title: "DB Flow Post Edited" }, { admin: true });
    check("blog PUT updates row", updated.status === 200 && updated.json?.post?.title === "DB Flow Post Edited");

    for (const id of [created.json.id, priv.json.id, ...raceRows.map((r) => r.id)]) {
      await prisma.blogPost.delete({ where: { id } }).catch(() => {});
    }
    check("blog cleanup restores count", (await prisma.blogPost.count()) === before);
  }

  console.log("--- project flow ---");
  {
    const before = await prisma.project.count();
    const unauth = await call("/api/projects", "POST", { title: "Nope", tagline: "x", description: "x" });
    check("unauthenticated project POST -> 401", unauth.status === 401, String(unauth.status));
    check("rejected project write leaves DB untouched", (await prisma.project.count()) === before);

    const created = await call("/api/projects", "POST", {
      title: "DB Flow Project",
      tagline: "probe",
      description: "Probe project.",
      tech: ["Probe"],
    }, { admin: true });
    check("valid project -> 201", created.status === 201 && created.json?.slug, JSON.stringify(created.json));

    const RACE = 4;
    const races = await Promise.all(
      Array.from({ length: RACE }, () =>
        call("/api/projects", "POST", {
          title: "DB Flow Race Project",
          tagline: "race",
          description: "Same-slug race.",
          slug: "db-flow-race-project",
        }, { admin: true })
      )
    );
    const raceRows = await prisma.project.findMany({ where: { slug: { startsWith: "db-flow-race-project" } } });
    check("concurrent same-slug projects all succeed", races.every((r) => r.status === 201), races.map((r) => r.status).join(","));
    check("no duplicate project slugs in DB", raceRows.length === RACE && new Set(raceRows.map((r) => r.slug)).size === RACE, raceRows.map((r) => r.slug).join(","));
    check(
      "project race slugs stay within 80 characters",
      raceRows.every((r) => r.slug.length <= 80),
      raceRows.map((r) => `${r.slug}(${r.slug.length})`).join(",")
    );

    const projectCountBeforeBadLink = await prisma.project.count();
    const badLink = await call("/api/projects", "POST", {
      title: "DB Flow Bad Link",
      tagline: "probe",
      description: "Malformed link probe.",
      repo: "not a url",
      demo: "https://example.com:bad",
    }, { admin: true });
    check(
      "malformed project links (invalid port) -> 400 + DB untouched",
      badLink.status === 400 && badLink.json?.errors?.repo && badLink.json?.errors?.demo && (await prisma.project.count()) === projectCountBeforeBadLink,
      JSON.stringify(badLink.json)
    );

    const localhostProject = await call("/api/projects", "POST", {
      title: "DB Flow Localhost",
      tagline: "probe",
      description: "Localhost link probe.",
      repo: "http://localhost:3000/repo",
      demo: "http://localhost:3000",
    }, { admin: true });
    check(
      "valid localhost links -> 201",
      localhostProject.status === 201 && localhostProject.json?.slug,
      JSON.stringify(localhostProject.json)
    );

    const oversizedSlug = await call(`/api/projects/${created.json.id}`, "PUT", {
      title: "DB Flow Project Edited",
      tagline: "edited",
      description: "Edited.",
      tech: ["Probe"],
      slug: "x".repeat(81),
    }, { admin: true });
    check(
      "81-character slug -> 400",
      oversizedSlug.status === 400 && oversizedSlug.json?.errors?.slug,
      JSON.stringify(oversizedSlug.json)
    );

    const updated = await call(`/api/projects/${created.json.id}`, "PUT", {
      title: "DB Flow Project Edited",
      tagline: "edited",
      description: "Edited.",
      tech: ["Probe"],
    }, { admin: true });
    check("project PUT updates row", updated.status === 200 && updated.json?.project?.title === "DB Flow Project Edited");

    for (const id of [created.json.id, localhostProject.json?.id, ...raceRows.map((r) => r.id)]) {
      await prisma.project.delete({ where: { id } }).catch(() => {});
    }
    check("project cleanup restores count", (await prisma.project.count()) === before);
  }

  console.log("--- Q&A guest flow ---");
  {
    const guestCountBefore = await prisma.guest.count();
    const questionCountBefore = await prisma.question.count();
    const answerCountBefore = await prisma.answer.count();

    const invalid = await call("/api/questions", "POST", { title: "", details: "" });
    check("invalid question -> 400", invalid.status === 400 && invalid.json?.errors?.title, JSON.stringify(invalid.json));
    check("failed question burns no guest", (await prisma.guest.count()) === guestCountBefore);

    const guests = [];
    const FIRST_POSTS = 8;
    const firstPosts = await Promise.all(
      Array.from({ length: FIRST_POSTS }, (_, i) =>
        call("/api/questions", "POST", {
          title: `Concurrent probe ${i}?`,
          details: `Posted by a first-time guest ${i}.`,
        })
      )
    );
    for (const post of firstPosts) {
      const token = cookieValue(post.setCookie, "qa_guest");
      const code = post.json?.recoveryCode;
      const ownerId = post.json?.viewer?.ownerId;
      if (token && code && ownerId != null) guests.push({ token, code, ownerId });
    }
    const guestRows = await prisma.guest.findMany();
    check("all concurrent first-posts -> 201", firstPosts.every((p) => p.status === 201), firstPosts.map((p) => p.status).join(","));
    check("each first-post created exactly one guest", guestRows.length === guestCountBefore + FIRST_POSTS, `${guestRows.length} vs ${guestCountBefore + FIRST_POSTS}`);
    check("guest names all distinct", new Set(guestRows.map((g) => g.guestName)).size === guestRows.length);
    check("guest ownerIds all distinct", new Set(guestRows.map((g) => g.ownerId)).size === guestRows.length);

    const mine = firstPosts[0];
    const myCookie = `qa_guest=${guests[0].token}`;
    check("question carries joined authorName", Boolean(mine.json?.viewer?.guestName), JSON.stringify(mine.json?.viewer));

    const list = await call("/api/questions", "GET", undefined, { cookie: myCookie });
    const listed = list.json?.questions?.find((q) => q.id === mine.json.id);
    check("owner sees canEdit on own question", listed?.canEdit === true && listed?.authorName === mine.json.viewer.guestName, JSON.stringify(listed));

    const stolen = await call(`/api/questions/${mine.json.id}`, "PUT", {
      title: "Hijacked?",
      details: "Hijack attempt.",
    }, { cookie: `qa_guest=${guests[1].token}` });
    const afterHijack = await prisma.question.findUnique({ where: { id: mine.json.id } });
    check("other guest's edit -> 403", stolen.status === 403, String(stolen.status));
    check("403 leaves the question unchanged", afterHijack?.title === "Concurrent probe 0?", String(afterHijack?.title));

    const adminEdit = await call(`/api/questions/${mine.json.id}`, "PUT", {
      title: "Admin-touched probe?",
      details: "Moderated by admin.",
    }, { admin: true });
    check("admin can edit any question", adminEdit.status === 200, JSON.stringify(adminEdit.json));

    const answer = await call("/api/answers", "POST", {
      questionId: mine.json.id,
      details: "Answer by the original owner.",
    }, { cookie: myCookie });
    check("owner can answer own question", answer.status === 201, JSON.stringify(answer.json));
    const answerRows = await prisma.answer.findMany({ where: { questionId: mine.json.id } });
    check("answer stored with owner FK", answerRows.length === 1 && answerRows[0].ownerId === guests[0].ownerId);

    const foreignAnswerEdit = await call(`/api/answers/${answer.json.id}`, "PUT", {
      details: "Hijacked answer.",
    }, { cookie: `qa_guest=${guests[1].token}` });
    check("other guest's answer edit -> 403", foreignAnswerEdit.status === 403, String(foreignAnswerEdit.status));

    const missing = await call("/api/answers", "POST", { questionId: 999999, details: "ghost" });
    check("answer on unknown question -> 404 + no guest burned", missing.status === 404 && (await prisma.guest.count()) === guestCountBefore + FIRST_POSTS, String(missing.status));

    console.log("--- recovery flow (with ownership proof) ---");
    const reclaimWrong = await call("/api/qa/reclaim", "POST", { code: "22222-22222-22222-22222" });
    check("wrong recovery code -> 401, no cookie", reclaimWrong.status === 401 && !reclaimWrong.setCookie?.includes("qa_guest="), String(reclaimWrong.status));
    const reclaim = await call("/api/qa/reclaim", "POST", { code: guests[0].code });
    const reclaimedToken = cookieValue(reclaim.setCookie, "qa_guest");
    check("correct code -> 200 + fresh cookie", reclaim.status === 200 && Boolean(reclaimedToken), JSON.stringify(reclaim.json));
    check("reclaim response identifies the ORIGINAL guest", reclaim.json?.viewer?.ownerId === guests[0].ownerId && reclaim.json?.viewer?.guestName === firstPosts[0].json?.viewer?.guestName, JSON.stringify(reclaim.json?.viewer));
    const reclaimedGuest = await prisma.guest.findFirst({
      where: { credentialHashes: { has: createHash("sha256").update(reclaimedToken).digest("hex") } },
    });
    check("reclaimed cookie maps to the same guest row", reclaimedGuest?.ownerId === guests[0].ownerId, String(reclaimedGuest?.ownerId));

    // Ownership must actually WORK after reclaiming: the reclaimed cookie
    // may act as the original owner — and only as the original owner.
    const reclaimedAnswer = await call("/api/answers", "POST", {
      questionId: mine.json.id,
      details: "Answered via reclaimed identity.",
    }, { cookie: `qa_guest=${reclaimedToken}` });
    const reclaimedAnswerRow = reclaimedAnswer.json?.id
      ? await prisma.answer.findUnique({ where: { id: reclaimedAnswer.json.id } })
      : null;
    check(
      "reclaimed guest answers WITH the original ownership (DB row)",
      reclaimedAnswer.status === 201 && reclaimedAnswerRow?.ownerId === guests[0].ownerId,
      `status ${reclaimedAnswer.status}, row ownerId ${reclaimedAnswerRow?.ownerId}, expected ${guests[0].ownerId}`
    );
    check("reclaimed answer carries the original authorName", reclaimedAnswer.json?.viewer?.guestName === firstPosts[0].json?.viewer?.guestName, JSON.stringify(reclaimedAnswer.json?.viewer));
    if (firstPosts[1]?.json?.id) {
      const crossEdit = await call(`/api/questions/${firstPosts[1].json.id}`, "PUT", {
        title: "Stolen?",
        details: "Attempted identity theft after reclaim.",
      }, { cookie: `qa_guest=${reclaimedToken}` });
      const stolenRow = await prisma.question.findUnique({ where: { id: firstPosts[1].json.id } });
      check("reclaimed guest CANNOT edit another guest's question", crossEdit.status === 403 && stolenRow?.title === "Concurrent probe 1?", `status ${crossEdit.status}, title ${stolenRow?.title}`);
    }

    console.log("--- cascade delete ---");
    const del = await call(`/api/questions/${mine.json.id}`, "DELETE", undefined, { cookie: myCookie });
    const remainingAnswers = await prisma.answer.findMany({ where: { questionId: mine.json.id } });
    check("owner delete -> 200", del.status === 200, String(del.status));
    check("answers cascade-deleted with question", remainingAnswers.length === 0, String(remainingAnswers.length));

    // Cleanup: remove test guests (their questions/answers must go first;
    // the DB Restrict FK makes orphaned deletes impossible).
    for (const guest of guests) {
      const owned = await prisma.question.findMany({ where: { ownerId: guest.ownerId } });
      for (const q of owned) {
        await prisma.question.delete({ where: { id: q.id } }).catch(() => {});
      }
      const ownedAnswers = await prisma.answer.findMany({ where: { ownerId: guest.ownerId } });
      for (const a of ownedAnswers) {
        await prisma.answer.delete({ where: { id: a.id } }).catch(() => {});
      }
      await prisma.guest.delete({ where: { ownerId: guest.ownerId } }).catch(() => {});
    }
    check(
      "guest cleanup restores counts",
      (await prisma.guest.count()) === guestCountBefore &&
        (await prisma.question.count()) === questionCountBefore &&
        (await prisma.answer.count()) === answerCountBefore
    );
  }

  console.log("--- sequence hygiene (post-import) ---");
  {
    const maxProject = await prisma.project.aggregate({ _max: { id: true } });
    const created = await call("/api/projects", "POST", {
      title: "Sequence Probe",
      tagline: "probe",
      description: "Checks autoincrement after explicit-id imports.",
    }, { admin: true });
    check("new project id exceeds imported max", created.status === 201 && created.json.id > (maxProject._max.id ?? 0), `${created.json?.id} vs ${maxProject._max.id}`);
    check("sequence probe slug unique", Boolean(created.json?.slug), JSON.stringify(created.json));
    await prisma.project.delete({ where: { id: created.json.id } }).catch(() => {});
  }

  console.log("--- posts racing an import's sequence bump ---");
  {
    // While an import runs (its final setval bumps every id sequence),
    // posts keep arriving. A backwards counter move would surface as a
    // duplicate-key storage error (500) on one of the posts; the import's
    // bump statement + brief table lock make that impossible, and these
    // rounds verify it live.
    const { mkdtempSync, writeFileSync, rmSync } = await import("fs");
    const { tmpdir } = await import("os");
    const { spawn } = await import("child_process");
    const { fileURLToPath } = await import("url");
    const here = path.dirname(fileURLToPath(import.meta.url));
    const seqPositions = async () => {
      const tables = [
        ["Guest", "ownerId"],
        ["Question", "id"],
        ["Answer", "id"],
        ["Project", "id"],
      ];
      const positions = {};
      for (const [table, idColumn] of tables) {
        const nameRows = await prisma.$queryRawUnsafe(
          `SELECT pg_get_serial_sequence('"${table}"', '${idColumn}') AS seq`
        );
        const seqName = nameRows[0]?.seq;
        if (!seqName) continue;
        const state = await prisma.$queryRawUnsafe(
          `SELECT last_value, is_called FROM ${seqName}`
        );
        const lastValue = Number(state[0]?.last_value ?? 1);
        positions[table] = Boolean(state[0]?.is_called) ? lastValue + 1 : lastValue;
      }
      return positions;
    };

    for (let round = 1; round <= 3; round++) {
      const startPositions = await seqPositions();
      const dir = mkdtempSync(path.join(tmpdir(), "db-flow-seq-race-"));
      writeFileSync(
        path.join(dir, "projects.json"),
        JSON.stringify([
          {
            id: 80950,
            slug: `db-flow-seq-race-${round}`,
            title: `DB Flow Seq Race ${round}`,
            tagline: "probe",
            description: "Sequence bump race probe.",
            tech: [],
            repo: "https://example.com/db-flow-seq-race",
            demo: "",
          },
        ], null, 2)
      );
      for (const file of ["guests.json", "qa.json", "blog-posts.json", "contact-submissions.json"]) {
        writeFileSync(path.join(dir, file), "[]");
      }
      const child = spawn(
        process.execPath,
        [path.join(here, "import-json-to-db.mjs"), "--dir", dir],
        { cwd: path.join(here, ".."), stdio: ["ignore", "pipe", "pipe"] }
      );
      let importOut = "";
      child.stdout.on("data", (c) => { importOut += c; });
      child.stderr.on("data", (c) => { importOut += c; });
      const importDone = new Promise((resolve) => child.on("close", resolve));

      const questionPosts = Array.from({ length: 8 }, (_, i) =>
        call("/api/questions", "POST", {
          title: `Seq race ${round}-${i}?`,
          details: "Posted while an import was bumping the id sequences.",
        })
      );
      const projectPosts = Array.from({ length: 4 }, (_, i) =>
        call("/api/projects", "POST", {
          title: `Seq race project ${round}-${i}`,
          tagline: "probe",
          description: "Posted while an import was bumping the id sequences.",
        }, { admin: true })
      );
      const posts = await Promise.all([...questionPosts, ...projectPosts]);
      const importCode = await importDone;

      const badPosts = posts.filter((p) => p.status !== 201);
      check(
        `round ${round}: import completed (exit 0)`,
        importCode === 0,
        `exit ${importCode}: ${importOut.slice(0, 200)}`
      );
      check(
        `round ${round}: every concurrent post succeeded (no id collision)`,
        badPosts.length === 0,
        JSON.stringify(badPosts.map((p) => p.status))
      );
      const endPositions = await seqPositions();
      let neverBackwards = true;
      for (const table of Object.keys(startPositions)) {
        if ((endPositions[table] ?? 0) < (startPositions[table] ?? 0)) {
          neverBackwards = false;
        }
      }
      check(`round ${round}: no id counter moved backwards`, neverBackwards, JSON.stringify({ startPositions, endPositions }));

      // Cleanup: only rows this round created (ids captured from the
      // responses and the imported project's known id).
      const createdQuestions = questionPosts
        .map((p) => p.json?.id)
        .filter((id) => Number.isInteger(id));
      for (const id of createdQuestions) {
        const row = await prisma.question.findUnique({ where: { id } });
        if (!row) continue;
        await prisma.answer.deleteMany({ where: { questionId: id } });
        await prisma.question.delete({ where: { id } }).catch(() => {});
        await prisma.guest.delete({ where: { ownerId: row.ownerId } }).catch(() => {});
      }
      for (const p of projectPosts) {
        if (Number.isInteger(p.json?.id)) {
          await prisma.project.delete({ where: { id: p.json.id } }).catch(() => {});
        }
      }
      await prisma.project.delete({ where: { id: 80950 } }).catch(() => {});
      rmSync(dir, { recursive: true, force: true });
    }
  }
}

main()
  .catch((error) => {
    failed += 1;
    console.log(`FAIL - unexpected error :: ${error?.message ?? error}`);
  })
  .finally(async () => {
    await prisma.$disconnect();
    console.log(`\n${passed} passed, ${failed} failed`);
    process.exit(failed > 0 ? 1 : 0);
  });
