import { connection } from "next/server";
import { listProjects } from "./projectStore";

// Direct store read (no HTTP self-fetch): inside a container the old
// self-fetch dialed localhost:<published-port>, where nothing listens.
// connection() opts the caller into dynamic rendering so the build needs
// no database.
export async function fetchProjects() {
  await connection();
  return listProjects();
}
