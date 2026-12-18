import {
  UnprocessableEntityException,
  ConflictException,
  ForbiddenException,
  NotFoundException,
  ServiceUnavailableException,
} from "@nestjs/common";
import { randomUUID } from "node:crypto";
import {
  DOMAIN_EVENT_TYPES,
  EVENT_SCHEMA_VERSION,
  GIFT_DECISION_STATUS,
  type GiftDecisionReceipt,
  type GiftDecisionRequest,
} from "@wgms/contracts";
import { z } from "zod";
import type { PrismaClient, ReviewRequest } from "../generated/prisma/index.js";
import type { ServiceEnv } from "./config/env.js";
import { authorize, type Scope } from "./session-access.js";

type Target = Scope & { giftId: string; idempotencyKey: string };
async function checkTarget(env: ServiceEnv, target: Target, version: number) {
  const { actorId, eventId, correlationId, giftId } = target;
  if (!env.GIFT_SERVICE_ORIGIN || !env.INTERNAL_SERVICE_TOKEN)
    throw new ServiceUnavailableException();
  const response = await fetch(
    new URL("/events/" + eventId + "/review-queue/" + giftId, env.GIFT_SERVICE_ORIGIN),
    {
      headers: {
        authorization: "Bearer " + env.INTERNAL_SERVICE_TOKEN,
        "x-actor-id": actorId,
        "x-correlation-id": correlationId,
      },
      cache: "no-store",
      redirect: "error",
      signal: AbortSignal.timeout(2000),
    },
  );
  if (response.status === 403) throw new ForbiddenException();
  if (response.status === 404) throw new NotFoundException();
  if (response.status === 409) throw new ConflictException("Gift no longer pending");
  if (response.status !== 200) throw new ServiceUnavailableException();
  const result = z
    .object({
      data: z.object({
        id: z.literal(giftId),
        eventId: z.literal(eventId),
        status: z.literal("PENDING"),
        version: z.int().positive(),
      }),
    })
    .safeParse(await response.json());
  if (!result.success) throw new ServiceUnavailableException();
  if (result.data.data.version !== version) throw new ConflictException("Gift version changed");
}

function receipt(row: ReviewRequest, target: Target, request: GiftDecisionRequest) {
  if (
    row.requestedBy !== target.actorId ||
    row.eventId !== target.eventId ||
    row.giftId !== target.giftId ||
    row.targetVersion !== request.expectedVersion ||
    row.decision !== request.decision ||
    row.reason !== request.reason
  )
    throw new ConflictException("Review key already used");
  return {
    commandId: row.commandId,
    giftId: row.giftId,
    eventId: row.eventId,
    targetVersion: row.targetVersion,
    status: row.status,
    requestedAt: row.createdAt.toISOString(),
  };
}

async function queueReview(
  db: PrismaClient,
  env: ServiceEnv,
  target: Target,
  request: GiftDecisionRequest,
) {
  const { actorId, eventId, correlationId, idempotencyKey, giftId } = target;
  const { expectedVersion: targetVersion, decision, reason } = request;
  await authorize(env, target, "gifts.verify", "REVIEW");
  const where = { eventId_idempotencyKey: { eventId, idempotencyKey } };
  const prior = await db.reviewRequest.findUnique({ where });
  if (prior) return receipt(prior, target, request);
  try {
    await checkTarget(env, target, targetVersion);
  } catch (error) {
    // Another retry may already have committed while this eligibility read was in flight.
    if (error instanceof ConflictException) {
      const concurrent = await db.reviewRequest.findUnique({ where });
      if (concurrent) return receipt(concurrent, target, request);
    }
    throw error;
  }
  // A queued request records intent only. Gift must recheck state and reviewer at commit.
  return db.$transaction(async (tx) => {
    const inserted = await tx.reviewRequest.createMany({
      data: [
        {
          commandId: randomUUID(),
          idempotencyKey,
          eventId,
          giftId,
          requestedBy: actorId,
          targetVersion,
          decision,
          reason,
        },
      ],
      skipDuplicates: true,
    });
    const row = await tx.reviewRequest.findUniqueOrThrow({ where });
    const result = receipt(row, target, request);
    if (inserted.count)
      await tx.outboxEvent.create({
        data: {
          eventId: randomUUID(),
          eventIdScope: eventId,
          aggregateId: row.commandId,
          aggregateVersion: 1,
          eventType: DOMAIN_EVENT_TYPES.COLLECTION_REVIEW_REQUESTED,
          schemaVersion: EVENT_SCHEMA_VERSION,
          correlationId,
          occurredAt: row.createdAt,
          payloadJson: {
            actorId,
            resourceType: "ReviewRequest",
            safeChangeJson: { giftId, targetVersion, decision, status: row.status },
          },
        },
      });
    return result;
  });
}

export async function requestReview(
  db: PrismaClient,
  env: ServiceEnv,
  target: Target,
  request: GiftDecisionRequest,
): Promise<GiftDecisionReceipt> {
  const { eventId, giftId, actorId, correlationId } = target;
  const { commandId } = await queueReview(db, env, target, request);
  if (!env.GIFT_SERVICE_ORIGIN || !env.INTERNAL_SERVICE_TOKEN)
    throw new ServiceUnavailableException();
  // Never infer a financial decision from the Collection request or its audit event.
  const response = await fetch(
    new URL(
      "/internal/events/" + eventId + "/gifts/" + giftId + "/decisions",
      env.GIFT_SERVICE_ORIGIN,
    ),
    {
      method: "POST",
      headers: {
        authorization: "Bearer " + env.INTERNAL_SERVICE_TOKEN,
        "x-actor-id": actorId,
        "x-correlation-id": correlationId,
        "idempotency-key": commandId,
        "content-type": "application/json",
      },
      body: JSON.stringify(request),
      cache: "no-store",
      redirect: "error",
      signal: AbortSignal.timeout(2500),
    },
  );
  if (response.status === 403) throw new ForbiddenException();
  if (response.status === 404) throw new NotFoundException();
  if (response.status === 409) throw new ConflictException("Gift changed");
  if (response.status === 422) throw new UnprocessableEntityException("Invalid review request");
  if (response.status !== 200) throw new ServiceUnavailableException();
  const result = z
    .object({
      correlationId: z.literal(correlationId),
      data: z.strictObject({
        eventId: z.literal(eventId),
        giftId: z.literal(giftId),
        commandId: z.literal(commandId),
        version: z.literal(request.expectedVersion + 1),
        status: z.literal(GIFT_DECISION_STATUS[request.decision]),
        decidedAt: z.iso.datetime(),
      }),
    })
    .safeParse(await response.json());
  if (!result.success) throw new ServiceUnavailableException();
  return result.data.data;
}
