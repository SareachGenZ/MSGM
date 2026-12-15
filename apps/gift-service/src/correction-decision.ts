import { createHash, randomUUID } from "node:crypto";
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  NotFoundException,
  UnprocessableEntityException,
} from "@nestjs/common";
import {
  DOMAIN_EVENT_TYPES,
  EVENT_SCHEMA_VERSION,
  type GiftCorrectionDecisionReceipt,
} from "@wgms/contracts";
import { correctionDecisionSchema as command } from "@wgms/validation";
import { z } from "zod";
import { Prisma, type PrismaClient } from "../generated/prisma/index.js";
import type { ServiceEnv } from "./config/env.js";
import { decisionProjection } from "./decision-projection.js";
import { giftAccess } from "./submission-access.js";
import { submissionContext } from "./submission-input.js";

const scope = submissionContext.extend({
  giftId: z.uuid().toLowerCase(),
  correctionId: z.uuid().toLowerCase(),
});

export async function decideCorrection(
  db: PrismaClient,
  env: ServiceEnv,
  context: unknown,
  input: unknown,
): Promise<GiftCorrectionDecisionReceipt> {
  const ids = scope.safeParse(context);
  if (!ids.success) throw new BadRequestException();
  const { eventId, giftId, correctionId, actorId, idempotencyKey, correlationId } = ids.data;
  const access = await giftAccess(env, actorId, eventId, correlationId, "gifts.correct.approve");
  if (!access) throw new ForbiddenException();
  const event = await access.readEvent();
  if (event?.eventId !== eventId) throw new NotFoundException();
  if (event.status === "ARCHIVED" || event.status === "CANCELLED")
    throw new ConflictException("Read-only event");
  const parsed = command.safeParse(input);
  if (!parsed.success || (parsed.data.decision === "REJECT" && !parsed.data.reason))
    throw new UnprocessableEntityException("Invalid correction decision");
  const { decision, expectedVersion, reason = null } = parsed.data;
  const approve = decision === "APPROVE";
  const status = approve ? "APPROVED" : "REJECTED";
  const version = expectedVersion + 1;
  const identity = { eventId, operation: "gift.correction.decide", key: idempotencyKey };
  const payloadHash = createHash("sha256")
    .update(JSON.stringify([giftId, correctionId, expectedVersion, decision, reason]))
    .digest("hex");
  const receipt = (history: { id: string; decidedAt: Date }): GiftCorrectionDecisionReceipt => ({
    eventId,
    giftId,
    correctionId,
    decisionId: history.id,
    version,
    status,
    decidedAt: history.decidedAt.toISOString(),
  });
  return db.$transaction(
    async (tx) => {
      const category = { select: { name: true } };
      const target = { id: correctionId, eventId, giftId };
      const request = await tx.giftCorrection.findFirst({
        where: target,
        include: { base: { include: { category } }, proposed: { include: { category } } },
      });
      if (!request) throw new NotFoundException();
      const gift = await tx.gift.findUniqueOrThrow({
        where: { eventId_id: { eventId, id: giftId } },
        include: { _count: { select: { attachments: true } } },
      });
      if ([gift.collectorId, request.requestedBy, request.proposed.authorId].includes(actorId))
        throw new ForbiddenException();
      const claim = await tx.idempotencyRecord.createMany({
        data: [{ ...identity, actorId, resultRef: giftId, payloadHash }],
        skipDuplicates: true,
      });
      if (!claim.count) {
        const prior = await tx.idempotencyRecord.findUniqueOrThrow({
          where: { eventId_operation_key: identity },
        });
        if (
          prior.actorId !== actorId ||
          prior.payloadHash !== payloadHash ||
          prior.resultRef !== giftId
        )
          throw new ConflictException("Decision key already used");
        // A concurrent original may have committed while this retry waited on the key.
        return receipt(
          await tx.giftDecision.findFirstOrThrow({
            where: { eventId, giftId, reviewerId: actorId, correction: { is: target } },
          }),
        );
      }
      if (request.status !== "PENDING" || request.baseVersion + 1 !== expectedVersion)
        throw new ConflictException("Correction changed");
      const effective = approve ? request.proposed : request.base;
      const updated = await tx.gift.updateMany({
        where: {
          eventId,
          id: giftId,
          version: expectedVersion,
          status: "VERIFIED",
          effectiveRevisionId: request.baseRevisionId,
        },
        data: approve
          ? { version, effectiveRevisionId: effective.id, categoryId: effective.categoryId }
          : { version },
      });
      if (!updated.count) throw new ConflictException("Gift changed");
      const history = await tx.giftDecision.create({
        data: {
          eventId,
          giftId,
          revisionId: request.proposedRevisionId,
          reviewerId: actorId,
          decision: approve ? "VERIFY" : "REJECT",
          reason,
        },
      });
      const closed = await tx.giftCorrection.updateMany({
        where: { ...target, status: "PENDING" },
        data: { status, decisionId: history.id },
      });
      if (!closed.count) throw new ConflictException("Correction changed");
      await tx.outboxEvent.create({
        data: {
          eventId: randomUUID(),
          eventIdScope: eventId,
          aggregateId: giftId,
          aggregateVersion: version,
          eventType: approve
            ? DOMAIN_EVENT_TYPES.GIFT_CORRECTION_APPROVED
            : DOMAIN_EVENT_TYPES.GIFT_CORRECTION_REJECTED,
          schemaVersion: EVENT_SCHEMA_VERSION,
          correlationId,
          occurredAt: history.decidedAt,
          payloadJson: {
            ...decisionProjection(gift, effective, "VERIFIED", version),
            actorId,
            safeChangeJson: {
              correctionId,
              decisionId: history.id,
              baseRevisionId: request.baseRevisionId,
              proposedRevisionId: request.proposedRevisionId,
              effectiveRevisionId: effective.id,
              version,
              status,
            },
          },
        },
      });
      return receipt(history);
    },
    { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted },
  );
}
