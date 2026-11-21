import fs from "fs";

const BASE = "http://localhost:3000";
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

async function call(path, method = "GET", body, headers = {}) {
  const response = await fetch(`${BASE}${path}`, {
    method,
    headers: {
      ...(body ? { "content-type": "application/json" } : {}),
      ...headers,
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  let json = null;
  try {
    json = await response.json();
  } catch {}
  return { status: response.status, json, headers: response.headers };
}

const FILES = ["data/qa.json", "data/guests.json", "data/contact-submissions.json"];
const snapshots = Object.fromEntries(FILES.map((f) => [f, fs.readFileSync(f, "utf8")]));

try {
  console.log("--- all pages on localhost:3000 ---");
  const routes = [
    "/", "/about-me", "/contact-me", "/contact-me-server-form",
    "/projects", "/projects/cyclone-cyan", "/projects/vulrank", "/projects/unknown-xyz",
    "/blogs", "/blogs/how-i-automated-my-job-applications",
    "/questions", "/questions/1", "/admin/blogs", "/admin/contacts",
    "/admin/projects", "/admin/questions", "/admin/login",
  ];
  let routeFails = 0;
  for (const route of routes) {
    try {
      const res = await fetch(`${BASE}${route}`, { redirect: "manual" });
      const ok = res.status === 200 || res.status === 302;
      if (!ok) {
        routeFails += 1;
        console.log(`FAIL - route ${route} -> ${res.status}`);
      }
    } catch (error) {
      routeFails += 1;
      console.log(`FAIL - route ${route} -> ${error.message}`);
    }
  }
  check("all 17 routes respond 200/302", routeFails === 0, `${routeFails} bad`);

  const home = await (await fetch(`${BASE}/`)).text();
  check("theme init script present (no-flash)", home.includes('localStorage.getItem("theme")'));
  check("dark theme default styling hooks in place", home.includes("bg-background"));

  console.log("--- contact: send + helpful errors ---");
  const c1 = await call("/api/contacts", "POST", {
    name: "Site Health Probe",
    email: "probe@example.com",
    message: "Health check message.",
  });
  check("valid /api/contacts -> 201", c1.status === 201 && c1.json?.ok === true, JSON.stringify(c1.json));
  const c2 = await call("/api/contact", "POST", {
    name: "Site Health Probe",
    email: "probe@example.com",
    message: "Health check message.",
  });
  check("valid /api/contact -> 201", c2.status === 201 && c2.json?.ok === true, JSON.stringify(c2.json));

  const badCases = [
    [{ name: "", email: "bad-email", message: "  " }, "blank name + bad email + blank message"],
    [{ name: "x", email: "noatsign", message: "hi" }, "email without @"],
    [{ name: "x", email: "a@b", message: "hi" }, "email without tld"],
  ];
  let badFails = 0;
  for (const [payload, label] of badCases) {
    const res = await call("/api/contacts", "POST", payload);
    const good = res.status === 400 && res.json?.errors && Object.keys(res.json.errors).length > 0;
    if (!good) {
      badFails += 1;
      console.log(`FAIL - invalid contact (${label}) -> ${res.status} ${JSON.stringify(res.json)}`);
    }
  }
  check("invalid contacts -> 400 with per-field errors", badFails === 0);

  console.log("--- guest recovery flow ---");
  const q = await call("/api/questions", "POST", {
    title: "Recovery probe?",
    details: "Testing reclaim keeps my identity.",
  });
  const code = q.json?.recoveryCode;
  const questionId = q.json?.id;
  check("new guest question -> 201 + code", q.status === 201 && /^[2-9A-HJKMNPQRSTUVWXYZ]{5}(-[2-9A-HJKMNPQRSTUVWXYZ]{3,5}){2,3}$/.test(code ?? ""), JSON.stringify(q.json));

  const reclaimWrong = await call("/api/qa/reclaim", "POST", { code: "22222-22222-22222-22222" });
  check("wrong recovery code -> 401, no cookie", reclaimWrong.status === 401 && !reclaimWrong.headers.get("set-cookie")?.includes("qa_guest="));

  const reclaim = await call("/api/qa/reclaim", "POST", { code });
  const reclaimedCookie = /qa_guest=([^;]+)/.exec(reclaim.headers.get("set-cookie") ?? "")?.[1];
  check("correct recovery code -> 200 + fresh cookie", reclaim.status === 200 && Boolean(reclaimedCookie), JSON.stringify(reclaim.json));

  const answer = await call("/api/answers", "POST", { questionId, details: "Posted after reclaiming my identity." }, { cookie: `qa_guest=${reclaimedCookie}` });
  check("reclaimed guest can post (access kept)", answer.status === 201, JSON.stringify(answer.json));
  check(
    "reclaimed post keeps original identity",
    answer.json?.authorName === q.json?.authorName,
    `${answer.json?.authorName} vs ${q.json?.authorName}`
  );

  console.log("--- broken saved data on server ---");
  const guestsBackup = fs.readFileSync("data/guests.json", "utf8");
  fs.writeFileSync("data/guests.json", "{corrupted!!not json");
  const reclaimCorrupt = await call("/api/qa/reclaim", "POST", { code });
  check(
    "corrupt guests.json -> concise JSON error, no stack",
    reclaimCorrupt.status === 500 &&
      typeof reclaimCorrupt.json?.error === "string" &&
      !JSON.stringify(reclaimCorrupt.json).includes("at ") &&
      !JSON.stringify(reclaimCorrupt.json).includes("SyntaxError"),
    JSON.stringify(reclaimCorrupt.json)
  );
  fs.writeFileSync("data/guests.json", guestsBackup);

  const qaBackup = fs.readFileSync("data/qa.json", "utf8");
  fs.writeFileSync("data/qa.json", "[{broken");
  const listCorrupt = await call("/api/questions", "GET");
  check(
    "corrupt qa.json -> concise JSON error",
    listCorrupt.status === 500 && typeof listCorrupt.json?.error === "string" && !JSON.stringify(listCorrupt.json).includes("SyntaxError"),
    JSON.stringify(listCorrupt.json)
  );
  fs.writeFileSync("data/qa.json", qaBackup);
} finally {
  for (const [file, content] of Object.entries(snapshots)) {
    fs.writeFileSync(file, content);
  }
  console.log("test data cleaned up (all files restored)");
}

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed > 0 ? 1 : 0);
