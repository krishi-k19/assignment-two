import { isAuthorized, unauthorizedResponse } from "@/lib/auth";
import { serializeWrite } from "@/lib/jsonStore";
import { isJsonObject } from "@/lib/httpBody";
import {
  deleteProject,
  updateProject,
  validateProjectInput,
} from "@/lib/projectStore";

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
      { error: "Project id must be a positive integer." },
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
  const { errors, fields, tech } = validateProjectInput(body);
  if (Object.keys(errors).length > 0) {
    return Response.json({ errors }, { status: 400 });
  }
  try {
    const project = await serializeWrite(() => updateProject(id, fields, tech));
    if (!project) {
      return Response.json({ error: "Project not found." }, { status: 404 });
    }
    return Response.json({ ok: true, project });
  } catch {
    return Response.json(
      { error: "Could not save the project. Please try again." },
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
      { error: "Project id must be a positive integer." },
      { status: 400 }
    );
  }
  try {
    const deleted = await serializeWrite(() => deleteProject(id));
    if (!deleted) {
      return Response.json({ error: "Project not found." }, { status: 404 });
    }
    return Response.json({ ok: true });
  } catch {
    return Response.json(
      { error: "Could not delete the project. Please try again." },
      { status: 500 }
    );
  }
}
