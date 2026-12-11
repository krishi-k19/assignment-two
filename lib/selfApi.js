import { cookies, headers } from "next/headers";

// Base URL for server components to fetch this same server's API routes.
// - When PORT is set (Docker runner: PORT=3000, HOSTNAME=0.0.0.0) the
//   server's own loopback listener is the only address guaranteed to
//   answer: the incoming request's host header may name the PUBLISHED
//   port (host 34567 -> container 3000), where nothing listens inside.
// - Otherwise (host `next dev -p N` / `next start`) the incoming host
//   header is exactly the reachable address.
async function selfBase() {
  if (process.env.PORT) {
    return `http://127.0.0.1:${process.env.PORT}`;
  }
  const requestHeaders = await headers();
  const host = requestHeaders.get("host");
  if (!host) {
    throw new Error("No incoming host header and no PORT set.");
  }
  const proto =
    requestHeaders.get("x-forwarded-proto")?.split(",")[0].trim() ?? "http";
  return `${proto}://${host}`;
}

// GET an API route of this same app and return { status, body }.
// forwardQaGuest relays ONLY the visitor's own qa_guest identity cookie so
// ownership (canEdit) is computed for the real viewer. The admin session
// cookie is NEVER relayed — public pages must not unlock private content
// through the APIs they read.
export async function selfApiJson(path, { forwardQaGuest = false } = {}) {
  const requestHeaders = {};
  if (forwardQaGuest) {
    const jar = await cookies();
    const guest = jar.get("qa_guest")?.value;
    if (guest) {
      requestHeaders.cookie = `qa_guest=${guest}`;
    }
  }
  const response = await fetch(`${await selfBase()}${path}`, {
    headers: requestHeaders,
    cache: "no-store",
  });
  const body = await response.json().catch(() => null);
  return { status: response.status, body };
}
