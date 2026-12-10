#!/usr/bin/env node
/**
 * One-off check: with NO admin settings (no ADMIN_USERNAME,
 * ADMIN_PASSWORD_HASH, SESSION_SECRET), admin access must be impossible:
 *   - Basic Auth -> 401 (no credentials to compare against)
 *   - a forged session cookie signed with an EMPTY HMAC key -> rejected
 * The server is started with the admin env vars stripped.
 */

import { spawn } from "node:child_process";
import { createHmac } from "node:crypto";

const PORT = 37775;
const BASE = `http://localhost:${PORT}`;

const forgeEmptyKeyToken = () => {
  const payload = Buffer.from(
    JSON.stringify({ exp: Math.floor(Date.now() / 1000) + 3600 })
  ).toString("base64url");
  const signature = createHmac("sha256", "")
    .update(payload)
    .digest("base64url");
  return `admin_session=${payload}.${signature}`;
};

const call = async (path, { method = "GET", headers = {}, body } = {}) => {
  const response = await fetch(`${BASE}${path}`, {
    method,
    headers: { "Content-Type": "application/json", ...headers },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  let json = null;
  try {
    json = await response.json();
  } catch {
    /* non-JSON */
  }
  return { status: response.status, json };
};

const server = spawn(process.execPath, ["node_modules/next/dist/bin/next", "start", "-p", String(PORT)], {
  cwd: process.cwd(),
  env: {
    ...process.env,
    // Strip every admin setting.
    ADMIN_USERNAME: "",
    ADMIN_PASSWORD_HASH: "",
    SESSION_SECRET: "",
    DATABASE_URL: process.env.DATABASE_URL,
  },
  stdio: "ignore",
});

let passed = 0;
let failed = 0;
const check = (label, ok, extra) => {
  if (ok) {
    passed += 1;
    console.log(`ok   - ${label}`);
  } else {
    failed += 1;
    console.log(`FAIL - ${label}${extra ? ` (${extra})` : ""}`);
  }
};

try {
  await new Promise((resolve) => setTimeout(resolve, 8000));

  const basic = await call("/api/blogs", {
    method: "POST",
    headers: {
      Authorization: `Basic ${Buffer.from("admin:admin").toString("base64")}`,
    },
    body: { title: "Nope", content: "Nope" },
  });
  check("Basic Auth with guessed creds -> 401", basic.status === 401, String(basic.status));

  const forged = await call("/api/blogs", {
    method: "POST",
    headers: { Cookie: forgeEmptyKeyToken() },
    body: { title: "Nope", content: "Nope" },
  });
  check("forged empty-key session cookie -> 401", forged.status === 401, String(forged.status));

  const adminList = await call("/api/contacts", {
    headers: { Cookie: forgeEmptyKeyToken() },
  });
  check("forged cookie cannot read admin contact list -> 401", adminList.status === 401, String(adminList.status));

  const login = await call("/api/auth/login", {
    method: "POST",
    body: { username: "admin", password: "admin" },
  });
  check("login fails without configured credentials -> 401", login.status === 401, String(login.status));

  console.log(`\n${passed} passed, ${failed} failed`);
  process.exitCode = failed > 0 ? 1 : 0;
} finally {
  server.kill();
}
