import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { setTimeout as delay } from "node:timers/promises";
import { PrismaClient as Gift } from "../../apps/gift-service/generated/prisma/index.js";
import { PrismaClient as Reporting } from "../../apps/reporting-service/generated/prisma/index.js";
import { applyProjection, routingKeys } from "../../apps/reporting-service/dist/projections.js";
import { buildOutboxWireEnvelope } from "../../packages/observability/dist/index.js";

// The parent fixture validates loopback URLs. Deliver only this synthetic wedding's outbox.
async function replay(eventId) {
  const gift = new Gift({ datasourceUrl: process.env.WGMS_TEST_GIFT_URL });
  const db = new Reporting({ datasourceUrl: process.env.WGMS_TEST_REPORTING_URL });
  try {
    const messages = await gift.outboxEvent.findMany({
      where: { eventIdScope: eventId, eventType: { in: routingKeys } },
    });
    for (const row of messages) await applyProjection(db, buildOutboxWireEnvelope(row));
  } finally {
    await Promise.all([gift.$disconnect(), db.$disconnect()]);
  }
}
export async function verifyReportWeb({
  webOrigin,
  evA,
  guestId,
  webOwnerA,
  webCollector,
  webViewer,
}) {
  const { verifyMixedCash, verifySnapshot } = await import("./verify-s8-07.mjs");
  const expected = await verifyMixedCash({
    webOrigin,
    evA,
    guestId,
    webOwnerA,
    webCollector,
    replay,
  });
  const dash = (user, partition = user.partition) =>
    fetch(webOrigin + "/api/bff/events/" + evA + "?view=dashboard", {
      headers: { cookie: user.cookie, "x-wgms-partition": partition },
    });
  assert.equal((await dash(webCollector)).status, 403);
  assert.equal((await dash(webOwnerA, randomUUID())).status, 409);
  const response = await dash(webViewer);
  assert.equal(response.status, 200);
  assert.match(response.headers.get("cache-control"), /no-store/);
  const dashboard = await response.json();
  assert.equal(dashboard.eventId, evA);
  assert.deepEqual(dashboard.gifts.verifiedCash, expected);
  assert.equal(dashboard.gifts.awaitingVerification, process.env.WGMS_TEST_CHROME ? 1 : 2);
  const call = (path, user = webOwnerA, method = "GET", body, origin = webOrigin) =>
    fetch(webOrigin + "/api/bff/reports/" + evA + "/" + path, {
      method,
      headers: {
        cookie: user.cookie,
        "x-wgms-partition": user.partition,
        origin,
        "content-type": "application/json",
        "idempotency-key": randomUUID(),
      },
      body: JSON.stringify(body),
    });
  assert.equal((await call("summary", webCollector)).status, 403);
  assert.equal((await call("summary", { ...webOwnerA, partition: "expired" })).status, 409);
  assert.equal((await call("summary?currency=USD&currency=KHR")).status, 400);
  assert.equal((await (await call("access", webViewer)).json()).data.export, false);
  const res = await call("summary?status=VERIFIED");
  assert.equal(res.status, 200);
  const { data } = await res.json();
  assert.equal(data.eventId, evA);
  assert.deepEqual(data.verifiedCash, expected);
  const body = {
    reportType: "SUMMARY",
    timezone: data.timezone,
    format: "XLSX",
    filters: { status: "VERIFIED" },
  };
  assert.equal(
    (await call("exports", webOwnerA, "POST", body, "https://other.invalid")).status,
    403,
  );
  const created = await call("exports", webOwnerA, "POST", body);
  assert.equal(created.status, 202);
  const path = "exports/" + (await created.json()).data.jobId;
  for (let i = 0; i < 80; i++) {
    const { data: job } = await (await call(path)).json();
    if (job.status === "SUCCEEDED") break;
    assert.notEqual(job.status, "FAILED", job.errorCode);
    await delay(150);
  }
  await verifySnapshot(path.split("/")[1], data);
  assert.equal((await call(path + "/download", webViewer, "POST")).status, 403);
  const file = await call(path + "/download", webOwnerA, "POST");
  assert.equal(file.status, 200);
  assert.match(file.headers.get("cache-control"), /no-store/);
  assert.equal(Buffer.from(await file.arrayBuffer()).readUInt32LE(), 0x04034b50);
  console.log("PASS WG-S8-04 signed-in BFF, partition, CSRF, roles, polling and binary download");
}
export async function checkReportPage({ command, waitFor, evaluate, resize, webOrigin, evA }) {
  await command("Page.navigate", { url: webOrigin + "/events/" + evA + "/reports" });
  await waitFor('document.querySelector(".report-fresh")?.dataset.stale==="true"');
  await replay(evA);
  const click = async (name) => {
    const expression =
      '[...document.querySelectorAll("button")].find(b=>b.innerText===' +
      JSON.stringify(name) +
      '&&b.matches(":enabled"))';
    await waitFor("!!" + expression);
    await evaluate(expression + ".click()");
  };
  await click("Refresh");
  await waitFor('document.querySelector(".report-fresh")?.dataset.stale==="false"');
  for (const width of [1600, 375]) {
    await resize(width);
    await delay(300);
    assert.ok(
      await evaluate("document.documentElement.scrollWidth<=innerWidth"),
      "Report overflow " + width,
    );
  }
  await evaluate('document.querySelector(".report-view [name=status]").value="VERIFIED"');
  await click("Apply filters");
  await waitFor('document.querySelector(".report-caption")?.innerText.includes("Verified")');
  await click("Create export");
  await waitFor('document.body.innerText.includes("Download CSV")');
  await command("Emulation.setEmulatedMedia", { media: "print" });
  assert.ok(
    await evaluate(
      '!document.querySelector(".report-filters").offsetWidth&&!!document.querySelector(".report-scroll").offsetWidth',
    ),
  );
  await command("Emulation.setEmulatedMedia", { media: "screen" });
  await command("Page.navigate", { url: webOrigin + "/dashboard" });
  await waitFor('!!document.querySelector(".dash label select")');
  await evaluate(
    '(()=>{const s=document.querySelector(".dash label select");s.value=' +
      JSON.stringify(evA) +
      ';s.dispatchEvent(new Event("change",{bubbles:true}));})()',
  );
  await waitFor('!!document.querySelector(".dash-chart th")').catch(async (error) => {
    console.log(await evaluate('document.querySelector(".dash")?.innerText.slice(0,300)'));
    throw error;
  });
  for (const [width, unit] of [
    [375, "USD"],
    [1600, "KHR"],
  ]) {
    await resize(width);
    await evaluate(
      '(()=>{const s=document.querySelector(".dash-panel select");s.value=' +
        JSON.stringify(unit) +
        ';s.dispatchEvent(new Event("change",{bubbles:true}));})()',
    );
    await waitFor(
      'document.querySelector(".dash caption")?.innerText.includes(' + JSON.stringify(unit) + ")",
    );
    await delay(250);
    assert.ok(
      await evaluate("document.documentElement.scrollWidth<=innerWidth"),
      "Dashboard overflow " + width,
    );
    assert.ok(
      await evaluate(
        '!!document.querySelector(".dash-chart th[scope=row]") && !!document.querySelector(".dash-chart td strong").textContent',
      ),
    );
  }
  console.log("PASS WG-S8-06 dashboard layout, daily text values and separate currency views");
  console.log(
    "PASS WG-S8-04 mobile and desktop reports, stale recovery, filters, export and print",
  );
}
