import { connection } from "next/server";
import { selfApiJson } from "./selfApi";

// Reads through the public Q&A APIs — one read path for pages and API
// consumers alike. Both the visitor's qa_guest cookie AND admin
// credentials (session cookie / Authorization header) are relayed: the API
// computes viewer/canEdit server-side per request, so owners get their edit
// buttons and a signed-in admin gets moderation edit/delete on the public
// pages. Responses carry only public content plus canEdit flags — no
// credential hashes or recovery codes. connection() opts the caller into
// dynamic rendering so the build needs no database and no server listener.

export async function fetchPublicQuestions() {
  await connection();
  const { status, body } = await selfApiJson("/api/questions", {
    forwardQaGuest: true,
    forwardAdmin: true,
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
    forwardAdmin: true,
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
