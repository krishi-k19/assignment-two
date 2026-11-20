import { isAuthorized, unauthorizedResponse } from "@/lib/auth";
import { serializeWrite } from "@/lib/jsonStore";
import { isJsonObject } from "@/lib/httpBody";
import {
  createProject,
  listProjects,
  validateProjectInput,
} from "@/lib/projectStore";

export async function GET() {
  try {
    const projects = await listProjects();
    return Response.json({ projects });
  } catch {
    return Response.json(
      { error: "Could not load projects." },
      { status: 500 }
    );
  }
}

export async function POST(request) {
  if (!isAuthorized(request)) {
    return unauthorizedResponse();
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
    const project = await serializeWrite(() => createProject(fields, tech));
    return Response.json(
      { ok: true, id: project.id, slug: project.slug },
      { status: 201 }
    );
  } catch {
    return Response.json(
      { error: "Could not save the project. Please try again." },
      { status: 500 }
    );
  }
}
