import { serializeWrite } from "@/lib/jsonStore";
import { isJsonObject } from "@/lib/httpBody";
import { resolveViewer } from "@/lib/qaGuest";
import {
  canModify,
  deleteAnswer,
  updateAnswer,
} from "@/lib/qaStore";

const NO_STORE = { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" };

function parseId(raw) {
  const id = Number(raw);
  if (!Number.isInteger(id) || id < 1) {
    return null;
  }
  return id;
}

function shapeAnswer(answer, viewer) {
  return {
    id: answer.id,
    details: answer.details,
    authorName: answer.authorName,
    ownerId: answer.ownerId,
    createdAt: answer.createdAt,
    updatedAt: answer.updatedAt,
    canEdit: canModify(answer, viewer),
  };
}

export async function PUT(request, { params }) {
  const { id: rawId } = await params;
  const id = parseId(rawId);
  if (!id) {
    return Response.json(
      { error: "Answer id must be a positive integer." },
      { status: 400 }
    );
  }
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
  try {
    const viewer = await resolveViewer(request);
    const result = await serializeWrite(() => updateAnswer(id, body, viewer));
    if (result.status === "not_found") {
      return Response.json({ error: "Answer not found." }, { status: 404 });
    }
    if (result.status === "forbidden") {
      return Response.json(
        { error: "You do not have permission to edit this answer." },
        { status: 403 }
      );
    }
    if (result.status === "invalid") {
      return Response.json({ errors: result.errors }, { status: 400, headers: NO_STORE });
    }
    return Response.json(
      {
        ok: true,
        answer: shapeAnswer(result.answer, viewer),
      },
      { headers: NO_STORE }
    );
  } catch {
    return Response.json(
      { error: "Could not save the answer. Please try again." },
      { status: 500 }
    );
  }
}

export async function DELETE(request, { params }) {
  const { id: rawId } = await params;
  const id = parseId(rawId);
  if (!id) {
    return Response.json(
      { error: "Answer id must be a positive integer." },
      { status: 400 }
    );
  }
  try {
    const viewer = await resolveViewer(request);
    const result = await serializeWrite(() => deleteAnswer(id, viewer));
    if (result.status === "not_found") {
      return Response.json({ error: "Answer not found." }, { status: 404 });
    }
    if (result.status === "forbidden") {
      return Response.json(
        { error: "You do not have permission to delete this answer." },
        { status: 403 }
      );
    }
    return Response.json({ ok: true });
  } catch {
    return Response.json(
      { error: "Could not delete the answer. Please try again." },
      { status: 500 }
    );
  }
}
