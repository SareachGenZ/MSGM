import assert from "node:assert/strict";

function mergeCookieJar(jar, setCookieHeaders) {
  for (const header of setCookieHeaders) {
    const [pair] = header.split(";");
    const eqIndex = pair.indexOf("=");
    if (eqIndex <= 0) continue;
    const name = pair.slice(0, eqIndex).trim();
    const value = pair.slice(eqIndex + 1).trim();
    if (value) {
      jar.set(name, value);
    } else {
      jar.delete(name);
    }
  }
}

export function formatCookieJar(jar) {
  return [...jar.entries()].map(([k, v]) => `${k}=${v}`).join("; ");
}

export async function signInWeb(webOrigin, email, password) {
  const jar = new Map();
  const csrfRes = await fetch(`${webOrigin}/api/auth/csrf`);
  assert.equal(csrfRes.status, 200);
  mergeCookieJar(jar, csrfRes.headers.getSetCookie());
  const csrfJson = await csrfRes.json();

  const res = await fetch(`${webOrigin}/api/auth/callback/credentials`, {
    method: "POST",
    headers: {
      "content-type": "application/x-www-form-urlencoded",
      cookie: formatCookieJar(jar),
    },
    body: new URLSearchParams({
      csrfToken: csrfJson.csrfToken,
      email,
      password,
      callbackUrl: "/dashboard",
      json: "true",
    }),
    redirect: "manual",
  });
  assert.ok(
    res.status === 200 || res.status === 302,
    `Unexpected web sign-in status ${res.status}`,
  );
  mergeCookieJar(jar, res.headers.getSetCookie());
  assert.ok(jar.has("authjs.session-token"), "Expected HttpOnly BFF session cookie");
  return jar;
}
