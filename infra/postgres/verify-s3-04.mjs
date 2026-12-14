import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { createRequire } from "node:module";
import { PrismaClient as Users } from "../../apps/user-service/generated/prisma/index.js";
import { PrismaClient as Events } from "../../apps/event-service/generated/prisma/index.js";
import { AppModule as UserModule } from "../../apps/user-service/dist/app.module.js";
import { AppModule as EventModule } from "../../apps/event-service/dist/app.module.js";
import { transitionEvent } from "../../apps/event-service/dist/lifecycle.js";

function runtime(service) {
  const url = new URL(process.env["WGMS_TEST_" + service.toUpperCase() + "_URL"]);
  assert.equal(url.hostname, "127.0.0.1");
  assert.equal(url.username, service + "_app");
  assert.equal(url.pathname, "/wgms_" + service + "_db");
  assert.ok(url.search === "" || url.search === "?connection_limit=5");
  return url.href;
}
const eventUrl = runtime("event"),
  userUrl = runtime("user");
const users = new Users({ datasourceUrl: userUrl }),
  events = new Events({ datasourceUrl: eventUrl });
const { NestFactory } = createRequire(
  new URL("../../apps/user-service/package.json", import.meta.url),
)("@nestjs/core");
const token = randomUUID();
Object.assign(process.env, {
  NODE_ENV: "test",
  DATABASE_URL: eventUrl,
  INTERNAL_SERVICE_TOKEN: token,
  BROKER_URL: "",
});
const options = { logger: false, abortOnError: false };
const eventApp = await NestFactory.create(EventModule, options);
let userApp;
try {
  await eventApp.listen(0, "127.0.0.1");
  const eventOrigin = await eventApp.getUrl();
  Object.assign(process.env, { DATABASE_URL: userUrl, EVENT_SERVICE_ORIGIN: eventOrigin });
  userApp = await NestFactory.create(UserModule, options);
  await userApp.listen(0, "127.0.0.1");
  const origin = await userApp.getUrl();
  const owner = randomUUID(),
    admin = randomUUID(),
    staff = randomUUID();
  await users.user.createMany({
    data: [owner, admin, staff].map((id) => ({
      id,
      emailNormalized: id + "@example.test",
      displayName: "Synthetic",
    })),
  });
  const roles = Object.fromEntries(
    (await users.role.findMany({ where: { isSystem: true } })).map((role) => [role.name, role.id]),
  );
  const a = randomUUID(),
    b = randomUUID(),
    pending = randomUUID();
  await events.weddingEvent.createMany({
    data: [a, b].map((id) => ({
      id,
      ownerId: owner,
      title: "Synthetic",
      coupleNames: ["A", "B"],
      startsAt: new Date(),
    })),
  });
  await users.eventAssignment.createMany({
    data: [a, b, pending].map((eventId) => ({ eventId, userId: owner, roleId: roles.OWNER })),
  });
  const stateUrl = eventOrigin + "/internal/events/" + a + "/staff-state";
  assert.equal((await fetch(stateUrl)).status, 404);
  const bearer = { authorization: "Bearer " + token };
  assert.deepEqual(await (await fetch(stateUrl, { headers: bearer })).json(), {
    data: { id: a, status: "DRAFT" },
  });
  async function request(status, actor, eventId, method = "GET", body, id) {
    const response = await fetch(
      origin + "/events/" + eventId + "/assignments" + (id ? "/" + id : ""),
      {
        method,
        headers: { ...bearer, "x-actor-id": actor, "content-type": "application/json" },
        body: JSON.stringify(body),
      },
    );
    const result = await response.json();
    if (status === null) return { status: response.status, data: result.data };
    assert.equal(response.status, status, method + " " + (result.error?.code ?? "success"));
    return result.data;
  }
  const grant = { userId: staff, roleId: roles.COLLECTOR };
  await request(404, owner, pending);
  await request(404, owner, pending, "POST", grant);
  await request(403, owner, a, "POST", { ...grant, roleId: roles.OWNER });
  const management = await request(201, owner, a, "POST", {
    userId: admin,
    roleId: roles.EVENT_ADMIN,
  });
  await request(403, admin, b);
  await request(403, admin, a, "POST", { ...grant, roleId: roles.PLATFORM_ADMIN });
  await request(422, admin, a, "POST", { ...grant, eventId: b });
  const results = await Promise.all([
    request(null, admin, a, "POST", grant),
    request(null, admin, a, "POST", grant),
  ]);
  assert.deepEqual(results.map((x) => x.status).sort(), [201, 409]);
  const assignment = results.find((x) => x.status === 201).data;
  const patch = { roleId: roles.VIEWER, expectedVersion: 1 };
  await request(404, owner, b, "PATCH", patch, assignment.id);
  await request(404, owner, b, "DELETE", { expectedVersion: 1 }, assignment.id);
  await request(403, admin, a, "PATCH", { ...patch, roleId: roles.OWNER }, assignment.id);
  assert.equal((await request(200, admin, a, "PATCH", patch, assignment.id)).version, 2);
  await request(409, admin, a, "DELETE", { expectedVersion: 1 }, assignment.id);
  await request(200, admin, a, "DELETE", { expectedVersion: 2 }, assignment.id);
  const logs = await users.outboxEvent.findMany({
    where: { aggregateId: assignment.id },
    orderBy: { aggregateVersion: "asc" },
  });
  assert.deepEqual(
    logs.map((row) => row.eventType),
    [
      "rbac.event_assignment_created",
      "rbac.event_assignment_updated",
      "rbac.event_assignment_revoked",
    ],
  );
  assert(logs.every((row) => row.eventIdScope === a && row.payloadJson.actorUserId === admin));
  await request(200, owner, a, "DELETE", { expectedVersion: 1 }, management.id);
  await request(403, admin, a, "POST", grant);
  const reactivated = await request(201, owner, a, "POST", {
    userId: admin,
    roleId: roles.EVENT_ADMIN,
  });
  assert.equal(reactivated.id, management.id);
  for (const [eventId, steps] of [
    [a, ["UPCOMING", "ACTIVE", "COMPLETED", "ARCHIVED"]],
    [b, ["CANCELLED"]],
  ]) {
    for (const [index, toStatus] of steps.entries()) {
      await transitionEvent(
        events,
        {
          correlationId: randomUUID(),
          currentAccess: async () => ({
            actorId: owner,
            eventId,
            role: "OWNER",
            active: true,
            permissions: ["events.transition"],
          }),
          archiveReady: async () => true,
        },
        { eventId, expectedVersion: index + 1, toStatus, reason: "Synthetic closure" },
      );
    }
    await request(200, owner, eventId);
    await request(409, owner, eventId, "POST", grant);
  }
  await request(
    409,
    owner,
    a,
    "PATCH",
    { ...patch, expectedVersion: reactivated.version },
    management.id,
  );
  await request(409, owner, a, "DELETE", { expectedVersion: reactivated.version }, management.id);
  await eventApp.close();
  await request(503, owner, a, "POST", grant);
  assert.equal(
    await users.eventAssignment.count({ where: { userId: staff, status: "ACTIVE" } }),
    0,
  );
  console.log(
    "PASS WG-S3-04 staff delegation, isolation, revocation, auditing and lifecycle admission",
  );
} finally {
  await userApp?.close();
  if (eventApp.getHttpServer().listening) await eventApp.close();
  await Promise.all([events.$disconnect(), users.$disconnect()]);
}
