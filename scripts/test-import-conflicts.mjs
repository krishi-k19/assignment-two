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
const created = { guestIds: [], questionIds: [], answerIds: [] };
const cleanup = async () => {
  // The 8000-8099 range belongs to this suite — remove leftovers from a
  // crashed previous run as well as this run's rows. Nothing else.
  const guestIds = [...new Set([T.guest, T.renameGuest, ...created.guestIds])];
  const questionIds = [...new Set([T.question, T.renameQuestion, T.orphanQuestion, 8010, 8011, ...created.questionIds])];
  const answerIds = [...new Set([T.answer, 8011, ...created.answerIds])];
  await prisma.answer.deleteMany({ where: { id: { in: answerIds } } });
  await prisma.question.deleteMany({ where: { id: { in: questionIds } } });
  await prisma.guest.deleteMany({ where: { ownerId: { in: guestIds } } });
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
    });
    check("B1: import aborts (exit 1)", run.status.code === 1, `exit ${run.status.code}`);
    const question = await prisma.question.findUnique({ where: { id: T.question } });
    check("B2: fixture question untouched", question?.title === "Conflict suite question");
    check("B3: imposter question not created", !(await prisma.question.findUnique({ where: { id: 8010 } })));
    check("B4: nothing written", JSON.stringify(await counts()) === JSON.stringify(before));
  }

  // ---- C. same title, different details/topic -> answer NOT attached ----
  {
    const run = writeCase("question-same-title", {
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

  console.log(`\n${passed} passed, ${failed} failed`);
  process.exitCode = failed > 0 ? 1 : 0;
} finally {
  await cleanup();
  const leftGuests = await prisma.guest.count({ where: { ownerId: { in: created.guestIds } } });
  const leftQuestions = await prisma.question.count({ where: { id: { in: created.questionIds } } });
  const leftAnswers = await prisma.answer.count({ where: { id: { in: created.answerIds } } });
  if (leftGuests + leftQuestions + leftAnswers > 0) {
    console.log(`WARN: cleanup incomplete (guests ${leftGuests}, questions ${leftQuestions}, answers ${leftAnswers})`);
  } else {
    console.log("cleanup: all suite-owned rows removed");
  }
  await prisma.$disconnect();
}
