import { serializeWrite } from "@/lib/jsonStore";
import { isJsonObject } from "@/lib/httpBody";
import { resolveViewer, viewerSummary } from "@/lib/qaGuest";
import {
  canModify,
  deleteQuestion,
  listQuestions,
  updateQuestion,
} from "@/lib/qaStore";

function parseId(raw) {
  const id = Number(raw);
  if (!Number.isInteger(id) || id < 1) {
    return null;
  }
  return id;
}

const NO_STORE = { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" };

function shapeQuestion(question, viewer) {
  return {
    id: question.id,
    title: question.title,
    details: question.details,
    topic: question.topic,
    authorName: question.authorName,
    ownerId: question.ownerId,
    createdAt: question.createdAt,
    updatedAt: question.updatedAt,
    canEdit: canModify(question, viewer),
    answers: (question.answers ?? []).map((answer) => ({
      id: answer.id,
      details: answer.details,
      authorName: answer.authorName,
      ownerId: answer.ownerId,
      createdAt: answer.createdAt,
      updatedAt: answer.updatedAt,
      canEdit: canModify(answer, viewer),
    })),
  };
}

async function loadQuestion(id, request) {
  const viewer = await resolveViewer(request);
  const questions = await listQuestions();
  const question = questions.find((item) => item.id === id);
  if (!question) {
    return { viewer, question: null };
  }
  return { viewer, question };
}

export async function GET(request, { params }) {
  const { id: rawId } = await params;
  const id = parseId(rawId);
  if (!id) {
    return Response.json(
      { error: "Question id must be a positive integer." },
      { status: 400 }
    );
  }
  try {
    const { viewer, question } = await loadQuestion(id, request);
    if (!question) {
      return Response.json(
        { error: "Question not found." },
        { status: 404 }
      );
    }
    return Response.json(
      {
        viewer: viewerSummary(viewer),
        question: shapeQuestion(question, viewer),
      },
      { headers: NO_STORE }
    );
  } catch {
    return Response.json(
      { error: "Could not load this question." },
      { status: 500 }
    );
  }
}

export async function PUT(request, { params }) {
  const { id: rawId } = await params;
  const id = parseId(rawId);
  if (!id) {
    return Response.json(
      { error: "Question id must be a positive integer." },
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
    const result = await serializeWrite(() => updateQuestion(id, body, viewer));
    if (result.status === "not_found") {
      return Response.json({ error: "Question not found." }, { status: 404 });
    }
    if (result.status === "forbidden") {
      return Response.json(
        { error: "You do not have permission to edit this question." },
        { status: 403 }
      );
    }
    if (result.status === "invalid") {
      return Response.json({ errors: result.errors }, { status: 400, headers: NO_STORE });
    }
    return Response.json(
      {
        ok: true,
        question: shapeQuestion(result.question, viewer),
      },
      { headers: NO_STORE }
    );
  } catch {
    return Response.json(
      { error: "Could not save the question. Please try again." },
      { status: 500 }
    );
  }
}

export async function DELETE(request, { params }) {
  const { id: rawId } = await params;
  const id = parseId(rawId);
  if (!id) {
    return Response.json(
      { error: "Question id must be a positive integer." },
      { status: 400 }
    );
  }
  try {
    const viewer = await resolveViewer(request);
    const result = await serializeWrite(() => deleteQuestion(id, viewer));
    if (result.status === "not_found") {
      return Response.json({ error: "Question not found." }, { status: 404 });
    }
    if (result.status === "forbidden") {
      return Response.json(
        { error: "You do not have permission to delete this question." },
        { status: 403 }
      );
    }
    return Response.json({ ok: true });
  } catch {
    return Response.json(
      { error: "Could not delete the question. Please try again." },
      { status: 500 }
    );
  }
}
