import { createHash, randomUUID } from "node:crypto";
import { setTimeout as delay } from "node:timers/promises";
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  ServiceUnavailableException,
  UnprocessableEntityException,
} from "@nestjs/common";
import {
  DOMAIN_EVENT_TYPES,
  EVENT_SCHEMA_VERSION,
  type CurrencyCode,
  type GiftProjectionEventPayload,
  type GiftSummaryDto,
} from "@wgms/contracts";
import { giftRequestForCurrencies } from "@wgms/validation";
import { z } from "zod";
import { Prisma, type PrismaClient } from "../generated/prisma/index.js";
import type { FileReferences } from "./file-references.js";

const uuid = z.uuid().toLowerCase();
const contextSchema = z.strictObject({
  actorId: uuid,
  eventId: uuid,
  idempotencyKey: uuid,
  correlationId: uuid,
});
const scopeSchema = z.object({ sessionId: uuid, guestId: uuid });
type Context = z.input<typeof contextSchema>;
type Scope = Pick<Context, "actorId" | "eventId"> & z.output<typeof scopeSchema>;

// The adapter must verify current event, guest, collector grant and active session.
export type CheckSubmissionAccess = (
  scope: Readonly<Scope>,
  correlationId: string,
) => Promise<(Scope & { allowedCurrencies: readonly CurrencyCode[]; canAttach?: boolean }) | null>;

export class GiftSubmission {
  constructor(
    private readonly db: PrismaClient,
    private readonly checkAccess: CheckSubmissionAccess,
    private readonly checkFiles?: FileReferences,
  ) {}

  async submit(context: Context, input: unknown): Promise<GiftSummaryDto> {
    const parsed = contextSchema.safeParse(context);
    if (!parsed.success) throw new BadRequestException("Invalid submission context");
    for (let attempt = 0; ; attempt++) {
      try {
        return await this.attempt(parsed.data, input);
      } catch (error) {
        if (!(error instanceof Prisma.PrismaClientKnownRequestError) || error.code !== "P2034")
          throw error;
        if (attempt >= 2)
          throw new ServiceUnavailableException("Retry with the same submission key");
        await delay(20 * 2 ** attempt);
      }
    }
  }

  private async attempt(context: Context, input: unknown): Promise<GiftSummaryDto> {
    const { actorId, eventId, idempotencyKey: key, correlationId } = context;
    const scope = scopeSchema.safeParse(input);
    if (!scope.success) throw new UnprocessableEntityException("Invalid gift scope");
    const { guestId, sessionId } = scope.data;
    const access = await this.checkAccess({ actorId, eventId, guestId, sessionId }, correlationId);
    if (
      !access ||
      access.eventId !== eventId ||
      access.actorId !== actorId ||
      access.guestId !== guestId ||
      access.sessionId !== sessionId ||
      !access.allowedCurrencies?.length
    ) {
      throw new ForbiddenException("Gift submission denied");
    }
    const parsed = giftRequestForCurrencies(access.allowedCurrencies).safeParse(input);
    if (!parsed.success) throw new UnprocessableEntityException("Invalid gift");
    const gift = parsed.data;
    const fileIds =
      gift.type === "PHYSICAL" ? (gift.fileIds ?? []).map((id) => id.toLowerCase()).sort() : [];
    if (new Set(fileIds).size !== fileIds.length)
      throw new UnprocessableEntityException("Duplicate gift attachment");
    const collectedAt = new Date(gift.collectedAt).toISOString();
    const categoryId = gift.categoryId?.toLowerCase() ?? null;
    // Fixed field order and canonical decimal strings make hashing independent of JSON order.
    const values = {
      type: gift.type,
      categoryId,
      amount: gift.type === "CASH" ? gift.amount : null,
      currency: gift.type === "CASH" ? gift.currency : null,
      description: gift.type === "CASH" ? null : gift.description,
      estimateAmount: gift.type === "CASH" ? null : (gift.estimateAmount ?? null),
      estimateCurrency: gift.type === "CASH" ? null : (gift.estimateCurrency ?? null),
    };
    const notes = gift.notes ?? null;
    const payloadHash = createHash("sha256")
      .update(
        JSON.stringify({
          guestId,
          sessionId,
          collectedAt,
          ...values,
          notes,
          ...(fileIds.length ? { fileIds } : {}),
        }),
      )
      .digest("hex");
    const identity = { eventId, operation: "gift.submit", key };
    if (fileIds.length) {
      if (!this.checkFiles) throw new UnprocessableEntityException("Unsupported gift attachments");
      if (!access.canAttach) throw new ForbiddenException("Gift attachment denied");
      // Replaying a committed result does not consume the upload intent again.
      const prior = await this.db.idempotencyRecord.findUnique({
        where: { eventId_operation_key: identity },
        select: { actorId: true, payloadHash: true },
      });
      if (prior) {
        if (prior.actorId !== actorId || prior.payloadHash !== payloadHash)
          throw new ConflictException("Submission key already used");
      } else {
        await this.checkFiles(context, fileIds);
      }
    }
    return this.db.$transaction(
      async (tx) => {
        const id = randomUUID();
        // PostgreSQL waits for a competing insert. A new READ COMMITTED statement
        // then sees the winner, or we own the key if the competitor rolled back.
        const reservation = await tx.idempotencyRecord.createMany({
          data: [{ ...identity, actorId, payloadHash, resultRef: id }],
          skipDuplicates: true,
        });
        let receipt;
        if (!reservation.count) {
          const prior = await tx.idempotencyRecord.findUniqueOrThrow({
            where: { eventId_operation_key: identity },
            select: {
              actorId: true,
              payloadHash: true,
              gift: { select: { id: true, reference: true, createdAt: true } },
            },
          });
          if (prior.actorId !== actorId || prior.payloadHash !== payloadHash) {
            throw new ConflictException("Submission key already used");
          }
          receipt = prior.gift;
        } else {
          const category = categoryId
            ? await tx.giftCategory.findFirst({
                where: { id: categoryId, eventId, type: gift.type },
                select: { name: true },
              })
            : null;
          if (categoryId && !category)
            throw new UnprocessableEntityException("Invalid gift category");
          receipt = await tx.gift.create({
            data: {
              id,
              eventId,
              reference: "G-" + id,
              guestId,
              sessionId,
              collectorId: actorId,
              collectedAt,
              type: gift.type,
              categoryId,
            },
            select: { id: true, reference: true, createdAt: true },
          });
          await tx.giftRevision.create({
            data: { eventId, giftId: id, revisionNo: 1, authorId: actorId, ...values, notes },
          });
          if (fileIds.length)
            await tx.giftAttachment.createMany({
              data: fileIds.map((fileId) => ({ eventId, giftId: id, fileId })),
            });
          const payload = {
            giftId: id,
            eventIdScope: eventId,
            version: 1,
            status: "PENDING",
            type: gift.type,
            categoryId,
            categoryNameSnapshot: category?.name ?? null,
            effectiveAmount: null,
            currency: values.currency,
            estimateAmount: values.estimateAmount,
            estimateCurrency: values.estimateCurrency,
            guestId,
            collectorId: actorId,
            collectedAt,
            attachmentCount: fileIds.length,
          } satisfies GiftProjectionEventPayload;
          await tx.outboxEvent.create({
            data: {
              eventId: randomUUID(),
              eventIdScope: eventId,
              aggregateId: id,
              aggregateVersion: 1,
              eventType: DOMAIN_EVENT_TYPES.GIFT_SUBMITTED,
              schemaVersion: EVENT_SCHEMA_VERSION,
              correlationId,
              occurredAt: receipt.createdAt,
              payloadJson: payload,
            },
          });
        }
        // A retry returns the original acknowledgement even after a later decision.
        return {
          ...receipt,
          createdAt: receipt.createdAt.toISOString(),
          eventId,
          guestId,
          sessionId,
          collectedAt,
          ...values,
          status: "PENDING" as const,
          version: 1,
        };
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted },
    );
  }
}
