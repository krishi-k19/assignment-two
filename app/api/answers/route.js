import { isJsonObject } from "@/lib/httpBody";
import { withTransactionRetry } from "@/lib/prisma";
import {
  createGuestWithCredentials,
  guestCookieHeader,
  resolveViewer,
  viewerSummary,
} from "@/lib/qaGuest";
import { canModify, createAnswer, listQuestions, validateAnswerInput } from "@/lib/qaStore";

const NO_STORE = { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" };

function parseQuestionId(raw) {
  const id = Number(raw);
  if (!Number.isInteger(id) || id < 1) {
    return null;
  }
  return id;
}

export async function GET(request) {
  const questionId = parseQuestionId(
    new URL(request.url).searchParams.get("questionId")
  );
  if (!questionId) {
    return Response.json(
      { error: "questionId is required and must be a positive integer." },
      { status: 400 }
    );
  }
  // The visitor lookup touches the database — a failure here must return
  // JSON, not an HTML error page.
  let viewer;
  try {
    viewer = await resolveViewer(request);
  } catch {
    return Response.json(
      { error: "Could not verify your identity. Please try again." },
      { status: 500, headers: NO_STORE }
    );
  }
  try {
    const questions = await listQuestions();
    const question = questions.find((item) => item.id === questionId);
    if (!question) {
      return Response.json(
        { error: "Question not found." },
        { status: 404 }
      );
    }
    return Response.json(
      {
        viewer: viewerSummary(viewer),
        answers: (question.answers ?? []).map((answer) => ({
          id: answer.id,
          details: answer.details,
          authorName: answer.authorName,
          ownerId: answer.ownerId,
          createdAt: answer.createdAt,
          updatedAt: answer.updatedAt,
          canEdit: canModify(answer, viewer),
        })),
      },
      { headers: NO_STORE }
    );
  } catch {
    return Response.json(
      { error: "Could not load answers." },
      { status: 500 }
    );
  }
}

export async function POST(request) {
  let body;
  try {
    body = await request.json();
  } catch {
    return Response.json(
      { error: "Request body must be valid JSON." },
      { status: 400 }
    );
  }
  if (!isJsonObject(body)) {
    return Response.json(
      { error: "Request body must be a JSON object." },
      { status: 400 }
    );
  }
  const questionId = parseQuestionId(body.questionId);
  if (!questionId) {
    return Response.json(
      { error: "questionId is required and must be a positive integer." },
      { status: 400 }
    );
  }
  const { errors, fields } = validateAnswerInput(body);
  if (Object.keys(errors).length > 0) {
    return Response.json({ errors }, { status: 400 });
  }
  try {
    // Question existence is checked BEFORE any guest is created, so an
    // unknown question never burns an identity. Guest creation and the
    // answer insert commit or roll back together under the same retry
    // contract as question posts.
    const result = await withTransactionRetry(async (tx) => {
      let viewer = await resolveViewer(request, tx);
      const question = await tx.question.findUnique({
        where: { id: questionId },
        select: { id: true },
      });
      if (!question) {
        return { outcome: { status: "not_found" }, issued: null, viewer };
      }
      let issued = null;
      if (!viewer.guest) {
        const created = await createGuestWithCredentials(tx);
        viewer = {
          isAdmin: viewer.isAdmin,
          guest: {
            ownerId: created.guest.ownerId,
            guestName: created.guest.guestName,
          },
        };
        issued = { token: created.token, recoveryCode: created.recoveryCode };
      }
      const outcome = await createAnswer(questionId, fields, viewer.guest, tx);
      return { outcome, issued, viewer };
    });
    if (result.outcome.status === "not_found") {
      return Response.json({ error: "Question not found." }, { status: 404 });
    }
    const headers = { ...NO_STORE };
    if (result.issued) {
      headers["Set-Cookie"] = guestCookieHeader(result.issued.token);
    }
    return Response.json(
      {
        ok: true,
        id: result.outcome.answer.id,
        recoveryCode: result.issued?.recoveryCode ?? null,
        viewer: viewerSummary(result.viewer),
      },
      { status: 201, headers }
    );
  } catch {
    return Response.json(
      { error: "Could not save your answer. Please try again." },
      { status: 500 }
    );
  }
}
