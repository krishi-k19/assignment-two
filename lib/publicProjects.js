import { connection } from "next/server";
import { selfApiJson } from "./selfApi";

// Reads through the public API (GET /api/projects) — one read path for
// pages and API consumers alike. connection() opts the caller into dynamic
// rendering so the build needs no database and no server listener.
export async function fetchProjects() {
  await connection();
  const { status, body } = await selfApiJson("/api/projects");
  if (status !== 200 || !body?.projects) {
    throw new Error(`GET /api/projects failed with ${status}`);
  }
  return body.projects;
}
