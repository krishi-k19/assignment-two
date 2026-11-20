import { guestCookieHeader, reclaimGuest } from "@/lib/qaGuest";
import { isJsonObject } from "@/lib/httpBody";

export async function POST(request) {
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
  const code = typeof body.code === "string" ? body.code.trim().toUpperCase() : "";
  if (!code) {
    return Response.json(
      { error: "Recovery code is required." },
      { status: 400 }
    );
  }
  try {
    const guest = await reclaimGuest(code);
    if (!guest) {
      return Response.json(
        { error: "Invalid recovery code." },
        { status: 401 }
      );
    }
    return Response.json(
      {
        ok: true,
        viewer: { ownerId: guest.ownerId, guestName: guest.guestName },
      },
      {
        status: 200,
        headers: {
          "Content-Type": "application/json; charset=utf-8",
          "Cache-Control": "no-store",
          "Set-Cookie": guestCookieHeader(code),
        },
      }
    );
  } catch {
    return Response.json(
      { error: "Could not verify the recovery code. Please try again." },
      { status: 500 }
    );
  }
}
