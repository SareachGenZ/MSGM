import { ConflictException, NotFoundException } from "@nestjs/common";
import { DOMAIN_EVENT_TYPES, EVENT_SCHEMA_VERSION } from "@wgms/contracts";
import { randomUUID } from "node:crypto";
import type { PrismaClient, Prisma } from "../generated/prisma/index.js";
import type { Scope } from "./session-access.js";

export type Command =
  | { action: "CREATE"; name: string }
  | ({ sessionId: string; expectedVersion: number } & (
      | { action: "OPEN" | "CLOSE" }
      | { action: "REOPEN"; reason: string }
      | { action: "ASSIGN"; userId: string }
      | { action: "REVOKE"; assignmentId: string }
    ));

async function change(tx: Prisma.TransactionClient, eventId: string, cmd: Command) {
  if (cmd.action === "CREATE") {
    const session = await tx.collectionSession.create({ data: { eventId, name: cmd.name } });
    return { session, assignment: null };
  }
  const { sessionId: id, expectedVersion } = cmd;
  const before = await tx.collectionSession.findFirst({ where: { eventId, id } });
  if (!before) throw new NotFoundException();
  const { status } = before;
  if (before.version !== expectedVersion) throw new ConflictException("Session version changed");
  const allowed = {
    OPEN: status === "DRAFT",
    CLOSE: status === "OPEN",
    REOPEN: status === "CLOSED",
    ASSIGN: status !== "CLOSED",
    REVOKE: true,
  };
  if (!allowed[cmd.action]) throw new ConflictException("Invalid session transition");
  const data: Prisma.CollectionSessionUpdateManyMutationInput = { version: { increment: 1 } };
  if (cmd.action === "OPEN" || cmd.action === "REOPEN") {
    data.status = "OPEN";
    data.openedAt = new Date();
    data.closedAt = null;
  } else if (cmd.action === "CLOSE") {
    data.status = "CLOSED";
    data.closedAt = new Date();
  }
  // All writers, including assignment changes, compete for the same session version.
  const result = await tx.collectionSession.updateMany({
    where: { eventId, id, status, version: expectedVersion },
    data,
  });
  if (result.count !== 1) throw new ConflictException("Session version changed");
  const session = await tx.collectionSession.findUniqueOrThrow({
    where: { eventId_id: { eventId, id } },
  });
  const where = { eventId, sessionId: id };
  if (cmd.action === "ASSIGN") {
    const userId = cmd.userId;
    const prior = await tx.collectorAssignment.findFirst({ where: { ...where, userId } });
    if (prior?.status === "ACTIVE") throw new ConflictException("Collector already assigned");
    const assignment = await tx.collectorAssignment.upsert({
      where: { sessionId_userId: { sessionId: id, userId } },
      create: { ...where, userId, status: "ACTIVE" },
      update: { status: "ACTIVE" },
    });
    return { session, assignment };
  }
  if (cmd.action === "REVOKE") {
    const prior = await tx.collectorAssignment.findFirst({
      where: { ...where, id: cmd.assignmentId, status: "ACTIVE" },
    });
    if (!prior) throw new NotFoundException();
    const assignment = await tx.collectorAssignment.update({
      where: { id: prior.id },
      data: { status: "REVOKED" },
    });
    return { session, assignment };
  }
  return { session, assignment: null };
}

export function writeSession(db: PrismaClient, scope: Scope, cmd: Command) {
  const { eventId, actorId, correlationId } = scope;
  return db.$transaction(async (tx) => {
    const { session, assignment } = await change(tx, eventId, cmd);
    const { id: sessionId, version, status } = session;
    const history = await tx.sessionChange.create({
      data: {
        eventId,
        sessionId,
        version,
        actorId,
        action: cmd.action,
        collectorId: assignment?.userId,
        reason: cmd.action === "REOPEN" ? cmd.reason : null,
      },
    });
    await tx.outboxEvent.create({
      data: {
        eventId: randomUUID(),
        eventIdScope: eventId,
        aggregateId: sessionId,
        aggregateVersion: version,
        eventType: DOMAIN_EVENT_TYPES.COLLECTION_SESSION_CHANGED,
        schemaVersion: EVENT_SCHEMA_VERSION,
        correlationId,
        occurredAt: history.createdAt,
        payloadJson: {
          actorId,
          resourceType: "CollectionSession",
          safeChangeJson: {
            operation: cmd.action,
            status,
            version,
            historyId: history.id,
            assignmentId: assignment?.id ?? null,
          },
        },
      },
    });
    return { session, assignment };
  });
}
