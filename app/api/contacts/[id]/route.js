import { isAuthorized, unauthorizedResponse } from "@/lib/auth";
import { serializeWrite } from "@/lib/jsonStore";
import { isJsonObject } from "@/lib/httpBody";
import {
  deleteContactSubmission,
  updateContactSubmission,
  validateContactBody,
} from "@/lib/contactStore";

function parseId(raw) {
  const id = Number(raw);
  if (!Number.isInteger(id) || id < 1) {
    return null;
  }
  return id;
}

export async function PUT(request, { params }) {
  if (!isAuthorized(request)) {
    return unauthorizedResponse();
  }
  const { id: rawId } = await params;
  const id = parseId(rawId);
  if (!id) {
    return Response.json(
      { error: "Submission id must be a positive integer." },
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
  const { errors, fields } = validateContactBody(body);
  if (Object.keys(errors).length > 0) {
    return Response.json({ errors }, { status: 400 });
  }
  try {
    const submission = await serializeWrite(() =>
      updateContactSubmission(id, fields)
    );
    if (!submission) {
      return Response.json(
        { error: "Submission not found." },
        { status: 404 }
      );
    }
    return Response.json({ ok: true, submission });
  } catch {
    return Response.json(
      { error: "Could not save the submission. Please try again." },
      { status: 500 }
    );
  }
}

export async function DELETE(request, { params }) {
  if (!isAuthorized(request)) {
    return unauthorizedResponse();
  }
  const { id: rawId } = await params;
  const id = parseId(rawId);
  if (!id) {
    return Response.json(
      { error: "Submission id must be a positive integer." },
      { status: 400 }
    );
  }
  try {
    const deleted = await serializeWrite(() => deleteContactSubmission(id));
    if (!deleted) {
      return Response.json(
        { error: "Submission not found." },
        { status: 404 }
      );
    }
    return Response.json({ ok: true });
  } catch {
    return Response.json(
      { error: "Could not delete the submission. Please try again." },
      { status: 500 }
    );
  }
}
