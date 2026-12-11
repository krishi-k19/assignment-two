import { connection } from "next/server";
import { selfApiJson } from "./selfApi";

// Reads through the public API (GET /api/blogs) — one read path for pages
// and API consumers alike. The admin session cookie is deliberately NOT
// relayed, so this stays public-only even when an admin browses the page:
// private posts appear only in /admin/blogs. connection() opts the caller
// into dynamic rendering so the build needs no database.
export async function fetchPublicBlogPosts() {
  await connection();
  const { status, body } = await selfApiJson("/api/blogs");
  if (status !== 200 || !body?.posts) {
    throw new Error(`GET /api/blogs failed with ${status}`);
  }
  return body.posts;
}
