import { connection } from "next/server";
import { listBlogPosts } from "./blogStore";

// Direct store read — see publicProjects.js for why the self-fetch is gone.
export async function fetchPublicBlogPosts() {
  await connection();
  return listBlogPosts({ publicOnly: true });
}
