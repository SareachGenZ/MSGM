import { createHash, randomUUID } from "node:crypto";
import {
  BadRequestException,
  ConflictException,
  NotFoundException,
  UnprocessableEntityException,
} from "@nestjs/common";
import {
  DOMAIN_EVENT_TYPES,
  EVENT_SCHEMA_VERSION,
  type GiftProjectionEventPayload,
  type GiftResubmissionReceipt,
} from "@wgms/contracts";
import { z } from "zod";
import { Prisma, type PrismaClient } from "../generated/prisma/index.js";
import {
  submissionContext,
  validateSubmission,
  revisionValues,
  type CheckSubmissionAccess,
} from "./submission-input.js";

const contextSchema = submissionContext.extend({ giftId: z.uuid().toLowerCase() });
const replacement = z.looseObject({ expectedVersion: z.int().min(1).max(2147483646) });
export async function resubmitGift(
  db: PrismaClient,
  checkAccess: CheckSubmissionAccess,
  context: unknown,
  input: unknown,
): Promise<GiftResubmissionReceipt> {
  const ids = contextSchema.safeParse(context);
  if (!ids.success) throw new BadRequestException("Invalid resubmission context");
  const { actorId, eventId, giftId, correlationId, idempotencyKey } = ids.data;
  const parsed = replacement.safeParse(input);
  if (!parsed.success) throw new UnprocessableEntityException("Expected version required");
  const { expectedVersion, ...fields } = parsed.data;
  if (
    ["fileIds", "sessionId", "guestId", "collectedAt"].some((field) => Object.hasOwn(fields, field))
  )
    throw new UnprocessableEntityException("Original gift scope and attachments are fixed");
  const where = { id: giftId, eventId, collectorId: actorId };
  const original = await db.gift.findFirst({
    where,
    select: { guestId: true, sessionId: true, collectedAt: true, type: true, reference: true },
  });
  if (!original) throw new NotFoundException();
  const { guestId, sessionId, collectedAt, type, reference } = original;
  const { gift } = await validateSubmission(checkAccess, ids.data, {
    ...fields,
    guestId,
    sessionId,
    collectedAt: collectedAt.toISOString(),
  });
  if (gift.type !== type) throw new UnprocessableEntityException("Gift type is fixed");
  const values = revisionValues(gift);
  const version = expectedVersion + 1;
  const receipt = { id: giftId, eventId, reference, version, status: "PENDING" as const };
  const identity = { eventId, operation: "gift.resubmit", key: idempotencyKey };
  // Omitted category and notes retain their previous values. Hash the requested
  // changes so later revisions cannot change the meaning of an earlier retry.
  const payloadHash = createHash("sha256")
    .update(
      JSON.stringify({
        giftId,
        expectedVersion,
        ...values,
        categoryId: gift.categoryId === undefined ? undefined : values.categoryId,
        notes: gift.notes,
      }),
    )
    .digest("hex");

  return db.$transaction(
    async (tx) => {
      const reserved = await tx.idempotencyRecord.createMany({
        data: [{ ...identity, actorId, payloadHash, resultRef: giftId }],
        skipDuplicates: true,
      });
      if (!reserved.count) {
        const prior = await tx.idempotencyRecord.findUniqueOrThrow({
          where: { eventId_operation_key: identity },
        });
        if (
          prior.actorId !== actorId ||
          prior.resultRef !== giftId ||
          prior.payloadHash !== payloadHash
        )
          throw new ConflictException("Resubmission key already used");
        return receipt;
      }
      const changed = await tx.gift.updateMany({
        where: {
          ...where,
          version: expectedVersion,
          status: "REQUIRES_CORRECTION",
          effectiveRevisionId: null,
        },
        data: { status: "PENDING", version },
      });
      if (!changed.count) throw new ConflictException("Gift is no longer awaiting this correction");
      const prior = await tx.giftRevision.findFirstOrThrow({
        where: { eventId, giftId },
        orderBy: { revisionNo: "desc" },
        include: {
          decisions: { where: { decision: "REQUEST_CORRECTION" }, select: { id: true }, take: 1 },
        },
      });
      const request = prior.decisions[0];
      if (!request) throw new ConflictException("Missing correction request");
      const categoryId = gift.categoryId === undefined ? prior.categoryId : values.categoryId;
      const category = categoryId
        ? await tx.giftCategory.findFirst({
            where: { eventId, id: categoryId, type },
            select: { name: true },
          })
        : null;
      if (categoryId && !category) throw new UnprocessableEntityException("Invalid gift category");
      if (categoryId !== prior.categoryId)
        await tx.gift.update({
          where: { eventId_id: { eventId, id: giftId } },
          data: { categoryId },
        });
      const revision = await tx.giftRevision.create({
        data: {
          eventId,
          giftId,
          revisionNo: prior.revisionNo + 1,
          authorId: actorId,
          ...values,
          categoryId,
          notes: gift.notes ?? prior.notes,
        },
      });
      const payload = {
        giftId,
        eventIdScope: eventId,
        version,
        status: "PENDING",
        type,
        categoryId,
        categoryNameSnapshot: category?.name ?? null,
        effectiveAmount: null,
        currency: values.currency,
        estimateAmount: values.estimateAmount,
        estimateCurrency: values.estimateCurrency,
        guestId,
        collectorId: actorId,
        collectedAt: collectedAt.toISOString(),
        attachmentCount: await tx.giftAttachment.count({ where: { eventId, giftId } }),
        actorId,
        safeChangeJson: {
          fromStatus: "REQUIRES_CORRECTION",
          status: "PENDING",
          version,
          revisionId: revision.id,
          decisionId: request.id,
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
          eventType: DOMAIN_EVENT_TYPES.GIFT_RESUBMITTED,
          schemaVersion: EVENT_SCHEMA_VERSION,
          correlationId,
          occurredAt: revision.createdAt,
          payloadJson: payload,
        },
      });
      return receipt;
    },
    { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted },
  );
}
