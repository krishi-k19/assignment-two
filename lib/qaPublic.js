import { connection } from "next/server";
import { selfApiJson } from "./selfApi";

// Reads through the public Q&A APIs — one read path for pages and API
// consumers alike. The visitor's own qa_guest cookie is relayed so the API
// computes viewer/canEdit server-side per request (owner edit buttons keep
// working); nobody else's identity or any credential material is involved.
// connection() opts the caller into dynamic rendering so the build needs
// no database and no server listener.

export async function fetchPublicQuestions() {
  await connection();
  const { status, body } = await selfApiJson("/api/questions", {
    forwardQaGuest: true,
  });
  if (status !== 200 || !body?.questions) {
    throw new Error(`GET /api/questions failed with ${status}`);
  }
  // { viewer, questions: [...{ canEdit, answerCount, ... }] }
  return body;
}

export async function fetchQuestionDetail(id) {
  await connection();
  const { status, body } = await selfApiJson(`/api/questions/${id}`, {
    forwardQaGuest: true,
  });
  if (status === 404) {
    return null;
  }
  if (status !== 200 || !body?.question) {
    throw new Error(`GET /api/questions/${id} failed with ${status}`);
  }
  // { viewer, question: { ..., answers: [...{ canEdit }] } }
  return body;
}
