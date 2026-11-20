import path from "path";
import { readJsonArray, writeJsonArrayAtomic } from "./jsonStore";

export const QA_PATH = path.join(process.cwd(), "data", "qa.json");

const MAX_LENGTHS = {
  title: 200,
  details: 20000,
  topic: 60,
  answer: 10000,
};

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

function flattenIds(posts) {
  const ids = [];
  for (const question of posts) {
    ids.push(Number(question.id) || 0);
    for (const answer of question.answers ?? []) {
      ids.push(Number(answer.id) || 0);
    }
  }
  return ids;
}

function nextQaId(posts) {
  return flattenIds(posts).reduce((max, id) => Math.max(max, id), 0) + 1;
}

function canModify(record, viewer) {
  if (viewer?.isAdmin) {
    return true;
  }
  return Boolean(
    viewer?.guest && Number(record.ownerId) === viewer.guest.ownerId
  );
}

function sortedAnswers(question) {
  return [...(question.answers ?? [])].sort((a, b) =>
    String(a.createdAt ?? "").localeCompare(String(b.createdAt ?? ""))
  );
}

async function listQuestions() {
  const posts = await readJsonArray(QA_PATH);
  return [...posts]
    .sort((a, b) =>
      String(b.createdAt ?? "").localeCompare(String(a.createdAt ?? ""))
    )
    .map((question) => ({
      ...question,
      answers: sortedAnswers(question),
    }));
}

async function findQuestionById(id) {
  const posts = await readJsonArray(QA_PATH);
  return posts.find((question) => question.id === id) ?? null;
}

async function createQuestion(fields, guest) {
  const posts = await readJsonArray(QA_PATH);
  const now = new Date().toISOString();
  const question = {
    id: nextQaId(posts),
    title: fields.title,
    details: fields.details,
    topic: fields.topic,
    ownerId: guest.ownerId,
    authorName: guest.guestName,
    createdAt: now,
    updatedAt: now,
    answers: [],
  };
  posts.push(question);
  await writeJsonArrayAtomic(QA_PATH, posts);
  return question;
}

async function updateQuestion(id, body, viewer) {
  const posts = await readJsonArray(QA_PATH);
  const question = posts.find((item) => item.id === id);
  if (!question) {
    return { status: "not_found" };
  }
  if (!canModify(question, viewer)) {
    return { status: "forbidden" };
  }
  const { errors, fields } = validateQuestionInput(body);
  if (Object.keys(errors).length > 0) {
    return { status: "invalid", errors };
  }
  question.title = fields.title;
  question.details = fields.details;
  question.topic = fields.topic;
  question.updatedAt = new Date().toISOString();
  await writeJsonArrayAtomic(QA_PATH, posts);
  return { status: "ok", question };
}

async function deleteQuestion(id, viewer) {
  const posts = await readJsonArray(QA_PATH);
  const index = posts.findIndex((item) => item.id === id);
  if (index === -1) {
    return { status: "not_found" };
  }
  if (!canModify(posts[index], viewer)) {
    return { status: "forbidden" };
  }
  posts.splice(index, 1);
  await writeJsonArrayAtomic(QA_PATH, posts);
  return { status: "ok" };
}

async function createAnswer(questionId, fields, guest) {
  const posts = await readJsonArray(QA_PATH);
  const question = posts.find((item) => item.id === questionId);
  if (!question) {
    return { status: "not_found" };
  }
  const now = new Date().toISOString();
  const answer = {
    id: nextQaId(posts),
    details: fields.details,
    ownerId: guest.ownerId,
    authorName: guest.guestName,
    createdAt: now,
    updatedAt: now,
  };
  question.answers = [...(question.answers ?? []), answer];
  await writeJsonArrayAtomic(QA_PATH, posts);
  return { status: "ok", answer, questionId: question.id };
}

function locateAnswer(answerId, posts) {
  for (const question of posts) {
    const index = (question.answers ?? []).findIndex(
      (answer) => answer.id === answerId
    );
    if (index !== -1) {
      return { question, answer: question.answers[index] };
    }
  }
  return null;
}

async function updateAnswer(answerId, body, viewer) {
  const posts = await readJsonArray(QA_PATH);
  const located = locateAnswer(answerId, posts);
  if (!located) {
    return { status: "not_found" };
  }
  if (!canModify(located.answer, viewer)) {
    return { status: "forbidden" };
  }
  const { errors, fields } = validateAnswerInput(body);
  if (Object.keys(errors).length > 0) {
    return { status: "invalid", errors };
  }
  located.answer.details = fields.details;
  located.answer.updatedAt = new Date().toISOString();
  await writeJsonArrayAtomic(QA_PATH, posts);
  return { status: "ok", answer: located.answer };
}

async function deleteAnswer(answerId, viewer) {
  const posts = await readJsonArray(QA_PATH);
  const located = locateAnswer(answerId, posts);
  if (!located) {
    return { status: "not_found" };
  }
  if (!canModify(located.answer, viewer)) {
    return { status: "forbidden" };
  }
  located.question.answers = located.question.answers.filter(
    (answer) => answer.id !== answerId
  );
  await writeJsonArrayAtomic(QA_PATH, posts);
  return { status: "ok" };
}

export {
  canModify,
  createAnswer,
  createQuestion,
  deleteAnswer,
  deleteQuestion,
  listQuestions,
  nextQaId,
  updateAnswer,
  updateQuestion,
  validateAnswerInput,
  validateQuestionInput,
};
