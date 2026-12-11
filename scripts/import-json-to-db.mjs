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
//   Every answer must reference a question that exists in the import set
//   or the database, and its ownerId must resolve to a real guest — no
//   post or answer can ever land on the wrong person or question.
// - Preserves ids/URLs: rows insert with their original ids, then every
//   id sequence is bumped with setval so later inserts cannot collide.
// - Insert-if-absent: reruns skip rows that already exist, so admin edits
//   are never overwritten. Conflicting identities (slug or guest name
//   taken by a different row) are skipped with a warning, never merged.
// - Atomic: the entire import (guests, content, sequence bumps) runs in
//   ONE database transaction — either everything imports or nothing does.
// - --dry-run performs the FULL validation and conflict checks but writes
//   NOTHING (no create, no update, no sequence bump).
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
    validateGuestCredentials({
      id,
      guestName: String(guest.guestName),
      credentialHashes: guest.credentialHashes,
    });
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
        questionId: qId, // always the question it is nested under in qa.json
        [GUEST_ID_FIELD]: aOwner,
        createdAt: aCreatedAt,
        updatedAt: parseDate(answer.updatedAt, aCreatedAt),
      });
    }
  }
  return { questions, answers };
}

// A credential hash is a sha256 hex digest — the recovery credential and
// the qa_guest cookie credential are both stored this way. Malformed
// entries make guest identity unverifiable, so the import refuses them.
const CREDENTIAL_HASH_PATTERN = /^[0-9a-f]{64}$/;

function validateGuestCredentials(guest) {
  if (guest.id === 0) {
    return; // reserved curator identity — created on demand, no credentials
  }
  const hashes = guest.credentialHashes;
  if (!Array.isArray(hashes) || hashes.length === 0) {
    throw new Error(
      `Guest ${guest.id} ("${guest.guestName}") has no recovery credentials — identity cannot be verified against the database. Import aborted.`
    );
  }
  for (const hash of hashes) {
    if (typeof hash !== "string" || !CREDENTIAL_HASH_PATTERN.test(hash)) {
      throw new Error(
        `Guest ${guest.id} ("${guest.guestName}") has a malformed credential hash (${JSON.stringify(hash)}) — expected a sha256 hex digest. Import aborted.`
      );
    }
  }
}

// Same rules as lib/contactStore.js — a contact submission with a
// malformed email is rejected by the API, so the import refuses it too.
const DOMAIN_LABEL_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/i;
const LOCAL_PART_PATTERN = /^[a-zA-Z0-9!#$%&'*+\-/=?^_`{|}~]+(?:\.[a-zA-Z0-9!#$%&'*+\-/=?^_`{|}~]+)*$/;

function isValidContactEmail(value) {
  if (/\s/.test(value)) {
    return false;
  }
  const parts = value.split("@");
  if (parts.length !== 2) {
    return false;
  }
  const [local, domain] = parts;
  if (!LOCAL_PART_PATTERN.test(local)) {
    return false;
  }
  const labels = domain.split(".");
  if (labels.length < 2) {
    return false;
  }
  return labels.every((label) => DOMAIN_LABEL_PATTERN.test(label));
}

// Real URL parsing, not a regex on the shape: the string must parse as
// an absolute http(s) URL with a hostname. Raw whitespace anywhere fails
// (WHATWG URL would otherwise silently encode it), invalid ports fail
// ("https://example.com:bad" throws), and non-http schemes fail. Hosts
// without dots ("http://localhost:3000") are valid.
function isValidHttpUrl(value) {
  if (typeof value !== "string" || !value.trim() || /\s/.test(value)) {
    return false;
  }
  let url;
  try {
    url = new URL(value);
  } catch {
    return false;
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    return false;
  }
  return url.hostname.length > 0;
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

async function main() {
  console.log(`Importing from: ${dataDir}${dryRun ? " (dry run — read-only validation)" : ""}`);

  // Parse and validate EVERYTHING before touching the database, so a bad
  // file fails before any row is written.
  const guests = prepareGuests(readJson("guests.json"));
  const { questions, answers } = prepareQuestions(readJson("qa.json"));
  const projects = prepareContentRows(readJson("projects.json"), "Project");
  const posts = prepareContentRows(readJson("blog-posts.json"), "BlogPost");
  const contacts = prepareContentRows(readJson("contact-submissions.json"), "Contact", {
    withDates: true,
  });

  const guestIds = new Set(guests.map((guest) => guest.id));
  const questionIds = new Set(questions.map((question) => question.id));
  const warnings = [];
  const invalidContactIds = new Set();
  const invalidProjectIds = new Set();
  for (const contact of contacts) {
    if (
      typeof contact.email !== "string" ||
      !isValidContactEmail(contact.email.trim())
    ) {
      invalidContactIds.add(contact.id);
      warnings.push(
        `Contact ${contact.id} skipped: email ${JSON.stringify(contact.email)} is not a valid email address.`
      );
    }
  }
  for (const project of projects) {
    for (const field of ["repo", "demo"]) {
      const value = project[field];
      if (value && !isValidHttpUrl(String(value).trim())) {
        invalidProjectIds.add(project.id);
        warnings.push(
          `Project ${project.id} skipped: ${field} link ${JSON.stringify(value)} is not a valid http(s) URL.`
        );
      }
    }
  }
  const counts = {};
  for (const label of ["Guest", "Question", "Answer", "Project", "BlogPost", "Contact"]) {
    counts[label] = { inserted: 0, skipped: 0 };
  }

  const runImport = async (db) => {
    // ---- Ownership pre-validation (runs before ANY write, both modes) ----
    // Every ownerId on a question/answer must resolve to a guest in THIS
    // import (whose recovery credentials were validated) or to the curator
    // (ownerId 0). A guest that exists only in the database proves nothing
    // — the import carries no credentials to compare, so ownership cannot
    // be verified and the import fails instead of guessing.
    const ownerIds = [
      ...new Set(
        [...questions, ...answers].map((row) => row[GUEST_ID_FIELD])
      ),
    ];
    const missingOwners = [];
    for (const ownerId of ownerIds) {
      if (ownerId === 0 || guestIds.has(ownerId)) {
        continue;
      }
      missingOwners.push(ownerId);
    }
    if (missingOwners.length > 0) {
      throw new Error(
        `qa.json references guest ${GUEST_ID_FIELD}s that are not in guests.json (${missingOwners.join(", ")}). Ownership cannot be proven for guests missing from the import — import aborted. Add the guest (with valid recovery credentials) to guests.json or fix the ownerId.`
      );
    }

    // Every answer must attach to a question that exists in this import or
    // the database — an answer can never be orphaned onto a wrong question.
    const missingQuestions = [];
    for (const answer of answers) {
      if (questionIds.has(answer.questionId)) {
        continue;
      }
      const existing = await db.question.findUnique({
        where: { id: answer.questionId },
      });
      if (!existing && !missingQuestions.includes(answer.questionId)) {
        missingQuestions.push(answer.questionId);
      }
    }
    if (missingQuestions.length > 0) {
      throw new Error(
        `qa.json has answers referencing question ids that are neither in qa.json nor in the database: ${missingQuestions.join(", ")}. Import aborted.`
      );
    }

    // Identity pre-validation for guests that already exist (before ANY
    // write): the DB guest and the import guest must share a credential
    // hash — matching names prove nothing (names are cosmetic and get
    // renamed on collision). ownerId 0 is the reserved curator identity
    // and is exempt (it is created on demand with no credentials).
    for (const guest of guests) {
      if (guest.id === 0) {
        continue;
      }
      const existing = await db.guest.findUnique({
        where: { [GUEST_ID_FIELD]: guest.id },
      });
      if (!existing) {
        continue;
      }
      const overlap = guest.credentialHashes.filter((hash) =>
        existing.credentialHashes.includes(hash)
      );
      if (overlap.length === 0) {
        throw new Error(
          `Import aborted: guest ${GUEST_ID_FIELD} ${guest.id} — identity unclear. The database guest ("${existing.guestName}") shares no credential hash with the import ("${guest.guestName}"); matching names do not prove it is the same visitor. Refusing to hand the imported posts to the existing guest.`
        );
      }
    }

    // ---- 1. Guests first (identity anchors) ----
    for (const guest of guests) {
      const existing = await db.guest.findUnique({
        where: { [GUEST_ID_FIELD]: guest.id },
      });
      if (existing) {
        // Same visitor (credential overlap proven above) — skip.
        counts.Guest.skipped += 1;
        continue;
      }
      let guestName = guest.guestName;
      let suffix = 0;
      for (;;) {
        const clashing = await db.guest.findUnique({ where: { guestName } });
        if (!clashing || clashing[GUEST_ID_FIELD] === guest.id) {
          break;
        }
        // Name taken by a DIFFERENT guest: rename the import (identity =
        // ownerId + credentials; the name is cosmetic). Never merge.
        suffix += 1;
        guestName = `${guest.guestName}-imported-${suffix}`;
        warnings.push(
          `Guest ${guest.id} renamed to "${guestName}" (name taken by guest ${clashing[GUEST_ID_FIELD]})`
        );
      }
      if (dryRun) {
        counts.Guest.inserted += 1;
        continue;
      }
      await db.guest.create({
        data: {
          [GUEST_ID_FIELD]: guest.id,
          guestName,
          credentialHashes: guest.credentialHashes,
          createdAt: guest.createdAt,
        },
      });
      counts.Guest.inserted += 1;
    }

    // ---- 2. The curator (ownerId 0) anchors seed/curated Q&A content ----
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
      if (!dryRun) {
        await db.guest.create({
          data: { [GUEST_ID_FIELD]: 0, guestName: curatorName, credentialHashes: [] },
        });
      }
      counts.Guest.inserted += 1;
    }

    // ---- 3. Q&A: questions then their answers, ids preserved ----
    // A question id that already exists is skipped (admin edits win), but its identity is
    // corroborated on ALL fields (title + details + topic + owner):
    // matching titles alone prove nothing. If anything differs, the
    // database question is a DIFFERENT question as far as this import can
    // tell — new answers from the import are NOT attached to it.
    const trustedQuestionIds = new Set();
    for (const question of questions) {
      const existing = await db.question.findUnique({ where: { id: question.id } });
      if (existing) {
        counts.Question.skipped += 1;
        const sameQuestion =
          existing.title === question.title &&
          existing.details === question.details &&
          existing.topic === question.topic &&
          existing[GUEST_ID_FIELD] === question[GUEST_ID_FIELD];
        if (!sameQuestion) {
          warnings.push(
            `Question ${question.id} skipped: the database question differs from the import (title/details/topic/owner) — keeping the database (admin edits win). Its new answers from this import will NOT be attached.`
          );
        } else {
          trustedQuestionIds.add(question.id);
        }
        continue;
      }
      if (!dryRun) {
        await db.question.create({ data: question });
      }
      trustedQuestionIds.add(question.id);
      counts.Question.inserted += 1;
    }
    for (const answer of answers) {
      if (await db.answer.findUnique({ where: { id: answer.id } })) {
        counts.Answer.skipped += 1;
        continue;
      }
      if (!trustedQuestionIds.has(answer.questionId)) {
        warnings.push(
          `Answer ${answer.id} NOT attached: question ${answer.questionId} already belongs to a different question in the database — refusing to give the answer to the wrong question.`
        );
        continue;
      }
      if (!dryRun) {
        await db.answer.create({ data: answer });
      }
      counts.Answer.inserted += 1;
    }

    // ---- 4. Slug-keyed content and contacts ----
    for (const [rows, model, label, invalidIds] of [
      [projects, "project", "Project", invalidProjectIds],
      [posts, "blogPost", "BlogPost", new Set()],
      [contacts, "contactSubmission", "Contact", invalidContactIds],
    ]) {
      for (const row of rows) {
        if (invalidIds.has(row.id)) {
          // Malformed link/email — already warned during pre-validation.
          counts[label].skipped += 1;
          continue;
        }
        if (await db[model].findUnique({ where: { id: row.id } })) {
          counts[label].skipped += 1;
          continue;
        }
        if (row.slug && (await db[model].findUnique({ where: { slug: row.slug } }))) {
          warnings.push(
            `${label} ${row.id} skipped: slug "${row.slug}" already belongs to a different row`
          );
          continue;
        }
        if (!dryRun) {
          await db[model].create({ data: row });
        }
        counts[label].inserted += 1;
      }
    }

    // ---- 5. Bump every id sequence past the imported ids ----
    // GREATEST includes the sequence's CURRENT position: if rows above the
    // remaining max were deleted, a plain max-id setval would move the
    // counter backwards and future inserts could reuse ids that are still
    // referenced elsewhere. The counter never moves backwards. The read
    // of max(id), the read of the sequence position, and the setval all
    // happen in ONE statement, and the brief ACCESS EXCLUSIVE lock keeps
    // a concurrent post's nextval from landing between those reads and
    // the setval — the counter can never land behind an id a poster just
    // took while the import is running.
    if (!dryRun) {
      for (const table of ["Guest", "Question", "Answer", "Project", "BlogPost", "ContactSubmission"]) {
        const idColumn = table === "Guest" ? "ownerId" : "id";
        const seqRows = await db.$queryRawUnsafe(
          `SELECT pg_get_serial_sequence('"${table}"', '${idColumn}') AS seq`
        );
        const seqName = seqRows[0]?.seq;
        if (!seqName) {
          continue;
        }
        await db.$executeRawUnsafe(`LOCK TABLE "${table}" IN ACCESS EXCLUSIVE MODE`);
        await db.$executeRawUnsafe(
          `SELECT setval('${seqName}'::regclass, GREATEST(
             (SELECT COALESCE(MAX("${idColumn}"), 0) FROM "${table}"),
             (SELECT CASE WHEN is_called THEN last_value ELSE last_value - 1 END FROM ${seqName}),
             1
           ), true)`
        );
      }
    }
  };

  // Dry-run executes the same validation and conflict checks read-only
  // against the live DB; the real run wraps everything in ONE transaction.
  if (dryRun) {
    await runImport(prisma);
  } else {
    await prisma.$transaction((tx) => runImport(tx));
  }

  console.log(
    dryRun
      ? "Dry run complete — nothing was written."
      : "Import complete."
  );
  for (const [label, c] of Object.entries(counts)) {
    console.log(`  ${label}: ${c.inserted} inserted, ${c.skipped} skipped`);
  }
  if (warnings.length > 0) {
    console.log("Warnings:");
    for (const warning of warnings) {
      console.log(`  ! ${warning}`);
    }
  }
}

main()
  .catch((error) => {
    console.error("Import failed:", error?.message ?? error);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
