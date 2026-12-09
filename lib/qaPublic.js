import { connection } from "next/server";
import { headers } from "next/headers";
import { resolveViewer, viewerSummary } from "./qaGuest";
import { canModify, findQuestionById, listQuestions } from "./qaStore";

// Direct store reads with the exact API response shapes the pages consume
// (authorName joined from Guest, server-computed canEdit). connection()
// opts into dynamic rendering so the build needs no database. canModify
// evaluates against the RAW viewer ({ isAdmin, guest }); the response
// carries the flattened viewerSummary shape.

export async function fetchPublicQuestions() {
  await connection();
  const rawViewer = await resolveViewer({ headers: await headers() });
  const questions = await listQuestions();
  return {
    viewer: viewerSummary(rawViewer),
    questions: questions.map((question) => ({
      id: question.id,
      title: question.title,
      details: question.details,
      topic: question.topic,
      authorName: question.authorName,
      ownerId: question.ownerId,
      createdAt: question.createdAt,
      updatedAt: question.updatedAt,
      answerCount: question.answers.length,
      canEdit: canModify(question, rawViewer),
    })),
  };
}

export async function fetchQuestionDetail(id) {
  await connection();
  const rawViewer = await resolveViewer({ headers: await headers() });
  const question = await findQuestionById(id);
  if (!question) {
    return null;
  }
  return {
    viewer: viewerSummary(rawViewer),
    question: {
      id: question.id,
      title: question.title,
      details: question.details,
      topic: question.topic,
      authorName: question.authorName,
      ownerId: question.ownerId,
      createdAt: question.createdAt,
      updatedAt: question.updatedAt,
      canEdit: canModify(question, rawViewer),
      answers: question.answers.map((answer) => ({
        id: answer.id,
        details: answer.details,
        authorName: answer.authorName,
        ownerId: answer.ownerId,
        createdAt: answer.createdAt,
        updatedAt: answer.updatedAt,
        canEdit: canModify(answer, rawViewer),
      })),
    },
  };
}
