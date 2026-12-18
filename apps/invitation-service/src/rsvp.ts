import { randomUUID } from "node:crypto";
import { z } from "zod";
import { Prisma, ResponseIntent, type PrismaClient } from "../generated/prisma/index.js";
import { Failure, type Context } from "./invitations.js";

export const responseSchema = z
  .strictObject({
    expectedVersion: z.int().min(0).max(2147483646),
    response: z.enum(ResponseIntent),
    companionCount: z.int().min(0).max(50),
    notes: z
      .string()
      .trim()
      .max(1000)
      .refine((s) => !s.includes("\0"))
      .nullish()
      .transform((s) => s || null),
  })
  .refine((r) => r.response !== "NOT_ATTENDING" || r.companionCount === 0);

const labels = {
  ATTENDING: "Accepted",
  NOT_ATTENDING: "Declined",
  MAYBE: "Maybe",
  PENDING: "Pending",
};
export function attendance(
  row: { response: ResponseIntent; companionCount: number; version: number } | null,
) {
  const response = row?.response ?? "PENDING";
  const companionCount = row?.companionCount ?? 0;
  return {
    response,
    label: labels[response],
    companionCount,
    attendeeCount: response === "ATTENDING" ? 1 + companionCount : 0,
    version: row?.version ?? 0,
  };
}

export async function currentResponse(db: PrismaClient, eventId: string, invitationId: string) {
  const row = await db.invitation.findFirst({
    where: { id: invitationId, eventId },
    select: { rsvp: true },
  });
  if (!row) throw new Failure(404);
  return {
    eventId,
    invitationId,
    ...attendance(row.rsvp),
    notes: row.rsvp?.notes ?? null,
    updatedAt: row.rsvp?.updatedAt ?? null,
  };
}

export async function responseHistory(
  db: PrismaClient,
  eventId: string,
  invitationId: string,
  after?: string,
) {
  const scope = { eventId, invitationId };
  const exists = await db.invitation.findFirst({
    where: { eventId, id: invitationId },
    select: { id: true },
  });
  if (!exists) throw new Failure(404);
  const cursor = after
    ? await db.rsvpHistory.findFirst({ where: { ...scope, id: after }, select: { version: true } })
    : null;
  if (after && !cursor) throw new Failure(400);
  // Versions increase under the invitation row lock, even for simultaneous timestamps.
  const rows = await db.rsvpHistory.findMany({
    where: { ...scope, ...(cursor ? { version: { lt: cursor.version } } : {}) },
    orderBy: { version: "desc" },
    take: 26,
    select: {
      id: true,
      invitationId: true,
      eventId: true,
      response: true,
      companionCount: true,
      notes: true,
      actorType: true,
      actorId: true,
      createdAt: true,
      version: true,
    },
  });
  return {
    data: rows.slice(0, 25).map((r) => ({ ...r, ...attendance(r) })),
    meta: { nextCursor: rows.length > 25 ? rows[24]?.id : null },
  };
}

export async function submitResponse(
  db: PrismaClient,
  ctx: Context,
  invitationId: string,
  key: string,
  body: unknown,
  validateGuest: (guestId: string) => Promise<void>,
) {
  const input = responseSchema.safeParse(body).data;
  if (!input) throw new Failure(422);
  const { expectedVersion, ...values } = input;
  const { eventId, actorId, correlationId } = ctx;
  const scope = { eventId, invitationId };
  const invitation = await db.invitation.findFirst({
    where: { eventId, id: invitationId },
    select: { guestId: true },
  });
  if (!invitation) throw new Failure(404);
  await validateGuest(invitation.guestId);
  try {
    return await db.$transaction(async (tx) => {
      // Serialize first writes, retries, cancellation and reference rotation.
      const [locked] = await tx.$queryRaw<{ valid: boolean }[]>`
     SELECT ("revokedAt" IS NULL AND ("expiresAt" IS NULL OR "expiresAt">clock_timestamp())) AS valid
     FROM "Invitation" WHERE "eventId"=${eventId}::uuid AND id=${invitationId}::uuid FOR UPDATE`;
      if (!locked) throw new Failure(404);
      if (!locked.valid) throw new Failure(409);
      const previous = await tx.rsvpHistory.findUnique({
        where: { eventId_actorId_key: { eventId, actorId, key } },
      });
      const version = expectedVersion + 1;
      if (previous) {
        if (
          previous.invitationId !== invitationId ||
          previous.version !== version ||
          previous.response !== values.response ||
          previous.companionCount !== values.companionCount ||
          previous.notes !== values.notes
        )
          throw new Failure(409);
        return { ...scope, version };
      }
      const current = await tx.rsvp.findUnique({
        where: { eventId_invitationId: scope },
        select: { id: true, version: true },
      });
      if ((current?.version ?? 0) !== expectedVersion) throw new Failure(409);
      const row = current
        ? await tx.rsvp.update({
            where: { id: current.id, version: expectedVersion },
            data: { ...values, version },
          })
        : await tx.rsvp.create({ data: { ...scope, ...values, version } });
      await tx.rsvpHistory.create({
        data: { ...scope, ...values, version, key, actorId, correlationId },
      });
      await tx.outboxEvent.create({
        data: {
          eventId: randomUUID(),
          eventIdScope: eventId,
          aggregateId: row.id,
          aggregateVersion: version,
          eventType: "rsvp.submitted",
          schemaVersion: 1,
          correlationId,
          occurredAt: row.updatedAt,
          payloadJson: {
            invitationId,
            actorId,
            resourceType: "RSVP",
            safeChangeJson: {
              invitationId,
              version,
              response: values.response,
              companionCount: values.companionCount,
            },
            actorType: "STAFF",
            response: values.response,
            companionCount: values.companionCount,
          },
        },
      });
      return { ...scope, version };
    });
  } catch (error) {
    if (
      error instanceof Prisma.PrismaClientKnownRequestError &&
      ["P2002", "P2025"].includes(error.code)
    )
      throw new Failure(409);
    throw error;
  }
}
