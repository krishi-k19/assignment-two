import { prisma } from "./prisma";

const MAX_LENGTHS = {
  title: 200,
  details: 20000,
  topic: 60,
  answer: 10000,
};

const OWNER_NAME = { select: { guestName: true } };
const ANSWER_INCLUDE = { owner: OWNER_NAME };
const QUESTION_INCLUDE = { owner: OWNER_NAME, answers: { include: ANSWER_INCLUDE } };

function readTrimmed(
  raw,
  label,
  errors,
  { required = false, requiredMessage, fieldKey } = {}
) {
  const message = requiredMessage ?? `${label} is required.`;
  const key = fieldKey ?? label.toLowerCase();
  if (raw === undefined || raw === null) {
    if (required) {
      errors[key] = message;
    }
    return "";
  }
  if (typeof raw !== "string") {
    errors[key] = `${label} must be a string.`;
    return "";
  }
  const value = raw.trim();
  if (!value && required) {
    errors[key] = message;
    return "";
  }
  return value;
}

function checkLength(value, label, errors, max, fieldKey) {
  const key = fieldKey ?? label.toLowerCase();
  if (value.length > max) {
    errors[key] = `${label} must be at most ${max} characters.`;
  }
}

function validateQuestionInput(body) {
  const errors = {};
  const title = readTrimmed(body.title, "Title", errors, { required: true });
  if (title) {
    checkLength(title, "Title", errors, MAX_LENGTHS.title);
  }
  const details = readTrimmed(body.details, "Details", errors, {
    required: true,
    requiredMessage: "Details are required.",
  });
  if (details) {
    checkLength(details, "Details", errors, MAX_LENGTHS.details);
  }
  const topic = readTrimmed(body.topic, "Topic", errors);
  if (topic) {
    checkLength(topic, "Topic", errors, MAX_LENGTHS.topic);
  }
  return { errors, fields: { title, details, topic } };
}

function validateAnswerInput(body) {
  const errors = {};
  const details = readTrimmed(body.details, "Answer", errors, {
    required: true,
    fieldKey: "details",
  });
  if (details) {
    checkLength(details, "Answer", errors, MAX_LENGTHS.answer, "details");
  }
  return { errors, fields: { details } };
}

function canModify(record, viewer) {
  if (viewer?.isAdmin) {
    return true;
  }
  return Boolean(
    viewer?.guest && Number(record.ownerId) === viewer.guest.ownerId
  );
}

// authorName is never stored — it is resolved from the owning Guest on
// every read, so a renamed guest is reflected everywhere and ownership
// always comes from the row's ownerId.
function shapeAnswerRow(answer) {
  return {
    id: answer.id,
    details: answer.details,
    ownerId: answer.ownerId,
    authorName: answer.owner.guestName,
    createdAt: answer.createdAt,
    updatedAt: answer.updatedAt,
  };
}

function shapeQuestionRow(question) {
  return {
    id: question.id,
    title: question.title,
    details: question.details,
    topic: question.topic,
    ownerId: question.ownerId,
    authorName: question.owner.guestName,
    createdAt: question.createdAt,
    updatedAt: question.updatedAt,
    answers: [...question.answers]
      .sort((a, b) =>
        String(a.createdAt?.toISOString() ?? "").localeCompare(
          String(b.createdAt?.toISOString() ?? "")
        )
      )
      .map(shapeAnswerRow),
  };
}

async function listQuestions(db = prisma) {
  const rows = await db.question.findMany({
    include: QUESTION_INCLUDE,
    orderBy: { createdAt: "desc" },
  });
  return rows.map(shapeQuestionRow);
}

async function findQuestionById(id, db = prisma) {
  const row = await db.question.findUnique({
    where: { id },
    include: QUESTION_INCLUDE,
  });
  return row ? shapeQuestionRow(row) : null;
}

async function createQuestion(fields, guest, db = prisma) {
  const now = new Date();
  const row = await db.question.create({
    data: {
      title: fields.title,
      details: fields.details,
      topic: fields.topic,
      ownerId: guest.ownerId,
      createdAt: now,
      updatedAt: now,
    },
  });
  return {
    id: row.id,
    title: row.title,
    details: row.details,
    topic: row.topic,
    ownerId: row.ownerId,
    authorName: guest.guestName,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
    answers: [],
  };
}

async function updateQuestion(id, body, viewer) {
  const row = await prisma.question.findUnique({
    where: { id },
    include: QUESTION_INCLUDE,
  });
  if (!row) {
    return { status: "not_found" };
  }
  const question = shapeQuestionRow(row);
  if (!canModify(question, viewer)) {
    return { status: "forbidden" };
  }
  const { errors, fields } = validateQuestionInput(body);
  if (Object.keys(errors).length > 0) {
    return { status: "invalid", errors };
  }
  await prisma.question.update({
    where: { id },
    data: {
      title: fields.title,
      details: fields.details,
      topic: fields.topic,
      updatedAt: new Date(),
    },
  });
  return {
    status: "ok",
    question: {
      ...question,
      title: fields.title,
      details: fields.details,
      topic: fields.topic,
      updatedAt: new Date(),
    },
  };
}

async function deleteQuestion(id, viewer) {
  const row = await prisma.question.findUnique({
    where: { id },
    include: QUESTION_INCLUDE,
  });
  if (!row) {
    return { status: "not_found" };
  }
  if (!canModify(shapeQuestionRow(row), viewer)) {
    return { status: "forbidden" };
  }
  await prisma.question.delete({ where: { id } });
  return { status: "ok" };
}

async function createAnswer(questionId, fields, guest, db = prisma) {
  const now = new Date();
  const row = await db.answer.create({
    data: {
      details: fields.details,
      questionId,
      ownerId: guest.ownerId,
      createdAt: now,
      updatedAt: now,
    },
  });
  return {
    status: "ok",
    answer: {
      id: row.id,
      details: row.details,
      ownerId: row.ownerId,
      authorName: guest.guestName,
      createdAt: row.createdAt,
      updatedAt: row.updatedAt,
    },
    questionId,
  };
}

async function updateAnswer(answerId, body, viewer) {
  const row = await prisma.answer.findUnique({
    where: { id: answerId },
    include: { owner: OWNER_NAME },
  });
  if (!row) {
    return { status: "not_found" };
  }
  const answer = shapeAnswerRow(row);
  if (!canModify(answer, viewer)) {
    return { status: "forbidden" };
  }
  const { errors, fields } = validateAnswerInput(body);
  if (Object.keys(errors).length > 0) {
    return { status: "invalid", errors };
  }
  const updatedAt = new Date();
  await prisma.answer.update({
    where: { id: answerId },
    data: { details: fields.details, updatedAt },
  });
  return { status: "ok", answer: { ...answer, details: fields.details, updatedAt } };
}

async function deleteAnswer(answerId, viewer) {
  const row = await prisma.answer.findUnique({
    where: { id: answerId },
    include: { owner: OWNER_NAME },
  });
  if (!row) {
    return { status: "not_found" };
  }
  if (!canModify(shapeAnswerRow(row), viewer)) {
    return { status: "forbidden" };
  }
  await prisma.answer.delete({ where: { id: answerId } });
  return { status: "ok" };
}

export {
  canModify,
  createAnswer,
  createQuestion,
  deleteAnswer,
  deleteQuestion,
  findQuestionById,
  listQuestions,
  updateAnswer,
  updateQuestion,
  validateAnswerInput,
  validateQuestionInput,
};
