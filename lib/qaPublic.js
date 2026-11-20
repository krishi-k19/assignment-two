import { headers } from "next/headers";

export async function fetchPublicQuestions() {
  const headerList = await headers();
  const host = headerList.get("host") ?? "localhost:3000";
  const protocol = headerList.get("x-forwarded-proto") ?? "http";
  const cookie = headerList.get("cookie");
  const authorization = headerList.get("authorization");
  const response = await fetch(`${protocol}://${host}/api/questions`, {
    headers: {
      accept: "application/json",
      ...(cookie ? { cookie } : {}),
      ...(authorization ? { authorization } : {}),
    },
    cache: "no-store",
  });
  if (!response.ok) {
    throw new Error("Failed to load questions.");
  }
  const body = await response.json();
  return {
    viewer: body.viewer ?? { isAdmin: false, ownerId: null, guestName: null },
    questions: Array.isArray(body.questions) ? body.questions : [],
  };
}

export async function fetchQuestionDetail(id) {
  const headerList = await headers();
  const host = headerList.get("host") ?? "localhost:3000";
  const protocol = headerList.get("x-forwarded-proto") ?? "http";
  const cookie = headerList.get("cookie");
  const authorization = headerList.get("authorization");
  const response = await fetch(`${protocol}://${host}/api/questions/${id}`, {
    headers: {
      accept: "application/json",
      ...(cookie ? { cookie } : {}),
      ...(authorization ? { authorization } : {}),
    },
    cache: "no-store",
  });
  if (response.status === 404) {
    return null;
  }
  if (!response.ok) {
    throw new Error("Failed to load the question.");
  }
  const body = await response.json();
  return {
    viewer: body.viewer ?? { isAdmin: false, ownerId: null, guestName: null },
    question: body.question ?? null,
  };
}
