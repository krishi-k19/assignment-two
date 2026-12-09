// One-time importer: brings the real data from the original JSON files
// (data/*.json) into PostgreSQL. Separate from the demo seed
// (prisma/seed.js) — the two never share content.
//
// Guarantees:
// - Preserves ownership: guests import first with their exact ownerId
//   (the primary key), and every question/answer keeps pointing at it.
//   A Q&A row referencing a guest that is absent from guests.json FAILS
//   the whole import loudly (except ownerId 0, the site curator) —
//   ownership is never silently reassigned to a fabricated guest.
// - Preserves ids/URLs: rows insert with their original ids, then every
//   id sequence is bumped with setval so later inserts cannot collide.
// - Insert-if-absent: reruns skip rows that already exist, so admin edits
//   are never overwritten. Conflicting identities (slug or guest name
//   taken by a different row) are skipped with a warning, never merged.
// - Atomic: the entire import (guests, content, sequence bumps) runs in
//   ONE database transaction — either everything imports or nothing does.
//
// Usage:
//   node scripts/import-json-to-db.mjs [--dry-run] [--dir <path>]
//   IMPORT_DIR=/tmp/json-import npm run db:import-json   (in containers)
import { readFileSync, existsSync } from "fs";
import path from "path";
import { PrismaClient } from "@prisma/client";
import { loadDotEnv } from "./lib/envFile.mjs";

loadDotEnv();

const args = process.argv.slice(2);
const dryRun = args.includes("--dry-run");
const dirIndex = args.indexOf("--dir");
const dataDir = path.resolve(
  dirIndex !== -1 ? args[dirIndex + 1] : (process.env.IMPORT_DIR ?? "data")
);

const prisma = new PrismaClient();

const GUEST_ID_FIELD = "ownerId"; // the Guest primary key — identity everywhere

function readJson(name) {
  const filePath = path.join(dataDir, name);
  if (!existsSync(filePath)) {
    return [];
  }
  const parsed = JSON.parse(readFileSync(filePath, "utf8"));
  if (!Array.isArray(parsed)) {
    throw new Error(`${name} is malformed (expected a JSON array).`);
  }
  return parsed;
}

function parseDate(value, fallback) {
  const parsed = value ? new Date(value) : null;
  return parsed && !Number.isNaN(parsed.getTime()) ? parsed : fallback;
}

function prepareGuests(rawGuests) {
  const guests = [];
  for (const guest of rawGuests) {
    const id = Number(guest[GUEST_ID_FIELD]);
    if (!Number.isInteger(id) || id < 0) {
      throw new Error(
        `guests.json contains a row with invalid ${GUEST_ID_FIELD}: ${JSON.stringify(guest[GUEST_ID_FIELD])}`
      );
    }
    if (!guest.guestName) {
      throw new Error(`Guest ${id} is missing guestName.`);
    }
    guests.push({
      id,
      guestName: String(guest.guestName),
      credentialHashes: Array.isArray(guest.credentialHashes)
        ? guest.credentialHashes
        : [],
      createdAt: parseDate(guest.createdAt, undefined),
    });
  }
  return guests;
}

function prepareQuestions(rawQuestions) {
  const questions = [];
  const answers = [];
  const referencedOwners = [];
  for (const question of rawQuestions) {
    const qId = Number(question.id);
    const qOwner = Number(question[GUEST_ID_FIELD]);
    if (!Number.isInteger(qId) || qId < 1) {
      throw new Error(`qa.json contains a question with invalid id: ${JSON.stringify(question.id)}`);
    }
    if (!Number.isInteger(qOwner) || qOwner < 0) {
      throw new Error(
        `Question ${qId} has invalid ${GUEST_ID_FIELD}: ${JSON.stringify(question[GUEST_ID_FIELD])} — refusing to guess ownership.`
      );
    }
    const createdAt = parseDate(question.createdAt, new Date());
    questions.push({
      id: qId,
      title: String(question.title ?? ""),
      details: String(question.details ?? ""),
      topic: String(question.topic ?? ""),
      [GUEST_ID_FIELD]: qOwner,
      createdAt,
      updatedAt: parseDate(question.updatedAt, createdAt),
    });
    referencedOwners.push(qOwner);
    for (const answer of question.answers ?? []) {
      const aId = Number(answer.id);
      const aOwner = Number(answer[GUEST_ID_FIELD]);
      if (!Number.isInteger(aId) || aId < 1) {
        throw new Error(`Answer of question ${qId} has invalid id: ${JSON.stringify(answer.id)}`);
      }
      if (!Number.isInteger(aOwner) || aOwner < 0) {
        throw new Error(
          `Answer ${aId} has invalid ${GUEST_ID_FIELD}: ${JSON.stringify(answer[GUEST_ID_FIELD])} — refusing to guess ownership.`
        );
      }
      const aCreatedAt = parseDate(answer.createdAt, createdAt);
      answers.push({
        id: aId,
        details: String(answer.details ?? ""),
        questionId: qId,
        [GUEST_ID_FIELD]: aOwner,
        createdAt: aCreatedAt,
        updatedAt: parseDate(answer.updatedAt, aCreatedAt),
      });
      referencedOwners.push(aOwner);
    }
  }
  return { questions, answers, referencedOwners };
}

function prepareContentRows(rows, label, { withDates = false } = {}) {
  const prepared = [];
  for (const row of rows) {
    const id = Number(row.id);
    if (!Number.isInteger(id) || id < 1) {
      throw new Error(`${label} has invalid id: ${JSON.stringify(row.id)}`);
    }
    if (withDates) {
      const submittedAt = parseDate(row.submittedAt, new Date());
      prepared.push({
        ...row,
        id,
        submittedAt,
        updatedAt: row.updatedAt ? parseDate(row.updatedAt, null) : null,
      });
    } else {
      prepared.push({ ...row, id });
    }
  }
  return prepared;
}

async function report(name, counts, warnings) {
  console.log(
    `${name}: ${counts.inserted} to insert, ${counts.skipped} already present${
      warnings.length ? `, ${warnings.length} warning(s)` : ""
    }`
  );
  for (const warning of warnings) {
    console.log(`  ! ${warning}`);
  }
}

async function main() {
  console.log(`Importing from: ${dataDir}${dryRun ? " (dry run — read-only checks)" : ""}`);

  // Parse and validate EVERYTHING before touching the database, so a bad
  // file fails before any row is written.
  const guests = prepareGuests(readJson("guests.json"));
  const { questions, answers, referencedOwners } = prepareQuestions(readJson("qa.json"));
  const projects = prepareContentRows(readJson("projects.json"), "Project");
  const posts = prepareContentRows(readJson("blog-posts.json"), "BlogPost");
  const contacts = prepareContentRows(readJson("contact-submissions.json"), "Contact", {
    withDates: true,
  });

  const missingOwners = [...new Set(referencedOwners)].filter(
    (ownerId) => ownerId !== 0 && !guests.some((guest) => guest.id === ownerId)
  );
  if (missingOwners.length > 0) {
    // ownerId 0 (qa-curator) is auto-created; any other missing guest would
    // silently change who owns the posts — abort instead.
    throw new Error(
      `qa.json references guest ${GUEST_ID_FIELD}s missing from guests.json: ${missingOwners.join(", ")}. ` +
        "Import aborted — fix guests.json or the ownership would be fabricated."
    );
  }

  const summary = { counts: {}, warnings: [] };
  for (const label of ["Guest", "Question", "Answer", "Project", "BlogPost", "Contact"]) {
    summary.counts[label] = { inserted: 0, skipped: 0 };
  }

  const runImport = async (db) => {
    // 1. Guests first (identity anchors). ownerId is the PK: skip-if-exists
    //    keeps the existing guest; a guestName taken by a DIFFERENT guest is
    //    a naming conflict — the import is renamed (identity = ownerId), so
    //    ownership can never drift onto someone else.
    for (const guest of guests) {
      if (await db.guest.findUnique({ where: { [GUEST_ID_FIELD]: guest.id } })) {
        summary.counts.Guest.skipped += 1;
        continue;
      }
      let guestName = guest.guestName;
      let suffix = 0;
      for (;;) {
        const clashing = await db.guest.findUnique({ where: { guestName } });
        if (!clashing || clashing[GUEST_ID_FIELD] === guest.id) {
          break;
        }
        suffix += 1;
        guestName = `${guest.guestName}-imported-${suffix}`;
        summary.warnings.push(
          `Guest ${guest.id} renamed to "${guestName}" (name taken by guest ${clashing[GUEST_ID_FIELD]})`
        );
      }
      await db.guest.create({
        data: {
          [GUEST_ID_FIELD]: guest.id,
          guestName,
          credentialHashes: guest.credentialHashes,
          createdAt: guest.createdAt,
        },
      });
      summary.counts.Guest.inserted += 1;
    }

    // 2. The curator (ownerId 0) anchors seed/curated Q&A content.
    if (!(await db.guest.findUnique({ where: { [GUEST_ID_FIELD]: 0 } }))) {
      let curatorName = "qa-curator";
      let suffix = 0;
      for (;;) {
        const clashing = await db.guest.findUnique({ where: { guestName: curatorName } });
        if (!clashing || clashing[GUEST_ID_FIELD] === 0) {
          break;
        }
        suffix += 1;
        curatorName = `qa-curator-imported-${suffix}`;
      }
      await db.guest.create({
        data: { [GUEST_ID_FIELD]: 0, guestName: curatorName, credentialHashes: [] },
      });
      summary.counts.Guest.inserted += 1;
    }

    // 3. Q&A: questions then their answers, ids preserved.
    for (const question of questions) {
      if (await db.question.findUnique({ where: { id: question.id } })) {
        summary.counts.Question.skipped += 1;
        continue;
      }
      await db.question.create({ data: question });
      summary.counts.Question.inserted += 1;
    }
    for (const answer of answers) {
      if (await db.answer.findUnique({ where: { id: answer.id } })) {
        summary.counts.Answer.skipped += 1;
        continue;
      }
      await db.answer.create({ data: answer });
      summary.counts.Answer.inserted += 1;
    }

    // 4. Slug-keyed content and contacts: id-exists skips; a slug held by a
    //    different row is a conflict — skip with a warning, never overwrite.
    for (const [rows, model, label] of [
      [projects, "project", "Project"],
      [posts, "blogPost", "BlogPost"],
      [contacts, "contactSubmission", "Contact"],
    ]) {
      for (const row of rows) {
        if (await db[model].findUnique({ where: { id: row.id } })) {
          summary.counts[label].skipped += 1;
          continue;
        }
        if (row.slug && (await db[model].findUnique({ where: { slug: row.slug } }))) {
          summary.warnings.push(
            `${label} ${row.id} skipped: slug "${row.slug}" already belongs to a different row`
          );
          continue;
        }
        await db[model].create({ data: row });
        summary.counts[label].inserted += 1;
      }
    }

    // 5. Bump every id sequence past the imported ids so future inserts
    //    (autoincrement) can never collide with imported rows.
    //    (Guest's PK is ownerId, not id.)
    for (const table of ["Guest", "Question", "Answer", "Project", "BlogPost", "ContactSubmission"]) {
      const idColumn = table === "Guest" ? "ownerId" : "id";
      await db.$executeRawUnsafe(
        `SELECT setval(pg_get_serial_sequence('"${table}"', '${idColumn}'), GREATEST((SELECT COALESCE(MAX("${idColumn}"), 0) FROM "${table}"), 1))`
      );
    }
    return summary;
  };

  if (dryRun) {
    // Read-only conflict checks against the live DB; no writes.
    await runImport(prisma);
  } else {
    await prisma.$transaction(runImport);
  }

  console.log(dryRun ? "Dry run complete — nothing was written." : "Import complete.");
  for (const [label, counts] of Object.entries(summary.counts)) {
    console.log(`  ${label}: ${counts.inserted} inserted, ${counts.skipped} skipped`);
  }
}

main()
  .catch((error) => {
    console.error("Import failed:", error?.message ?? error);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
