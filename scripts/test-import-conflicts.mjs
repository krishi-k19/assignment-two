#!/usr/bin/env node
/**
 * Import-conflict integration tests — fully self-contained.
 *
 * The suite creates its OWN fixtures (ids 8000-8099, below the seed id
 * range so the importer's setval never bumps a sequence) and deletes ONLY
 * the rows it created. Nothing from the real import or seed is touched,
 * reused, or renamed.
 *
 * Scenarios:
 *   A. Guest id, same name, no credential overlap -> import ABORTS
 *      (matching names do not prove it is the same visitor).
 *   B. Guest id, different name, no credential overlap -> import ABORTS.
 *   C. Question id, same title, different details/topic -> question kept
 *      (admin edits win) but its new answers are NOT attached
 *      (matching titles do not prove it is the same question).
 *   D. Name taken by another guest -> import renamed <name>-imported-N,
 *      never merged; the probe question keeps the renamed owner.
 *   E. Missing owner -> import fails loudly.
 *   F. Rerun with credential overlap -> same visitor proven, all skipped.
 *   G. Dry-run of a conflicting dataset aborts and writes nothing.
 *
 * Requires DATABASE_URL (reads .env.local/.env) and a migrated database.
 */

import { spawnSync } from "node:child_process";
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = join(__dirname, "..");
const DATA_DIR = join(__dirname, "test-data");

// Fixed, safely-out-of-the-way ids owned by this suite.
const T = {
  guest: 8001,
  question: 8002,
  answer: 8003,
  renameGuest: 8004,
  renameQuestion: 8005,
  orphanQuestion: 8006,
};
const HASH_A = "aaaa4444aaaa4444aaaa4444aaaa4444aaaa4444aaaa4444aaaa4444aaaa4444";
const HASH_B = "bbbb4444bbbb4444bbbb4444bbbb4444bbbb4444bbbb4444bbbb4444bbbb4444";
const HASH_C = "cccc4444cccc4444cccc4444cccc4444cccc4444cccc4444cccc4444cccc4444";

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

const writeCase = (name, files, { dryRun = false } = {}) => {
  const dir = join(DATA_DIR, name);
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(dir, { recursive: true });
  const merged = {
    "guests.json": [],
    "qa.json": [],
    "projects.json": [],
    "blog-posts.json": [],
    "contact-submissions.json": [],
    ...files,
  };
  for (const [file, rows] of Object.entries(merged)) {
    writeFileSync(join(dir, file), `${JSON.stringify(rows, null, 2)}\n`);
  }
  return {
    status: (() => {
      const result = spawnSync(
        process.execPath,
        [join(ROOT, "scripts", "import-json-to-db.mjs"), "--dir", dir, ...(dryRun ? ["--dry-run"] : [])],
        { cwd: ROOT, encoding: "utf8" }
      );
      return { code: result.status, out: result.stderr + result.stdout };
    })(),
  };
};

const counts = async () => ({
  guests: await prisma.guest.count(),
  questions: await prisma.question.count(),
  answers: await prisma.answer.count(),
  projects: await prisma.project.count(),
  blogPosts: await prisma.blogPost.count(),
  contacts: await prisma.contactSubmission.count(),
});

// ---- fixtures owned (and cleaned up) by this suite ----
// Every fixture row carries a recognizable signature. Cleanup only
// deletes rows whose id is in the suite range AND whose content matches
// the signature — pre-existing data is never deleted, even if a foreign
// row somehow landed in the range.
const created = { guestIds: [], questionIds: [], answerIds: [] };
const SUITE_GUEST_PREFIX = "conflict-suite-";
const cleanup = async () => {
  const guestIds = [...new Set([T.guest, T.renameGuest, ...created.guestIds])];
  const questionIds = [
    ...new Set([T.question, T.renameQuestion, T.orphanQuestion, 8010, ...created.questionIds]),
  ];
  const answerIds = [...new Set([T.answer, 8011, ...created.answerIds])];
  // Fetch then filter by signature before deleting anything.
  const guestRows = await prisma.guest.findMany({
    where: { ownerId: { in: guestIds }, guestName: { startsWith: SUITE_GUEST_PREFIX } },
    select: { ownerId: true },
  });
  const questionRows = await prisma.question.findMany({
    where: { id: { in: questionIds }, OR: [
      { title: { startsWith: "Conflict suite" } },
      { title: { startsWith: "Rename probe" } },
      { title: { startsWith: "Orphan probe" } },
      { title: { startsWith: "Imposter probe" } },
      { details: "probe" },
    ] },
    select: { id: true },
  });
  const answerRows = await prisma.answer.findMany({
    where: { id: { in: answerIds }, OR: [
      { details: { startsWith: "Original answer from the conflict suite" } },
      { details: { startsWith: "Probe answer" } },
      { details: "probe" },
    ] },
    select: { id: true },
  });
  if (answerRows.length > 0) {
    await prisma.answer.deleteMany({
      where: { id: { in: answerRows.map((row) => row.id) } },
    });
  }
  if (questionRows.length > 0) {
    await prisma.question.deleteMany({
      where: { id: { in: questionRows.map((row) => row.id) } },
    });
  }
  if (guestRows.length > 0) {
    await prisma.guest.deleteMany({
      where: { ownerId: { in: guestRows.map((row) => row.ownerId) } },
    });
  }
  return {
    guests: guestRows.length,
    questions: questionRows.length,
    answers: answerRows.length,
  };
};

try {
  await cleanup(); // leftover from a crashed previous run, if any

  await prisma.guest.create({
    data: {
      ownerId: T.guest,
      guestName: "conflict-suite-original",
      credentialHashes: [HASH_A],
    },
  });
  created.guestIds.push(T.guest);
  await prisma.question.create({
    data: {
      id: T.question,
      title: "Conflict suite question",
      details: "Original details from the conflict suite.",
      topic: "suite",
      ownerId: T.guest,
    },
  });
  created.questionIds.push(T.question);
  await prisma.answer.create({
    data: {
      id: T.answer,
      details: "Original answer from the conflict suite.",
      questionId: T.question,
      ownerId: T.guest,
    },
  });
  created.answerIds.push(T.answer);

  // A decoy that mimics "probe" content but was NOT created by this
  // suite's importer cases — cleanup must leave it completely alone.
  await prisma.question.deleteMany({
    where: { id: 8098, title: { startsWith: "Foreign probe decoy" } },
  });
  await prisma.guest.deleteMany({
    where: { ownerId: 8099, guestName: { startsWith: "conflict-suite-DECOY" } },
  });
  await prisma.guest.create({
    data: {
      ownerId: 8099,
      guestName: "conflict-suite-DECOY-foreign",
      credentialHashes: ["dead0000dead0000dead0000dead0000dead0000dead0000dead0000dead0000"],
    },
  });
  await prisma.question.create({
    data: {
      id: 8098,
      title: "Foreign probe decoy row",
      details: "probe",
      topic: "probe",
      ownerId: 8099,
    },
  });

  // Position = the next id the Guest sequence will hand out.
  const guestSeqNext = async () => {
    const nameRows = await prisma.$queryRawUnsafe(
      `SELECT pg_get_serial_sequence('"Guest"', 'ownerId') AS seq`
    );
    const seqName = nameRows[0]?.seq;
    if (!seqName) {
      return null;
    }
    const state = await prisma.$queryRawUnsafe(
      `SELECT last_value, is_called FROM ${seqName}`
    );
    const lastValue = Number(state[0]?.last_value ?? 1);
    const isCalled = Boolean(state[0]?.is_called);
    return isCalled ? lastValue + 1 : lastValue;
  };
  const seqAtStart = await guestSeqNext();

  const before = await counts();

  // ---- A. same name, no credential overlap -> ABORT ----
  {
    const run = writeCase("guest-same-name", {
      "guests.json": [
        {
          ownerId: T.guest,
          guestName: "conflict-suite-original",
          credentialHashes: [HASH_B],
        },
      ],
    });
    check("A1: import aborts (exit 1)", run.status.code === 1, `exit ${run.status.code}`);
    check(
      "A2: message says identity is unclear (names prove nothing)",
      /identity unclear/i.test(run.status.out)
    );
    const guest = await prisma.guest.findUnique({ where: { ownerId: T.guest } });
    check("A3: fixture guest untouched", guest?.guestName === "conflict-suite-original" && guest?.credentialHashes.length === 1 && guest?.credentialHashes[0] === HASH_A);
    check("A4: nothing written", JSON.stringify(await counts()) === JSON.stringify(before));
  }

  // ---- B. different name, no credential overlap -> ABORT ----
  {
    const run = writeCase("guest-different-person", {
      "guests.json": [
        {
          ownerId: T.guest,
          guestName: "conflict-suite-imposter",
          credentialHashes: [HASH_B],
        },
      ],
      "qa.json": [
        {
          id: 8010,
          ownerId: T.guest,
          title: "Imposter probe",
          details: "probe",
          topic: "probe",
          createdAt: "2026-12-08T00:00:00.000Z",
          answers: [],
        },
      ],
    });    check("B1: import aborts (exit 1)", run.status.code === 1, `exit ${run.status.code}`);
    const question = await prisma.question.findUnique({ where: { id: T.question } });
    check("B2: fixture question untouched", question?.title === "Conflict suite question");
    check("B3: imposter question not created", !(await prisma.question.findUnique({ where: { id: 8010 } })));
    check("B4: nothing written", JSON.stringify(await counts()) === JSON.stringify(before));
  }

  // ---- C. same title, different details/topic -> answer NOT attached ----
  {
    const run = writeCase("question-same-title", {
      "guests.json": [
        {
          ownerId: T.guest,
          guestName: "conflict-suite-original",
          credentialHashes: [HASH_A],
        },
      ],
      "qa.json": [
        {
          id: T.question,
          ownerId: T.guest,
          title: "Conflict suite question",
          details: "Edited details — is this really the same question?",
          topic: "suite",
          createdAt: "2026-12-08T00:00:00.000Z",
          answers: [
            {
              id: 8011,
              ownerId: T.guest,
              details: "Probe answer that must not attach.",
              createdAt: "2026-12-08T00:00:00.000Z",
            },
          ],
        },
      ],
    });
    check("C1: import completes with warnings (exit 0)", run.status.code === 0, `exit ${run.status.code}`);
    check("C2: warns the answer was not attached", /NOT attached/i.test(run.status.out));
    const question = await prisma.question.findUnique({ where: { id: T.question } });
    check(
      "C3: fixture question keeps its original content",
      question?.details === "Original details from the conflict suite."
    );
    check("C4: probe answer not created", !(await prisma.answer.findUnique({ where: { id: 8011 } })));
    check("C5: nothing written", JSON.stringify(await counts()) === JSON.stringify(before));
  }

  // ---- D. name taken by another guest -> rename, never merge ----
  {
    const run = writeCase("name-taken", {
      "guests.json": [
        {
          ownerId: T.renameGuest,
          guestName: "conflict-suite-original",
          credentialHashes: [HASH_C],
        },
      ],
      "qa.json": [
        {
          id: T.renameQuestion,
          ownerId: T.renameGuest,
          title: "Rename probe question",
          details: "probe",
          topic: "probe",
          createdAt: "2026-12-08T00:00:00.000Z",
          answers: [],
        },
      ],
    });
    check("D1: import succeeds (exit 0)", run.status.code === 0, `exit ${run.status.code}`);
    check("D2: rename warning printed", /renamed to/i.test(run.status.out));
    const renamed = await prisma.guest.findUnique({ where: { ownerId: T.renameGuest } });
    check(
      "D3: import guest renamed with its own credentials",
      renamed?.guestName === "conflict-suite-original-imported-1" && renamed?.credentialHashes[0] === HASH_C
    );
    const probe = await prisma.question.findUnique({ where: { id: T.renameQuestion } });
    check("D4: probe question keeps the renamed owner", probe?.ownerId === T.renameGuest);
    const original = await prisma.guest.findUnique({ where: { ownerId: T.guest } });
    check("D5: original fixture guest untouched (no merge)", original?.credentialHashes[0] === HASH_A);
    created.guestIds.push(T.renameGuest);
    created.questionIds.push(T.renameQuestion);
  }

  // ---- E. missing owner -> fail loudly ----
  {
    const baseline = await counts();
    const run = writeCase("missing-owner", {
      "qa.json": [
        {
          id: T.orphanQuestion,
          ownerId: 777777,
          title: "Orphan probe",
          details: "probe",
          topic: "probe",
          createdAt: "2026-12-08T00:00:00.000Z",
          answers: [],
        },
      ],
    });
    check("E1: import aborts (exit 1)", run.status.code === 1, `exit ${run.status.code}`);
    check("E2: message names the missing owner", /references guest/i.test(run.status.out));
    check("E3: nothing written", JSON.stringify(await counts()) === JSON.stringify(baseline));
  }

  // ---- E2. owner exists ONLY in the database (not in the import) -> ABORT ----
  // Even a perfectly matching existing guest proves nothing: the import
  // carries no recovery credentials to compare against it.
  {
    const dbOnlyGuestId = 8012;
    await prisma.guest.create({
      data: {
        ownerId: dbOnlyGuestId,
        guestName: "conflict-suite-dbonly",
        credentialHashes: ["beef0000beef0000beef0000beef0000beef0000beef0000beef0000beef0000"],
      },
    });
    created.guestIds.push(dbOnlyGuestId);
    const baseline = await counts();
    const run = writeCase("db-only-owner", {
      "qa.json": [
        {
          id: 8013,
          ownerId: dbOnlyGuestId,
          title: "Conflict suite db-only owner",
          details: "probe",
          topic: "probe",
          createdAt: "2026-12-08T00:00:00.000Z",
          answers: [],
        },
      ],
    });
    check("E2a: import aborts (exit 1)", run.status.code === 1, `exit ${run.status.code}`);
    check(
      "E2b: message says ownership cannot be proven",
      /ownership cannot be proven/i.test(run.status.out)
    );
    const question = await prisma.question.findUnique({ where: { id: 8013 } });
    check("E2c: question not created", question === null);
    check("E2d: nothing written", JSON.stringify(await counts()) === JSON.stringify(baseline));
  }

  // ---- F. rerun with credential overlap -> same visitor, all skipped ----
  {
    const baseline = await counts();
    const run = writeCase("rerun-verified", {
      "guests.json": [
        {
          ownerId: T.guest,
          guestName: "conflict-suite-original",
          credentialHashes: [HASH_A],
        },
      ],
      "qa.json": [
        {
          id: T.question,
          ownerId: T.guest,
          title: "Conflict suite question",
          details: "Original details from the conflict suite.",
          topic: "suite",
          createdAt: "2026-12-08T00:00:00.000Z",
          answers: [],
        },
      ],
    });
    check("F1: rerun exits 0", run.status.code === 0, `exit ${run.status.code}`);
    check("F2: nothing written on rerun", JSON.stringify(await counts()) === JSON.stringify(baseline));
  }

  // ---- G. dry-run of a conflicting dataset aborts and writes nothing ----
  {
    const baseline = await counts();
    const run = writeCase("dry-run-conflict", {
      "guests.json": [
        {
          ownerId: T.guest,
          guestName: "conflict-suite-original",
          credentialHashes: [HASH_B],
        },
      ],
    }, { dryRun: true });
    check("G1: dry-run refuses unclear identity (exit 1)", run.status.code === 1, `exit ${run.status.code}`);
    check("G2: nothing written by dry-run", JSON.stringify(await counts()) === JSON.stringify(baseline));
  }

  // ---- H. missing or malformed recovery credentials abort ----
  {
    const baseline = await counts();
    const noCreds = writeCase("guest-no-credentials", {
      "guests.json": [
        {
          ownerId: 8020,
          guestName: "conflict-suite-nocreds",
          credentialHashes: [],
        },
      ],
    });
    check("H1: guest without credentials aborts (exit 1)", noCreds.status.code === 1, `exit ${noCreds.status.code}`);
    check(
      "H2: message names the missing recovery credentials",
      /no recovery credentials/i.test(noCreds.status.out)
    );
    const malformed = writeCase("guest-malformed-credentials", {
      "guests.json": [
        {
          ownerId: 8021,
          guestName: "conflict-suite-malformed",
          credentialHashes: ["not-a-hash"],
        },
      ],
    });
    check("H3: malformed credential hash aborts (exit 1)", malformed.status.code === 1, `exit ${malformed.status.code}`);
    check(
      "H4: message names the malformed hash",
      /malformed credential hash/i.test(malformed.status.out)
    );
    const guest = await prisma.guest.findUnique({ where: { ownerId: 8020 } });
    check("H5: credential-less guest not created", guest === null);
    check("H6: nothing written", JSON.stringify(await counts()) === JSON.stringify(baseline));
  }

  // ---- I. malformed emails and links refuse their row, import continues ----
  {
    const baseline = await counts();
    const run = writeCase("malformed-values", {
      "projects.json": [
        {
          id: 8030,
          slug: "conflict-suite-bad-link",
          title: "Conflict suite bad link",
          tagline: "probe",
          description: "probe",
          tech: [],
          repo: "not a url",
          demo: "https://example.com bad",
        },
      ],
      "contact-submissions.json": [
        {
          id: 8031,
          name: "Conflict Suite",
          email: "not-an-email",
          message: "probe",
          submittedAt: "2026-12-08T00:00:00.000Z",
        },
        {
          id: 8032,
          name: "Conflict Suite 2",
          email: "x@y.!",
          message: "probe",
          submittedAt: "2026-12-08T00:00:00.000Z",
        },
      ],
    });
    check("I1: import completes with warnings (exit 0)", run.status.code === 0, `exit ${run.status.code}`);
    check("I2: warns about the malformed link", /not a valid http\(s\) URL/i.test(run.status.out));
    check("I3: warns about the malformed email", /not a valid email address/i.test(run.status.out));
    check("I4: link with a space rejected", /"https:\/\/example\.com bad" is not a valid/.test(run.status.out));
    check("I5: punctuated domain label rejected", /"x@y\.!" is not a valid/.test(run.status.out));
    const project = await prisma.project.findUnique({ where: { id: 8030 } });
    check("I6: malformed-link project not created", project === null);
    const contact = await prisma.contactSubmission.findUnique({ where: { id: 8031 } });
    check("I7: malformed-email contact not created", contact === null);
    const contact2 = await prisma.contactSubmission.findUnique({ where: { id: 8032 } });
    check("I8: x@y.! contact not created", contact2 === null);
    check("I9: nothing written", JSON.stringify(await counts()) === JSON.stringify(baseline));
  }

  // ---- J. cleanup safety: decoy "probe" rows and sequences survive ----
  {
    const seqNow = await guestSeqNext();
    check(
      "J1: Guest sequence never moved backwards",
      seqNow === null || seqNow >= (seqAtStart ?? 0),
      `start ${seqAtStart} -> now ${seqNow}`
    );
    check(
      "J2: Guest sequence advanced past every suite id",
      seqNow === null || seqNow > Math.max(T.guest, T.renameGuest),
      `next ${seqNow}`
    );
  }

  console.log(`\n${passed} passed, ${failed} failed`);
  process.exitCode = failed > 0 ? 1 : 0;
} finally {
  const removed = await cleanup();
  console.log(
    `cleanup: removed ${removed.guests} suite-owned guest(s), ${removed.questions} question(s), ${removed.answers} answer(s) — no other rows touched`
  );
  const decoyGuest = await prisma.guest.findUnique({ where: { ownerId: 8099 } });
  const decoyQuestion = await prisma.question.findUnique({ where: { id: 8098 } });
  if (decoyGuest && decoyQuestion) {
    console.log("cleanup safety: decoy foreign probe rows SURVIVED cleanup");
  } else {
    console.log("FAIL - cleanup deleted rows it did not create (decoy gone)");
    process.exitCode = 1;
  }
  // The decoy is suite-created too — remove it now that the safety check
  // is done (signature-guarded, like every other cleanup).
  await prisma.question.deleteMany({
    where: { id: 8098, title: { startsWith: "Foreign probe decoy" } },
  });
  await prisma.guest.deleteMany({
    where: { ownerId: 8099, guestName: { startsWith: "conflict-suite-DECOY" } },
  });
  await prisma.$disconnect();
}
