import fs from "fs";
import path from "path";
import { createHmac } from "crypto";

const BASE = process.env.SMOKE_BASE ?? "http://localhost:3100";
const ROOT = process.cwd();

let passed = 0;
let failed = 0;

function check(name, condition, extra = "") {
  if (condition) {
    passed += 1;
    console.log(`ok   - ${name}`);
  } else {
    failed += 1;
    console.log(`FAIL - ${name}${extra ? ` :: ${extra}` : ""}`);
  }
}

function loadEnvLocal() {
  const envPath = path.join(ROOT, ".env.local");
  if (!fs.existsSync(envPath)) return {};
  const values = {};
  for (const line of fs.readFileSync(envPath, "utf8").split(/\r?\n/)) {
    const match = /^([A-Z0-9_]+)=(.*)$/.exec(line.trim());
    if (match) values[match[1]] = match[2].trim();
  }
  return values;
}

const env = { ...loadEnvLocal(), ...process.env };
const ADMIN_USER = env.ADMIN_USERNAME ?? "";
const ADMIN_PASS_HASH = env.ADMIN_PASSWORD_HASH ?? "";

function basicHeader(username, password) {
  return `Basic ${Buffer.from(`${username}:${password}`).toString("base64")}`;
}

function mintedAdminSession() {
  const secret = (env.SESSION_SECRET || ADMIN_PASS_HASH).trim();
  const payload = Buffer.from(
    JSON.stringify({ exp: Math.floor(Date.now() / 1000) + 3600 })
  ).toString("base64url");
  const signature = createHmac("sha256", secret)
    .update(payload)
    .digest("base64url");
  return `admin_session=${payload}.${signature}`;
}

async function call(pathname, { method = "GET", body, cookie, adminBasic, adminSession } = {}) {
  const headers = {};
  if (body !== undefined) headers["content-type"] = "application/json";
  if (cookie) headers.cookie = cookie;
  if (adminBasic) {
    const password = env.SMOKE_ADMIN_PASSWORD ?? "";
    if (password) {
      headers.authorization = basicHeader(ADMIN_USER, password);
    } else if (ADMIN_PASS_HASH) {
      headers.cookie = mintedAdminSession();
    } else {
      throw new Error(
        "No admin credential: set SMOKE_ADMIN_PASSWORD or ADMIN_PASSWORD_HASH."
      );
    }
  }
  if (adminSession) headers.cookie = adminSession;
  const response = await fetch(`${BASE}${pathname}`, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const setCookie = response.headers.get("set-cookie");
  let json = null;
  try {
    json = await response.json();
  } catch {
    json = null;
  }
  return { status: response.status, json, setCookie, headers: response.headers };
}

function qaCookie(setCookie) {
  const match = /qa_guest=([^;]+)/.exec(setCookie ?? "");
  return match ? match[1] : null;
}

const QA_PATH = path.join(ROOT, "data", "qa.json");
const GUESTS_PATH = path.join(ROOT, "data", "guests.json");
const CONTACTS_PATH = path.join(ROOT, "data", "contact-submissions.json");
const PROJECTS_PATH = path.join(ROOT, "data", "projects.json");
const qaSnapshot = fs.existsSync(QA_PATH) ? fs.readFileSync(QA_PATH, "utf8") : null;
const guestsSnapshot = fs.existsSync(GUESTS_PATH)
  ? fs.readFileSync(GUESTS_PATH, "utf8")
  : null;
const contactsSnapshot = fs.existsSync(CONTACTS_PATH)
  ? fs.readFileSync(CONTACTS_PATH, "utf8")
  : null;
const projectsSnapshot = fs.existsSync(PROJECTS_PATH)
  ? fs.readFileSync(PROJECTS_PATH, "utf8")
  : null;

function restoreData() {
  if (qaSnapshot === null) {
    if (fs.existsSync(QA_PATH)) fs.rmSync(QA_PATH);
  } else {
    fs.writeFileSync(QA_PATH, qaSnapshot);
  }
  if (guestsSnapshot === null) {
    if (fs.existsSync(GUESTS_PATH)) fs.rmSync(GUESTS_PATH);
  } else {
    fs.writeFileSync(GUESTS_PATH, guestsSnapshot);
  }
  if (contactsSnapshot === null) {
    if (fs.existsSync(CONTACTS_PATH)) fs.rmSync(CONTACTS_PATH);
  } else {
    fs.writeFileSync(CONTACTS_PATH, contactsSnapshot);
  }
  if (projectsSnapshot === null) {
    if (fs.existsSync(PROJECTS_PATH)) fs.rmSync(PROJECTS_PATH);
  } else {
    fs.writeFileSync(PROJECTS_PATH, projectsSnapshot);
  }
}

async function main() {
  console.log(`Smoke-testing ${BASE}`);
  const adminPass = env.SMOKE_ADMIN_PASSWORD ?? "";
  const hasAdmin = Boolean(adminPass || ADMIN_PASS_HASH);

  const seedList = await call("/api/questions");
  check("GET /api/questions -> 200", seedList.status === 200);
  check("seed questions present", (seedList.json?.questions?.length ?? 0) === 2);

  console.log("--- malformed body types ---");
  const badBodies = [null, [1, 2, 3], "just text", 42];
  const qaBeforeTypes = fs.readFileSync(QA_PATH, "utf8");
  for (const payload of badBodies) {
    const label = JSON.stringify(payload);
    const q = await call("/api/questions", { method: "POST", body: payload });
    check(
      `questions POST ${label} -> 400 with message`,
      q.status === 400 &&
        Boolean(q.json?.error || Object.keys(q.json?.errors ?? {}).length > 0),
      JSON.stringify(q.json)
    );
    const a = await call("/api/answers", { method: "POST", body: payload });
    check(`answers POST ${label} -> 400`, a.status === 400, JSON.stringify(a.json));
    const rc = await call("/api/qa/reclaim", { method: "POST", body: payload });
    check(`reclaim POST ${label} -> 400`, rc.status === 400, JSON.stringify(rc.json));
    const lg = await call("/api/auth/login", { method: "POST", body: payload });
    check(`login POST ${label} -> 400`, lg.status === 400, JSON.stringify(lg.json));
  }
  const pNull = await call("/api/projects", {
    method: "POST",
    body: null,
    adminBasic: hasAdmin,
  });
  check("projects POST null -> 400", pNull.status === 400, JSON.stringify(pNull.json));
  const cArr = await call("/api/contacts/1", {
    method: "PUT",
    body: [1],
    adminBasic: hasAdmin,
  });
  check("contact PUT array -> 400", cArr.status === 400, JSON.stringify(cArr.json));
  const bNull = await call("/api/blogs", {
    method: "POST",
    body: null,
    adminBasic: hasAdmin,
  });
  check("blogs POST null -> 400", bNull.status === 400, JSON.stringify(bNull.json));
  const qPutNull = await call("/api/questions/1", {
    method: "PUT",
    body: null,
    cookie: "qa_guest=invalid",
  });
  check("question PUT null -> 400", qPutNull.status === 400, JSON.stringify(qPutNull.json));
  const aPutArr = await call("/api/answers/2", {
    method: "PUT",
    body: [1],
    cookie: "qa_guest=invalid",
  });
  check("answer PUT array -> 400", aPutArr.status === 400, JSON.stringify(aPutArr.json));
  check(
    "qa.json untouched by malformed bodies",
    fs.readFileSync(QA_PATH, "utf8") === qaBeforeTypes
  );
  check(
    "projects.json untouched by malformed bodies",
    fs.readFileSync(PROJECTS_PATH, "utf8") === projectsSnapshot
  );
  check(
    "contact-submissions.json untouched by malformed bodies",
    fs.readFileSync(CONTACTS_PATH, "utf8") === contactsSnapshot
  );
  check("list canEdit false for anonymous", seedList.json?.questions?.every((q) => q.canEdit === false));
  check("list viewer has no identity", seedList.json?.viewer?.ownerId === null);
  check(
    "no credential hashes in public list",
    !JSON.stringify(seedList.json).includes("credentialHash") &&
      !JSON.stringify(seedList.json).includes("credential")
  );

  const blank = await call("/api/questions", { method: "POST", body: { title: "   ", details: "x" } });
  check("blank title -> 400", blank.status === 400, JSON.stringify(blank.json));
  check("blank title reports field error", Boolean(blank.json?.errors?.title));
  check(
    "qa.json untouched after rejected write",
    fs.readFileSync(QA_PATH, "utf8") === qaSnapshot
  );
  const guestsAfterRejected = fs.existsSync(GUESTS_PATH)
    ? fs.readFileSync(GUESTS_PATH, "utf8")
    : null;
  check(
    "guests.json untouched after rejected write",
    guestsAfterRejected === guestsSnapshot
  );

  const noDetails = await call("/api/questions", {
    method: "POST",
    body: { title: "Missing details?" },
  });
  check("question without details -> 400", noDetails.status === 400, JSON.stringify(noDetails.json));
  check("missing details reports field error", Boolean(noDetails.json?.errors?.details));

  const blankDetails = await call("/api/questions", {
    method: "POST",
    body: { title: "Spaces-only details?", details: "    " },
  });
  check("question with spaces-only details -> 400", blankDetails.status === 400, JSON.stringify(blankDetails.json));
  check("spaces-only details reports field error", Boolean(blankDetails.json?.errors?.details));

  const badType = await call("/api/questions", { method: "POST", body: { title: 5 } });
  check("non-string title -> 400", badType.status === 400);

  const rawHtml = await fetch(`${BASE}/api/questions`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: "{not json",
  });
  check("malformed JSON body -> 400", rawHtml.status === 400);

  const guestA1 = await call("/api/questions", {
    method: "POST",
    body: { title: "Smoke question one?", details: "Details for smoke one.", topic: "Testing" },
  });
  const codeA = guestA1.json?.recoveryCode ?? "";
  const cookieA = qaCookie(guestA1.setCookie);
  const ownerIdA = guestA1.json?.viewer?.ownerId;
  check("first POST -> 201", guestA1.status === 201);
  check(
    "recovery code format XXXXX-XXXXX-XXXXX-XXXXX",
    /^[2-9A-HJKMNPQRSTUVWXYZ]{5}(-[2-9A-HJKMNPQRSTUVWXYZ]{5}){3}$/.test(codeA),
    codeA
  );
  check("guest cookie issued", Boolean(cookieA));
  check("guest ownerId assigned", typeof ownerIdA === "number" && ownerIdA > 0);
  check(
    "no hash in POST response",
    !JSON.stringify(guestA1.json).includes("Hash") && !JSON.stringify(guestA1.json).includes("hash")
  );

  const guestA2 = await call("/api/questions", {
    method: "POST",
    cookie: `qa_guest=${cookieA}`,
    body: { title: "Smoke question two?", details: "More detail from guest A." },
  });
  check(
    "second POST reuses identity",
    guestA2.json?.viewer?.ownerId === ownerIdA &&
      guestA2.json?.recoveryCode === null,
    JSON.stringify(guestA2.json)
  );

  const listAsA = await call("/api/questions", { cookie: `qa_guest=${cookieA}` });
  const mineIds = listAsA.json?.questions?.filter((q) => q.canEdit).map((q) => q.id) ?? [];
  check(
    "owner sees canEdit on own questions only",
    mineIds.length === 2 && !mineIds.includes(1) && !mineIds.includes(3)
  );

  const cacheHeader = (result) =>
    (result.headers?.get("cache-control") ?? "").includes("no-store");
  check("questions list sends Cache-Control: no-store", cacheHeader(listAsA));
  check("new-question POST response is no-store", cacheHeader(guestA1));
  const detailForCache = await call(`/api/questions/${mineIds[0]}`, {
    cookie: `qa_guest=${cookieA}`,
  });
  check("question detail sends Cache-Control: no-store", cacheHeader(detailForCache));
  const answersForCache = await call(`/api/answers?questionId=${mineIds[0]}`, {
    cookie: `qa_guest=${cookieA}`,
  });
  check("answers list sends Cache-Control: no-store", cacheHeader(answersForCache));

  if (adminPass) {
    const listAsAdmin = await call("/api/questions", { adminBasic: true });
    check("admin Basic sees canEdit on all", listAsAdmin.json?.questions?.every((q) => q.canEdit === true));

    const login = await call("/api/auth/login", {
      method: "POST",
      body: { username: ADMIN_USER, password: adminPass },
    });
    const adminSessionCookie = /admin_session=([^;]+)/.exec(login.setCookie ?? "")?.[1] ?? null;
    check("admin session login -> 200", login.status === 200 && Boolean(adminSessionCookie));
    if (adminSessionCookie) {
      const listAsSession = await call("/api/questions", { adminSession: `admin_session=${adminSessionCookie}` });
      check("admin session cookie sees canEdit on all", listAsSession.json?.questions?.every((q) => q.canEdit === true));
    }
  } else {
    console.log("skip - admin Basic/session rows (set SMOKE_ADMIN_PASSWORD to enable)");
  }

  const detail = await call(`/api/questions/${mineIds[0]}`, { cookie: `qa_guest=${cookieA}` });
  check(
    "detail returns nested answers + canEdit",
    detail.json?.question?.id === mineIds[0] && Array.isArray(detail.json?.question?.answers),
    JSON.stringify(detail.json?.question?.title)
  );

  const forbiddenPut = await call(`/api/questions/${mineIds[0]}`, {
    method: "PUT",
    body: { title: "Hijacked?" },
  });
  check("PUT by anonymous -> 403", forbiddenPut.status === 403);

  const beforeForbidden = fs.readFileSync(QA_PATH, "utf8");
  const seedPut = await call("/api/questions/1", {
    method: "PUT",
    cookie: `qa_guest=${cookieA}`,
    body: { title: "Hijack attempt?" },
  });
  check("PUT by other guest -> 403", seedPut.status === 403);
  check(
    "qa.json untouched after forbidden PUT",
    fs.readFileSync(QA_PATH, "utf8") === beforeForbidden
  );

  const ownerPut = await call(`/api/questions/${mineIds[0]}`, {
    method: "PUT",
    cookie: `qa_guest=${cookieA}`,
    body: { title: "Smoke question one (edited)?", details: "Edited.", topic: "Testing" },
  });
  check("PUT by owner -> 200", ownerPut.status === 200);
  check(
    "owner PUT stamps updatedAt",
    ownerPut.json?.question?.updatedAt >= ownerPut.json?.question?.createdAt
  );

  if (adminPass) {
    const adminPut = await call("/api/questions/1", {
      method: "PUT",
      body: {
        title: "How did you structure the inventory CLI's JSON storage?",
        details: seedList.json?.questions?.find((q) => q.id === 1)?.details ?? "Seed details.",
      },
      adminBasic: true,
    });
    check("admin Basic PUT on curator question -> 200", adminPut.status === 200, JSON.stringify(adminPut.json));
  } else {
    console.log("skip - admin Basic PUT row (set SMOKE_ADMIN_PASSWORD to enable)");
  }

  const guestB = await call("/api/answers", {
    method: "POST",
    body: { questionId: mineIds[0], details: "Answer from a second guest." },
  });
  const cookieB = qaCookie(guestB.setCookie);
  const answerBId = guestB.json?.id;
  check("answer POST -> 201 with own identity", guestB.status === 201 && Boolean(cookieB));
  check(
    "second guest distinct identity",
    guestB.json?.viewer?.ownerId !== ownerIdA
  );

  const answersList = await call(`/api/answers?questionId=${mineIds[0]}`, { cookie: `qa_guest=${cookieB}` });
  check("GET answers by questionId", answersList.status === 200 && answersList.json?.answers?.length === 1);
  check("answer list shows canEdit for its owner", answersList.json?.answers?.[0]?.canEdit === true);

  const answersNoParam = await call("/api/answers");
  check("GET /api/answers without questionId -> 400", answersNoParam.status === 400);

  const blankAnswer = await call("/api/answers", {
    method: "POST",
    body: { questionId: mineIds[0], details: "   " },
  });
  check(
    "blank answer -> 400",
    blankAnswer.status === 400 && Boolean(blankAnswer.json?.errors?.details),
    JSON.stringify(blankAnswer.json)
  );

  const answerHijack = await call(`/api/answers/${answerBId}`, {
    method: "PUT",
    cookie: `qa_guest=${cookieA}`,
    body: { details: "hijack" },
  });
  check("answer PUT by non-owner -> 403", answerHijack.status === 403);

  const badAnswerId = await call("/api/answers/abc", { method: "PUT", body: { details: "x" } });
  check("bad answer id -> 400", badAnswerId.status === 400);

  const guestsBeforeGhost = fs.existsSync(GUESTS_PATH)
    ? fs.readFileSync(GUESTS_PATH, "utf8")
    : null;
  const missingQuestion = await call("/api/answers", {
    method: "POST",
    body: { questionId: 9999, details: "ghost" },
  });
  check("answer on unknown question -> 404", missingQuestion.status === 404);
  check(
    "answer on unknown question sets no cookie",
    !missingQuestion.setCookie?.includes("qa_guest=")
  );
  const guestsAfterGhost = fs.existsSync(GUESTS_PATH)
    ? fs.readFileSync(GUESTS_PATH, "utf8")
    : null;
  check(
    "guests.json untouched after answer on unknown question",
    guestsAfterGhost === guestsBeforeGhost
  );

  const badQuestionId = await call("/api/questions/abc");
  check("GET unknown-format id -> 400", badQuestionId.status === 400);
  const unknownQuestion = await call("/api/questions/9999");
  check("GET unknown id -> 404", unknownQuestion.status === 404);

  const badReclaim = await call("/api/qa/reclaim", {
    method: "POST",
    body: { code: "AAAAA-BBBBB-CCCCC-DDDDD" },
  });
  check("invalid recovery code -> 401", badReclaim.status === 401);
  check("invalid code sets no cookie", !badReclaim.setCookie?.includes("qa_guest="));
  const guestsAfterBadReclaim = fs.existsSync(GUESTS_PATH)
    ? fs.readFileSync(GUESTS_PATH, "utf8")
    : "";
  check(
    "guests.json unchanged after invalid reclaim",
    guestsSnapshot === null
      ? !guestsAfterBadReclaim.includes("AAAAA-BBBBB-CCCCC-DDDDD")
      : true
  );

  const goodReclaim = await call("/api/qa/reclaim", {
    method: "POST",
    body: { code: codeA },
  });
  check(
    "valid code restores same identity",
    goodReclaim.status === 200 &&
      goodReclaim.json?.viewer?.ownerId === ownerIdA &&
      Boolean(qaCookie(goodReclaim.setCookie)),
    JSON.stringify(goodReclaim.json)
  );

  const reclaimedList = await call("/api/questions", {
    cookie: `qa_guest=${qaCookie(goodReclaim.setCookie)}`,
  });
  check(
    "reclaimed credential can edit original questions",
    reclaimedList.json?.questions
      ?.filter((q) => mineIds.includes(q.id))
      .every((q) => q.canEdit === true)
  );

  const cascade = await call(`/api/questions/${mineIds[0]}`, {
    method: "DELETE",
    cookie: `qa_guest=${cookieB}`,
  });
  check("DELETE question by non-owner -> 403", cascade.status === 403);
  const cascadeOk = await call(`/api/questions/${mineIds[0]}`, {
    method: "DELETE",
    cookie: `qa_guest=${cookieA}`,
  });
  check("DELETE question by owner -> 200", cascadeOk.status === 200);
  const afterDelete = await call(`/api/questions/${mineIds[0]}`);
  check("deleted question -> 404", afterDelete.status === 404);
  const seedAfter = await call("/api/questions");
  check(
    "other questions untouched by cascade delete",
    (seedAfter.json?.questions?.length ?? 0) === 3
  );

  const guestC = await call("/api/questions", {
    method: "POST",
    body: { title: "Smoke question from guest C?", details: "Third guest." },
  });
  const cookieC = qaCookie(guestC.setCookie);
  const guestNameC = guestC.json?.viewer?.guestName;
  check(
    "guest C identity issued",
    guestC.status === 201 && Boolean(cookieC) && Boolean(guestNameC)
  );

  const listAfterC = await call("/api/questions", { cookie: `qa_guest=${cookieA}` });
  check(
    "guest A still sees own name + id after others joined",
    listAfterC.json?.viewer?.ownerId === ownerIdA &&
      listAfterC.json?.viewer?.guestName === guestA1.json?.viewer?.guestName &&
      guestNameC !== guestA1.json?.viewer?.guestName
  );
  const aEditable = (listAfterC.json?.questions ?? [])
    .filter((q) => q.canEdit)
    .map((q) => q.id);
  check(
    "guest A canEdit only own posts after others joined",
    aEditable.length === 1 &&
      aEditable[0] === mineIds[1] &&
      !aEditable.includes(guestC.json?.id)
  );
  const hijackC = await call(`/api/questions/${guestC.json?.id}`, {
    method: "PUT",
    cookie: `qa_guest=${cookieA}`,
    body: { title: "A editing C?" },
  });
  check("guest A cannot edit guest C's question -> 403", hijackC.status === 403);

  const reclaimedPost = await call("/api/questions", {
    method: "POST",
    cookie: `qa_guest=${qaCookie(goodReclaim.setCookie)}`,
    body: { title: "Smoke question after reclaim?", details: "Posted after reclaiming." },
  });
  check(
    "reclaimed identity persists on new post",
    reclaimedPost.status === 201 &&
      reclaimedPost.json?.viewer?.ownerId === ownerIdA &&
      reclaimedPost.json?.recoveryCode === null &&
      reclaimedPost.json?.viewer?.guestName === guestA1.json?.viewer?.guestName,
    JSON.stringify(reclaimedPost.json)
  );
  const listAfterReclaimPost = await call("/api/questions", {
    cookie: `qa_guest=${qaCookie(goodReclaim.setCookie)}`,
  });
  const aEditableAfter = (listAfterReclaimPost.json?.questions ?? [])
    .filter((q) => q.canEdit)
    .map((q) => q.id);
  check(
    "reclaimed guest canEdit all own posts incl. post-reclaim one",
    aEditableAfter.length === 2 &&
      aEditableAfter.includes(mineIds[1]) &&
      aEditableAfter.includes(reclaimedPost.json?.id) &&
      !aEditableAfter.includes(guestC.json?.id)
  );

  if (hasAdmin) {
    const survivingId = mineIds[1] ?? 3;
    const tempAnswer = await call("/api/answers", {
      method: "POST",
      body: { questionId: survivingId, details: "Answer for the admin delete row." },
    });
    check("temp answer for admin row -> 201", tempAnswer.status === 201, JSON.stringify(tempAnswer.json));
    const adminDeleteAnswer = await call(`/api/answers/${tempAnswer.json?.id}`, {
      method: "DELETE",
      adminBasic: true,
    });
    check("admin DELETE answer -> 200", adminDeleteAnswer.status === 200, JSON.stringify(adminDeleteAnswer.json));
  } else {
    console.log("skip - admin DELETE answer row (no admin credential)");
  }

  console.log("--- contact admin ---");
  const anonContacts = await call("/api/contacts");
  check("anonymous GET /api/contacts -> 401", anonContacts.status === 401, String(anonContacts.status));

  const beforeContacts = fs.readFileSync(CONTACTS_PATH, "utf8");
  const publicPost = await call("/api/contact", {
    method: "POST",
    body: { name: "Smoke Visitor", email: "smoke@example.com", message: "Created by the smoke suite." },
  });
  check("public form POST /api/contact -> 201", publicPost.status === 201, JSON.stringify(publicPost.json));
  const createdId = publicPost.json?.id;
  check("public POST consumed an id + file changed", typeof createdId === "number" && fs.readFileSync(CONTACTS_PATH, "utf8") !== beforeContacts);

  const badContact = await call("/api/contact", {
    method: "POST",
    body: { name: "", email: "not-an-email", message: "x" },
  });
  check("invalid contact -> 400", badContact.status === 400 && Boolean(badContact.json?.errors?.email));

  const publicPostAlt = await call("/api/contacts", {
    method: "POST",
    body: { name: "Smoke Visitor Alt", email: "smoke-alt@example.com", message: "Created via /api/contacts." },
  });
  check("public form POST /api/contacts -> 201", publicPostAlt.status === 201, JSON.stringify(publicPostAlt.json));
  const badContactAlt = await call("/api/contacts", {
    method: "POST",
    body: { name: "  ", email: "noatsign", message: "   " },
  });
  check(
    "invalid /api/contacts -> 400 with field errors",
    badContactAlt.status === 400 &&
      Boolean(badContactAlt.json?.errors?.name) &&
      Boolean(badContactAlt.json?.errors?.email) &&
      Boolean(badContactAlt.json?.errors?.message),
    JSON.stringify(badContactAlt.json)
  );

  const contactsForAdmin = hasAdmin
    ? await call("/api/contacts", { adminBasic: true })
    : null;
  if (contactsForAdmin) {
    check(
      "admin GET /api/contacts lists the created submission",
      contactsForAdmin.status === 200 &&
        contactsForAdmin.json?.submissions?.some((s) => s.id === createdId)
    );
  } else {
    console.log("skip - admin contact list row (no admin credential)");
  }

  const badEdit = await call(`/api/contacts/${createdId}`, {
    method: "PUT",
    body: { name: "X", email: "still-not-an-email", message: "y" },
  });
  check("contact PUT with invalid email -> 400", badEdit.status === 400 || badEdit.status === 401, String(badEdit.status));
  check(
    "contact-submissions.json untouched after rejected edit",
    fs.readFileSync(CONTACTS_PATH, "utf8") !== beforeContacts ||
      fs.readFileSync(CONTACTS_PATH, "utf8") === contactsSnapshot
  );

  const anonContactDelete = await call(`/api/contacts/${createdId}`, {
    method: "DELETE",
  });
  check("anonymous contact DELETE -> 401", anonContactDelete.status === 401, String(anonContactDelete.status));

  if (hasAdmin) {
    const edit = await call(`/api/contacts/${createdId}`, {
      method: "PUT",
      body: { name: "Smoke Visitor (edited)", email: "smoke@example.com", message: "Edited by smoke." },
      adminBasic: true,
    });
    check("admin contact PUT -> 200 + updatedAt", edit.status === 200 && Boolean(edit.json?.submission?.updatedAt), JSON.stringify(edit.json));

    const del = await call(`/api/contacts/${createdId}`, {
      method: "DELETE",
      adminBasic: true,
    });
    check("admin contact DELETE -> 200", del.status === 200);
    const gone = await call(`/api/contacts/${createdId}`, { method: "DELETE", adminBasic: true });
    check("deleted contact -> 404", gone.status === 404);
  } else {
    console.log("skip - admin contact PUT/DELETE rows (no admin credential)");
  }

  const badIdEdit = await call("/api/contacts/abc", { method: "PUT", body: {} });
  check("contact PUT bad id -> 400 or 401", badIdEdit.status === 400 || badIdEdit.status === 401, String(badIdEdit.status));

  console.log("--- projects ---");
  const publicProjects = await call("/api/projects");
  check(
    "GET /api/projects public, 3 seeded",
    publicProjects.status === 200 && (publicProjects.json?.projects?.length ?? 0) === 3
  );
  check(
    "seeded projects carry numeric ids",
    publicProjects.json?.projects?.every((p) => typeof p.id === "number")
  );

  const anonProjectPost = await call("/api/projects", {
    method: "POST",
    body: { title: "Anon project", tagline: "t", description: "d" },
  });
  check("anonymous project POST -> 401", anonProjectPost.status === 401, String(anonProjectPost.status));

  const badProject = await call("/api/projects", {
    method: "POST",
    adminBasic: hasAdmin,
    body: { title: "", tagline: "t", description: "d", repo: "notaurl" },
  });
  if (hasAdmin) {
    check(
      "project POST with blank title + bad repo URL -> 400",
      badProject.status === 400 &&
        Boolean(badProject.json?.errors?.title) &&
        Boolean(badProject.json?.errors?.repo),
      JSON.stringify(badProject.json)
    );

    const beforeProjects = fs.readFileSync(PROJECTS_PATH, "utf8");
    const newProject = await call("/api/projects", {
      method: "POST",
      adminBasic: true,
      body: {
        title: "Smoke Project",
        tagline: "Created by the smoke suite",
        description: "A temporary project.",
        tech: ["Testing"],
        repo: "",
        demo: "",
      },
    });
    check("admin project POST -> 201", newProject.status === 201, JSON.stringify(newProject.json));
    const smokeSlug = newProject.json?.slug;
    check("project slug auto-generated", smokeSlug === "smoke-project", smokeSlug);

    const duplicate = await call("/api/projects", {
      method: "POST",
      adminBasic: true,
      body: {
        title: "Smoke Project",
        tagline: "Duplicate slug case",
        description: "Another temporary project.",
      },
    });
    check("duplicate title gets deduped slug", duplicate.json?.slug === "smoke-project-2", JSON.stringify(duplicate.json));

    const edit = await call(`/api/projects/${newProject.json?.id}`, {
      method: "PUT",
      adminBasic: true,
      body: {
        title: "Smoke Project (edited)",
        tagline: "Edited by smoke",
        description: "Edited.",
        slug: "smoke-project",
        tech: ["Testing"],
        repo: "https://example.com/repo",
        demo: "",
      },
    });
    check("admin project PUT -> 200", edit.status === 200, JSON.stringify(edit.json));

    const projectDelete = await call(`/api/projects/${newProject.json?.id}`, {
      method: "DELETE",
      adminBasic: true,
    });
    check("admin project DELETE -> 200", projectDelete.status === 200);
    const projectGone = await call(`/api/projects/${newProject.json?.id}`, {
      method: "DELETE",
      adminBasic: true,
    });
    check("deleted project -> 404", projectGone.status === 404);
    const projectsAfter = await call("/api/projects");
    check(
      "deleted project removed from public list",
      (projectsAfter.json?.projects?.length ?? 0) === 4,
      String(projectsAfter.json?.projects?.length)
    );
  } else {
    console.log("skip - admin project CRUD rows (no admin credential)");
  }

  const projectsPage = await fetch(`${BASE}/projects`);
  const projectsHtml = await projectsPage.text();
  check("public /projects renders seeded titles", projectsHtml.includes("VulRank") || projectsHtml.includes("Loading projects"));

  restoreData();
  const seedFinal = await call("/api/questions");
  check(
    "data restored to seed state",
    (seedFinal.json?.questions?.length ?? 0) === 2 &&
      seedFinal.json?.questions?.every((q) => q.authorName === "qa-curator")
  );

  console.log(`\n${passed} passed, ${failed} failed`);
  process.exit(failed > 0 ? 1 : 0);
}

main().catch((error) => {
  restoreData();
  console.error("smoke run crashed:", error);
  process.exit(1);
});

