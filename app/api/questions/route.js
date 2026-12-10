import { isJsonObject } from "@/lib/httpBody";
import { withTransactionRetry } from "@/lib/prisma";
import {
  createGuestWithCredentials,
  guestCookieHeader,
  resolveViewer,
  viewerSummary,
} from "@/lib/qaGuest";
import { canModify, createQuestion, listQuestions, validateQuestionInput } from "@/lib/qaStore";

const NO_STORE = { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" };

function shapeListItem(question, viewer) {
  return {
    id: question.id,
    title: question.title,
    details: question.details,
    topic: question.topic,
    authorName: question.authorName,
    ownerId: question.ownerId,
    createdAt: question.createdAt,
    updatedAt: question.updatedAt,
    answerCount: (question.answers ?? []).length,
    canEdit: canModify(question, viewer),
  };
}

export async function GET(request) {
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
    return Response.json(
      {
        viewer: viewerSummary(viewer),
        questions: questions.map((question) =>
          shapeListItem(question, viewer)
        ),
      },
      { headers: NO_STORE }
    );
  } catch {
    return Response.json(
      { error: "Could not load questions." },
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
  const { errors, fields } = validateQuestionInput(body);
  if (Object.keys(errors).length > 0) {
    return Response.json({ errors }, { status: 400 });
  }
  try {
    // Guest creation and the question insert commit or roll back together:
    // a failed question never burns a guest row or its recovery code, and
    // concurrent first-time posters that draw the same guest name retry the
    // whole transaction with a fresh name.
    const result = await withTransactionRetry(async (tx) => {
      let viewer = await resolveViewer(request, tx);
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
      const question = await createQuestion(fields, viewer.guest, tx);
      return { question, issued, viewer };
    });
    const headers = { ...NO_STORE };
    if (result.issued) {
      headers["Set-Cookie"] = guestCookieHeader(result.issued.token);
    }
    return Response.json(
      {
        ok: true,
        id: result.question.id,
        recoveryCode: result.issued?.recoveryCode ?? null,
        viewer: viewerSummary(result.viewer),
      },
      { status: 201, headers }
    );
  } catch {
    return Response.json(
      { error: "Could not save your question. Please try again." },
      { status: 500 }
    );
  }
}
