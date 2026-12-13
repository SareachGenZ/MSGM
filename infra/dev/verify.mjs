import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { parseEnv } from "node:util";
import { formatCookieJar, signInWeb } from "../smoke/web-login.mjs";

const origin = "http://localhost:3000";
const { EMAIL, PASSWORD, ID } = parseEnv(readFileSync(".env.dev-admin.local", "utf8"));
const request = (path, headers = {}, method = "GET") =>
  fetch(origin + path, { headers, method, redirect: "manual", signal: AbortSignal.timeout(30000) });
assert.equal((await request("/api/bff/me")).status, 401);
const anonymous = await request("/dashboard");
assert.ok(
  [302, 307].includes(anonymous.status) && anonymous.headers.get("location")?.includes("/login"),
);
const jar = await signInWeb(origin, EMAIL, PASSWORD);
const headers = { cookie: formatCookieJar(jar) };
try {
  const me = await request("/api/bff/me", headers);
  assert.equal(me.status, 200);
  const { data } = await me.json();
  assert.ok(data.user.id === ID && data.platformPermissions.includes("users.manage"));
  const dashboard = await request("/dashboard", headers);
  assert.equal(dashboard.status, 200);
  assert.ok((await dashboard.text()).includes("Authorized Modules"));
  assert.equal((await request("/admin/users", headers)).status, 200);
} finally {
  const logout = await request("/api/bff/logout", { ...headers, origin }, "POST");
  assert.equal(logout.status, 200);
}
assert.equal((await request("/api/bff/me", headers)).status, 401);
console.log("PASS anonymous denial, admin login, dashboard, user management and logout");
