import { createHash, randomUUID } from "node:crypto";
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  NotFoundException,
  ServiceUnavailableException,
  UnprocessableEntityException,
} from "@nestjs/common";
import {
  DOMAIN_EVENT_TYPES,
  EVENT_SCHEMA_VERSION,
  GIFT_DECISION_STATUS,
  type GiftDecisionReceipt,
  type GiftProjectionEventPayload,
} from "@wgms/contracts";
import { giftDecisionRequestSchema } from "@wgms/validation";
import { z } from "zod";
import { Prisma, type PrismaClient } from "../generated/prisma/index.js";
import type { ServiceEnv } from "./config/env.js";
import { giftAccess } from "./submission-access.js";
import { decisionProjection } from "./decision-projection.js";

const uuid = z.uuid().toLowerCase();
const scope = z.strictObject({
  eventId: uuid,
  giftId: uuid,
  actorId: uuid,
  commandId: uuid,
  correlationId: uuid,
});
const eventTypes = {
  VERIFY: DOMAIN_EVENT_TYPES.GIFT_VERIFIED,
  REJECT: DOMAIN_EVENT_TYPES.GIFT_REJECTED,
  REQUEST_CORRECTION: DOMAIN_EVENT_TYPES.GIFT_CORRECTION_REQUESTED,
};

export class GiftDecisions {
  constructor(
    private readonly db: PrismaClient,
    private readonly env: ServiceEnv,
  ) {}

  async decide(context: unknown, input: unknown): Promise<GiftDecisionReceipt> {
    const identity = scope.safeParse(context);
    if (!identity.success) throw new BadRequestException();
    const { eventId, giftId, actorId, commandId, correlationId } = identity.data;
    const parsed = giftDecisionRequestSchema.safeParse(input);
    if (!parsed.success) throw new UnprocessableEntityException("Invalid decision");
    const { expectedVersion, decision, reason } = parsed.data;
    const access = await giftAccess(this.env, actorId, eventId, correlationId, "gifts.verify");
    if (!access) throw new ForbiddenException();
    const event = await access.readEvent();
    if (event?.eventId !== eventId) throw new NotFoundException();
    if (event.status === "ARCHIVED" || event.status === "CANCELLED")
      throw new ConflictException("Read-only event");

    const key = { eventId, operation: "gift.decision", key: commandId };
    const payloadHash = createHash("sha256")
      .update(JSON.stringify([giftId, expectedVersion, decision, reason]))
      .digest("hex");
    const status = GIFT_DECISION_STATUS[decision];
    const version = expectedVersion + 1;
    const receipt = (decidedAt: Date) => ({
      commandId,
      eventId,
      giftId,
      status,
      version,
      decidedAt: decidedAt.toISOString(),
    });
    return this.db.$transaction(
      async (tx) => {
        // A concurrent retry waits for the same command to commit or roll back.
        const claim = await tx.idempotencyRecord.createMany({
          data: [{ ...key, actorId, resultRef: giftId, payloadHash }],
          skipDuplicates: true,
        });
        if (!claim.count) {
          const saved = await tx.idempotencyRecord.findUniqueOrThrow({
            where: { eventId_operation_key: key },
          });
          if (
            saved.actorId !== actorId ||
            saved.payloadHash !== payloadHash ||
            saved.resultRef !== giftId
          )
            throw new ConflictException("Command already used");
          const prior = await tx.giftDecision.findFirstOrThrow({
            where: { id: commandId, eventId, giftId, reviewerId: actorId, decision },
            select: { decidedAt: true },
          });
          return receipt(prior.decidedAt);
        }
        const gift = await tx.gift.findFirst({
          where: { id: giftId, eventId },
          include: {
            revisions: {
              orderBy: { revisionNo: "desc" },
              take: 1,
              include: { category: { select: { name: true } } },
            },
            _count: { select: { attachments: true } },
          },
        });
        if (!gift) throw new NotFoundException();
        const revision = gift.revisions[0];
        if (!revision) throw new ServiceUnavailableException();
        if (gift.collectorId === actorId || revision.authorId === actorId)
          throw new ForbiddenException();
        if (gift.status !== "PENDING" || gift.version !== expectedVersion)
          throw new ConflictException("Gift changed");
        // The version guard selects one winner. The deferred database trigger checks
        // the matching independent decision at commit.
        const updated = await tx.gift.updateMany({
          where: { eventId, id: giftId, status: "PENDING", version: expectedVersion },
          data: {
            version,
            status,
            effectiveRevisionId: decision === "VERIFY" ? revision.id : null,
          },
        });
        if (!updated.count) throw new ConflictException("Gift changed");
        const history = await tx.giftDecision.create({
          data: {
            id: commandId,
            eventId,
            giftId,
            revisionId: revision.id,
            reviewerId: actorId,
            decision,
            reason,
          },
        });
        const payload = {
          ...decisionProjection(gift, revision, status, version),
          actorId,
          safeChangeJson: {
            fromStatus: "PENDING",
            status,
            version,
            decisionId: history.id,
            revisionId: revision.id,
          },
        } satisfies GiftProjectionEventPayload & {
          actorId: string;
          safeChangeJson: Record<string, string | number>;
        };
        await tx.outboxEvent.create({
          data: {
            eventId: randomUUID(),
            eventIdScope: eventId,
            aggregateId: giftId,
            aggregateVersion: version,
            eventType: eventTypes[decision],
            schemaVersion: EVENT_SCHEMA_VERSION,
            correlationId,
            occurredAt: history.decidedAt,
            payloadJson: payload,
          },
        });
        return receipt(history.decidedAt);
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted },
    );
  }
}
