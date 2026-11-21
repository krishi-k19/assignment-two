import { createHmac } from "crypto";
import fs from "fs";
import { execSync } from "child_process";

const BASE = process.env.SMOKE_BASE ?? "http://localhost:3100";
const QA = "data/qa.json";
const GUESTS = "data/guests.json";
const PROJECTS = "data/projects.json";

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
  const env = {};
  for (const line of fs.readFileSync(".env.local", "utf8").split(/\r?\n/)) {
    const match = /^([A-Z0-9_]+)=(.*)$/.exec(line.trim());
    if (match) env[match[1]] = match[2].trim();
  }
  return env;
}
const env = loadEnvLocal();
const secret = (env.SESSION_SECRET || env.ADMIN_PASSWORD_HASH || "").trim();
const payload = Buffer.from(
  JSON.stringify({ exp: Math.floor(Date.now() / 1000) + 3600 })
).toString("base64url");
const signature = createHmac("sha256", secret)
  .update(payload)
  .digest("base64url");
const adminCookie = `admin_session=${payload}.${signature}`;

function readOnly(file, on) {
  execSync(`attrib ${on ? "+R" : "-R"} "${file}"`);
}

const snapshots = {
  [QA]: fs.readFileSync(QA, "utf8"),
  [GUESTS]: fs.readFileSync(GUESTS, "utf8"),
  [PROJECTS]: fs.readFileSync(PROJECTS, "utf8"),
};

async function postJson(path, body, headers = {}) {
  const response = await fetch(`${BASE}${path}`, {
    method: "POST",
    headers: { "content-type": "application/json", ...headers },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  let json = null;
  try {
    json = await response.json();
  } catch {}
  return { status: response.status, json, setCookie: response.headers.get("set-cookie") };
}

try {
  console.log("--- halfway failure: question save ---");
  readOnly(QA, true);
  const blockedQ = await postJson("/api/questions", {
    title: "Halfway question?",
    details: "Should fail and roll back.",
  });
  check("question POST with broken qa.json -> 500", blockedQ.status === 500, String(blockedQ.status));
  check(
    "no guest left behind after failed question save",
    fs.readFileSync(GUESTS, "utf8") === snapshots[GUESTS],
    "guests.json changed"
  );
  check("failed save issues no cookie", !blockedQ.setCookie?.includes("qa_guest="));

  readOnly(QA, false);
  const retryQ = await postJson("/api/questions", {
    title: "Halfway question?",
    details: "Retry after the write works again.",
  });
  const cookieQ = /qa_guest=([^;]+)/.exec(retryQ.setCookie ?? "")?.[1] ?? null;
  check(
    "retry -> 201 + recovery code + cookie (access kept)",
    retryQ.status === 201 &&
      Boolean(cookieQ) &&
      /^[2-9A-HJKMNPQRSTUVWXYZ]{5}(-[2-9A-HJKMNPQRSTUVWXYZ]{5}){3}$/.test(
        retryQ.json?.recoveryCode ?? ""
      ),
    JSON.stringify(retryQ.json)
  );

  console.log("--- halfway failure: answer save ---");
  const questionId = retryQ.json?.id;
  const guestsBeforeAnswer = fs.readFileSync(GUESTS, "utf8");
  readOnly(QA, true);
  const blockedA = await postJson("/api/answers", {
    questionId,
    details: "Guest created then the answer write failed.",
  });
  check("answer POST with broken qa.json -> 500", blockedA.status === 500, String(blockedA.status));
  check(
    "no guest left behind after failed answer save",
    fs.readFileSync(GUESTS, "utf8") === guestsBeforeAnswer,
    "guests.json changed"
  );

  readOnly(QA, false);
  const retryA = await postJson("/api/answers", {
    questionId,
    details: "Retry after the write works again.",
  });
  check(
    "answer retry -> 201 with own identity",
    retryA.status === 201 && Boolean(/qa_guest=/.exec(retryA.setCookie ?? "")),
    JSON.stringify(retryA.json)
  );

  console.log("--- tab titles show latest content without rebuild ---");
  const projects = await (await fetch(`${BASE}/api/projects`)).json();
  const vulrank = projects.projects.find((p) => p.slug === "vulrank");
  const editedTitle = `${vulrank.title} (runtime edit)`;
  const editRes = await fetch(`${BASE}/api/projects/${vulrank.id}`, {
    method: "PUT",
    headers: { "content-type": "application/json", cookie: adminCookie },
    body: JSON.stringify({ ...vulrank, title: editedTitle }),
  });
  check("admin project title edit -> 200", editRes.status === 200, JSON.stringify(await editRes.json()));
  const editedHtml = await (await fetch(`${BASE}/projects/vulrank`)).text();
  check(
    "project tab title reflects edit without rebuild",
    editedHtml.includes(`<title>${editedTitle}</title>`),
    editedHtml.match(/<title>.*?<\/title>/)?.[0] ?? "no title tag"
  );

  const blogRes = await postJson(
    "/api/blogs",
    {
      title: "Fresh Title Check",
      content: "Runtime-created post for the title check.",
      isPublic: true,
      tags: [],
    },
    { cookie: adminCookie }
  );
  check("admin blog create -> 201", blogRes.status === 201, JSON.stringify(blogRes.json));
  const blogSlug = blogRes.json?.slug;
  const blogHtml = await (await fetch(`${BASE}/blogs/${blogSlug}`)).text();
  check(
    "blog tab title reflects runtime-created post",
    blogHtml.includes("<title>Fresh Title Check</title>"),
    blogHtml.match(/<title>.*?<\/title>/)?.[0] ?? "no title tag"
  );
  const blogDelete = await fetch(`${BASE}/api/blogs/${blogRes.json?.id}`, {
    method: "DELETE",
    headers: { cookie: adminCookie },
  });
  check("temp blog deleted", blogDelete.status === 200);
} finally {
  for (const [file, content] of Object.entries(snapshots)) {
    try {
      execSync(`attrib -R "${file}"`);
    } catch {}
    fs.writeFileSync(file, content);
  }
  console.log("data files restored");
}

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed > 0 ? 1 : 0);
