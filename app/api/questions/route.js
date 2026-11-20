import { serializeWrite } from "@/lib/jsonStore";
import { isJsonObject } from "@/lib/httpBody";
import {
  createGuestWithCredentials,
  guestCookieHeader,
  removeGuestByOwnerId,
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
  const viewer = await resolveViewer(request);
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
    const result = await serializeWrite(async () => {
      let viewer = await resolveViewer(request);
      let issued = null;
      if (!viewer.guest) {
        const created = await createGuestWithCredentials();
        viewer = {
          isAdmin: viewer.isAdmin,
          guest: {
            ownerId: created.guest.ownerId,
            guestName: created.guest.guestName,
          },
        };
        issued = { token: created.token, recoveryCode: created.recoveryCode };
      }
      try {
        const question = await createQuestion(fields, viewer.guest);
        return { question, issued, viewer };
      } catch (error) {
        if (issued) {
          await removeGuestByOwnerId(viewer.guest.ownerId);
        }
        throw error;
      }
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
