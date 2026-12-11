// Idempotent DEMO seed — clearly-labeled example rows that are separate
// from the real data imported by scripts/import-json-to-db.mjs.
//
// Rules:
// - Everything runs in ONE transaction: either all demo rows appear or
//   none do.
// - Insert-if-absent by explicit id (9000+ range): reruns skip existing
//   rows and never overwrite admin edits.
// - Never imported from data/*.json; content is self-contained here.
// - The curator guest (ownerId 0) is shared with the importer by design:
//   both mean "the site curator", so seeding and importing never mix
//   ownership.
import { PrismaClient } from "@prisma/client";
import { loadDotEnv } from "../scripts/lib/envFile.mjs";

loadDotEnv();

const prisma = new PrismaClient();

const CURATOR_ID = 0;
const CURATOR_NAME = "qa-curator";

const SEED_PROJECTS = [
  {
    id: 9001,
    slug: "demo-project-alpha",
    title: "Demo Project Alpha (seed example)",
    tagline: "A seeded demo project used to verify database setup",
    description:
      "This project was inserted by `prisma db seed` as a clearly-labeled demo example. It is separate from the real portfolio data brought in by the JSON importer. Safe to delete from the admin panel.",
    tech: ["Demo", "Seed"],
    repo: "",
    demo: "",
  },
];

const SEED_POSTS = [
  {
    id: 9001,
    slug: "demo-seed-post",
    title: "Demo Seed Post (seed example)",
    excerpt: "A seeded demo blog post used to verify database setup.",
    content:
      "This post was inserted by `prisma db seed` as a clearly-labeled demo example.\n\nIt is separate from the real blog content brought in by the JSON importer, so reruns of either command never overwrite or mix the two.",
    tags: ["Demo"],
    isPublic: true,
  },
];

const SEED_QUESTIONS = [
  {
    id: 9001,
    title: "Demo seed question: how do seeds and imports differ?",
    details:
      "This question was inserted by `prisma db seed` as a clearly-labeled demo example. Its answer below is also demo content.",
    topic: "Demo",
  },
];

const SEED_ANSWERS = [
  {
    id: 9002,
    questionId: 9001,
    details:
      "`prisma db seed` inserts the demo examples you see here, while `npm run db:import-json` imports the real portfolio data from the original JSON files. Both are insert-if-absent, so neither overwrites edits.",
  },
];

async function ensureCurator(db) {
  if (await db.guest.findUnique({ where: { ownerId: CURATOR_ID } })) {
    return { created: false, guestName: CURATOR_NAME };
  }
  // A name taken by a different guest is a naming conflict, never an
  // ownership change: the curator keeps ownerId 0 and gets a fresh name.
  let guestName = CURATOR_NAME;
  let suffix = 0;
  for (;;) {
    const clashing = await db.guest.findUnique({ where: { guestName } });
    if (!clashing || clashing.ownerId === CURATOR_ID) {
      break;
    }
    suffix += 1;
    guestName = `${CURATOR_NAME}-seed-${suffix}`;
  }
  await db.guest.create({
    data: { ownerId: CURATOR_ID, guestName, credentialHashes: [] },
  });
  return { created: true, guestName };
}

async function runSeed(db) {
  const inserted = [];
  const skipped = [];

  const curator = await ensureCurator(db);
  curator.created
    ? inserted.push(`Guest ${CURATOR_ID} (${curator.guestName})`)
    : skipped.push(`Guest ${CURATOR_ID} (${curator.guestName})`);

  for (const project of SEED_PROJECTS) {
    if (await db.project.findUnique({ where: { id: project.id } })) {
      skipped.push(`Project ${project.id}`);
    } else {
      await db.project.create({ data: project });
      inserted.push(`Project ${project.id}`);
    }
  }

  const now = new Date();
  for (const post of SEED_POSTS) {
    if (await db.blogPost.findUnique({ where: { id: post.id } })) {
      skipped.push(`BlogPost ${post.id}`);
    } else {
      await db.blogPost.create({
        data: { ...post, createdAt: now, updatedAt: now },
      });
      inserted.push(`BlogPost ${post.id}`);
    }
  }

  for (const question of SEED_QUESTIONS) {
    if (await db.question.findUnique({ where: { id: question.id } })) {
      skipped.push(`Question ${question.id}`);
      continue;
    }
    await db.question.create({
      data: {
        ...question,
        ownerId: CURATOR_ID,
        createdAt: now,
        updatedAt: now,
        answers: {
          create: SEED_ANSWERS.filter((a) => a.questionId === question.id).map(
            ({ questionId, ...answer }) => ({
              ...answer,
              ownerId: CURATOR_ID,
              createdAt: now,
              updatedAt: now,
            })
          ),
        },
      },
    });
    inserted.push(`Question ${question.id} (+answers)`);
  }

  // Keep every sequence past the seeded ids so future inserts never
  // collide with demo rows. GREATEST includes the sequence's CURRENT
  // position: the counter never moves backwards, so ids of rows that were
  // deleted earlier are never silently reused. (Guest's PK is ownerId.)
  // The read of max(id), the read of the sequence position, and the setval
  // all happen in ONE statement, and the brief ACCESS EXCLUSIVE lock keeps
  // a concurrent post's nextval from landing between those reads and the
  // setval — the counter can never land behind an id a poster just took.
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

  return { inserted, skipped };
}

async function main() {
  const { inserted, skipped } = await prisma.$transaction(runSeed);
  console.log("Seed complete.");
  console.log(`  inserted: ${inserted.length ? inserted.join(", ") : "nothing"}`);
  console.log(`  skipped (already present): ${skipped.length ? skipped.join(", ") : "nothing"}`);
}

main()
  .catch((error) => {
    console.error("Seed failed:", error?.message ?? error);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
