#!/usr/bin/env node
/**
 * Import-conflict integration tests (separate test data, not data/*.json).
 *
 * Scenarios (against a database that already holds the real import):
 *   A. Guest id conflict  — dataset reuses an ownerId that exists in the
 *      DB as a DIFFERENT person -> import must ABORT and the DB must be
 *      untouched (no posts handed to a stranger).
 *   B. Question id conflict — dataset reuses a question id with a
 *      different title -> question kept (admin edits win), its new answer
 *      NOT attached; DB untouched.
 *   C. Name taken by another guest — imported guest renamed
 *      (<name>-imported-N), never merged; its questions keep the right owner.
 *   D. Missing owner — dataset referencing a guest in neither import nor DB
 *      -> import fails loudly.
 *   E. Rerun safety — a rerun of the same dataset skips everything.
 *
 * Requires DATABASE_URL (reads .env.local/.env) and runs the importer as a
 * child process with --dir scripts/test-data/<case>. Case C rows are
 * removed afterwards; every other case must leave the DB untouched.
 */

import { spawnSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = join(__dirname, "..");
const DATA_DIR = join(__dirname, "test-data");

let passed = 0;
let failed = 0;
const check = (label, ok, extra) => {
  if (ok) {
    passed += 1;
    console.log(`ok   - ${label}`);
  } else {
    failed += 1;
    console.log(`FAIL - ${label}${extra ? ` (${extra})` : ""}`);
  }
};

for (const file of [".env.local", ".env"]) {
  try {
    for (const line of readFileSync(join(ROOT, file), "utf8").split(/\r?\n/)) {
      const m = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)\s*$/);
      if (m && !(m[1] in process.env)) process.env[m[1]] = m[2];
    }
  } catch {
    /* optional */
  }
}

const { PrismaClient } = await import("@prisma/client").catch(() => ({}));
if (!PrismaClient) {
  console.error("Prisma client not generated — run npx prisma generate first.");
  process.exit(1);
}
const prisma = new PrismaClient();

const emptyDataset = {
  "guests.json": [],
  "qa.json": [],
  "projects.json": [],
  "blog-posts.json": [],
  "contact-submissions.json": [],
};
const writeCase = (name, files) => {
  const dir = join(DATA_DIR, name);
  mkdirSync(dir, { recursive: true });
  const merged = { ...emptyDataset, ...files };
  for (const [file, rows] of Object.entries(merged)) {
    writeFileSync(join(dir, file), `${JSON.stringify(rows, null, 2)}\n`);
  }
  return dir;
};

const runImporter = (dir) =>
  spawnSync(process.execPath, [join(ROOT, "scripts", "import-json-to-db.mjs"), "--dir", dir], {
    cwd: ROOT,
    encoding: "utf8",
  });

const counts = async () => ({
  guests: await prisma.guest.count(),
  questions: await prisma.question.count(),
  answers: await prisma.answer.count(),
  projects: await prisma.project.count(),
  blogPosts: await prisma.blogPost.count(),
  contacts: await prisma.contactSubmission.count(),
});
const sameCounts = (a, b) => Object.keys(a).every((key) => a[key] === b[key]);

try {
  // Pick anchors from the CURRENT database (post real import).
  const anchorGuest = await prisma.guest.findFirst({
    where: { guestName: { not: { startsWith: "qa-" } } },
  });
  const anchorQuestion = await prisma.question.findFirst();
  if (!anchorGuest || !anchorQuestion) {
    console.error(
      "Need imported data in the DB first: run npm.cmd run db:import-json, then this suite."
    );
    process.exit(1);
  }
  const before = await counts();
  console.log(
    `anchors: guest ${anchorGuest.ownerId} "${anchorGuest.guestName}", question ${anchorQuestion.id} "${anchorQuestion.title}"`
  );

  // ---- Case A: guest id belongs to a different person -> ABORT ----
  {
    const dir = writeCase("guest-id-conflict", {
      "guests.json": [
        {
          ownerId: anchorGuest.ownerId,
          guestName: "totally-different-person",
          credentialHashes: [],
        },
      ],
      "qa.json": [
        {
          id: 501,
          ownerId: anchorGuest.ownerId,
          title: "Conflict probe question",
          details: "probe",
          topic: "probe",
          createdAt: "2026-12-08T00:00:00.000Z",
          answers: [],
        },
      ],
    });
    const result = runImporter(dir);
    check("A1: import aborts (exit 1)", result.status === 1, `exit ${result.status}`);
    check(
      "A2: message names the conflict",
      /already exists in the database as/i.test(result.stderr + result.stdout)
    );
    const guest = await prisma.guest.findUnique({ where: { ownerId: anchorGuest.ownerId } });
    check("A3: existing guest identity unchanged", guest?.guestName === anchorGuest.guestName);
    const after = await counts();
    check("A4: nothing written", sameCounts(before, after));
  }

  // ---- Case B: question id belongs to a different question ----
  {
    const dir = writeCase("question-id-conflict", {
      "qa.json": [
        {
          id: anchorQuestion.id,
          ownerId: 0,
          title: "A completely different title",
          details: "probe",
          topic: "probe",
          createdAt: "2026-12-08T00:00:00.000Z",
          answers: [
            {
              id: 902,
              ownerId: 0,
              details: "probe answer that must not attach",
              createdAt: "2026-12-08T00:00:00.000Z",
            },
          ],
        },
      ],
    });
    const result = runImporter(dir);
    check("B1: import completes with warnings (exit 0)", result.status === 0, `exit ${result.status}`);
    check(
      "B2: warns that the answer was not attached",
      /NOT attached/i.test(result.stderr + result.stdout)
    );
    const question = await prisma.question.findUnique({ where: { id: anchorQuestion.id } });
    check("B3: existing question untouched", question?.title === anchorQuestion.title);
    const answers = await prisma.answer.findMany({ where: { questionId: anchorQuestion.id } });
    check(
      "B4: probe answer NOT attached",
      !answers.some((a) => a.details.includes("probe answer"))
    );
    const after = await counts();
    check("B5: nothing written", sameCounts(before, after));
  }

  // ---- Case C: name taken by another guest -> rename, never merge ----
  {
    const guestId = anchorGuest.ownerId + 500000;
    const dir = writeCase("name-taken", {
      "guests.json": [
        {
          ownerId: guestId,
          guestName: anchorGuest.guestName,
          credentialHashes: [],
        },
      ],
      "qa.json": [
        {
          id: 502,
          ownerId: guestId,
          title: "Rename probe question",
          details: "probe",
          topic: "probe",
          createdAt: "2026-12-08T00:00:00.000Z",
          answers: [],
        },
      ],
    });
    const result = runImporter(dir);
    check("C1: import succeeds (exit 0)", result.status === 0, `exit ${result.status}`);
    check("C2: rename warning printed", /renamed to/i.test(result.stderr + result.stdout));
    const renamed = await prisma.guest.findUnique({ where: { ownerId: guestId } });
    check(
      "C3: guest renamed, identity preserved",
      renamed?.guestName === `${anchorGuest.guestName}-imported-1`
    );
    const probe = await prisma.question.findUnique({ where: { id: 502 } });
    check("C4: probe question keeps the renamed owner", probe?.ownerId === guestId);
    const anchorAfter = await prisma.guest.findUnique({ where: { ownerId: anchorGuest.ownerId } });
    check("C5: anchor guest untouched (no merge)", anchorAfter?.guestName === anchorGuest.guestName);
    // cleanup
    await prisma.question.deleteMany({ where: { id: 502 } });
    await prisma.guest.deleteMany({ where: { ownerId: guestId } });
  }

  // ---- Case D: missing owner -> fail loudly ----
  {
    const dir = writeCase("missing-owner", {
      "qa.json": [
        {
          id: 503,
          ownerId: 777777,
          title: "Orphan probe",
          details: "probe",
          topic: "probe",
          createdAt: "2026-12-08T00:00:00.000Z",
          answers: [],
        },
      ],
    });
    const result = runImporter(dir);
    check("D1: import aborts (exit 1)", result.status === 1, `exit ${result.status}`);
    check(
      "D2: message names the missing owner",
      /references guest/i.test(result.stderr + result.stdout)
    );
    const after = await counts();
    check("D3: nothing written", sameCounts(before, after));
  }

  // ---- Case E: valid dataset reruns skip everything ----
  {
    const dir = writeCase("rerun", {
      "guests.json": [
        {
          ownerId: anchorGuest.ownerId,
          guestName: anchorGuest.guestName,
          credentialHashes: [],
        },
      ],
      "qa.json": [
        {
          id: anchorQuestion.id,
          ownerId: 0,
          title: anchorQuestion.title,
          details: anchorQuestion.details,
          topic: anchorQuestion.topic,
          createdAt: anchorQuestion.createdAt,
          answers: [],
        },
      ],
    });
    const result = runImporter(dir);
    check("E1: rerun exits 0", result.status === 0, `exit ${result.status}`);
    const after = await counts();
    check("E2: nothing written on rerun", sameCounts(before, after));
  }

  console.log(`\n${passed} passed, ${failed} failed`);
  process.exitCode = failed > 0 ? 1 : 0;
} finally {
  await prisma.$disconnect();
}
