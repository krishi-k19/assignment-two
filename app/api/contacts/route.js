import { isAuthorized, unauthorizedResponse } from "@/lib/auth";
import { listContactSubmissions } from "@/lib/contactStore";

export async function GET(request) {
  if (!isAuthorized(request)) {
    return unauthorizedResponse();
  }
  try {
    const submissions = await listContactSubmissions();
    return Response.json({ submissions });
  } catch {
    return Response.json(
      { error: "Could not load submissions." },
      { status: 500 }
    );
  }
}
