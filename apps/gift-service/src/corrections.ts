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
  type GiftCorrectionReceipt,
} from "@wgms/contracts";
import { correctionProposalSchema as proposal, giftRequestForCurrencies } from "@wgms/validation";
import { z } from "zod";
import { Prisma, type PrismaClient } from "../generated/prisma/index.js";
import type { ServiceEnv } from "./config/env.js";
import { giftAccess } from "./submission-access.js";
import { decideCorrection } from "./correction-decision.js";
import { revisionValues, submissionContext } from "./submission-input.js";

const scope = submissionContext.extend({ giftId: z.uuid().toLowerCase() });

export class GiftCorrections {
  constructor(
    private readonly db: PrismaClient,
    private readonly env: ServiceEnv,
  ) {}

  decide(context: unknown, input: unknown) {
    return decideCorrection(this.db, this.env, context, input);
  }

  async request(context: unknown, input: unknown): Promise<GiftCorrectionReceipt> {
    const ids = scope.safeParse(context);
    if (!ids.success) throw new BadRequestException();
    const { eventId, actorId, giftId, correlationId, idempotencyKey } = ids.data;
    const access = await giftAccess(
      this.env,
      actorId,
      eventId,
      correlationId,
      "gifts.correct.request",
    );
    if (!access) throw new ForbiddenException();
    const event = await access.readEvent();
    if (event?.eventId !== eventId) throw new NotFoundException();
    if (event.status === "ARCHIVED" || event.status === "CANCELLED") throw new ConflictException();
    const body = proposal.safeParse(input);
    if (!body.success) throw new UnprocessableEntityException("Invalid correction request");
    const { expectedVersion, reason, ...fields } = body.data;
    if (!Object.keys(fields).length)
      throw new UnprocessableEntityException("Proposed changes required");
    const where = { eventId, id: giftId };
    const original = await this.db.gift.findFirst({
      where,
      select: {
        guestId: true,
        sessionId: true,
        collectedAt: true,
        type: true,
        version: true,
        effectiveRevision: true,
      },
    });
    if (!original) throw new NotFoundException();
    // Replays must resolve omitted fields against the original approved revision.
    const base =
      original.version === expectedVersion
        ? original.effectiveRevision
        : (
            await this.db.giftCorrection.findFirst({
              where: { eventId, giftId, baseVersion: expectedVersion },
              select: { base: true },
            })
          )?.base;
    if (!base) throw new ConflictException("Verified revision required");
    const defaults =
      original.type === "CASH"
        ? { amount: base.amount?.toFixed(), currency: base.currency }
        : {
            description: base.description,
            estimateAmount: base.estimateAmount?.toFixed() ?? null,
            estimateCurrency: base.estimateCurrency,
          };
    const parsed = giftRequestForCurrencies(event.allowedCurrencies).safeParse({
      ...defaults,
      ...fields,
      type: original.type,
      guestId: original.guestId,
      sessionId: original.sessionId,
      collectedAt: original.collectedAt.toISOString(),
    });
    if (!parsed.success || parsed.data.type !== original.type)
      throw new UnprocessableEntityException("Invalid proposed revision");
    const gift = parsed.data;
    const values = revisionValues(gift);
    const identity = { eventId, operation: "gift.correction.propose", key: idempotencyKey };
    const payloadHash = createHash("sha256")
      .update(
        JSON.stringify({
          giftId,
          expectedVersion,
          reason,
          ...values,
          categoryId: gift.categoryId === undefined ? undefined : values.categoryId,
        }),
      )
      .digest("hex");
    const version = expectedVersion + 1;
    const receipt = (correctionId: string, proposedRevisionId: string): GiftCorrectionReceipt => ({
      eventId,
      giftId,
      correctionId,
      proposedRevisionId,
      version,
      status: "PENDING",
    });

    return this.db.$transaction(
      async (tx) => {
        // The reservation ID also identifies the immutable original acknowledgement.
        const correctionId = randomUUID();
        const reserved = await tx.idempotencyRecord.createMany({
          data: [{ ...identity, id: correctionId, actorId, payloadHash, resultRef: giftId }],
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
            throw new ConflictException("Correction key already used");
          const saved = await tx.giftCorrection.findUniqueOrThrow({ where: { id: prior.id } });
          return receipt(saved.id, saved.proposedRevisionId);
        }
        // Serialize competing writers without moving the effective revision or its category.
        const updated = await tx.gift.updateMany({
          where: {
            ...where,
            status: "VERIFIED",
            version: expectedVersion,
            effectiveRevisionId: base.id,
          },
          data: { version },
        });
        if (
          !updated.count ||
          (await tx.giftCorrection.findFirst({ where: { eventId, giftId, status: "PENDING" } }))
        )
          throw new ConflictException("Gift changed or correction already pending");
        const latest = await tx.giftRevision.findFirstOrThrow({
          where: { eventId, giftId },
          orderBy: { revisionNo: "desc" },
          select: { revisionNo: true },
        });
        const categoryId = gift.categoryId === undefined ? base.categoryId : values.categoryId;
        if (
          categoryId &&
          !(await tx.giftCategory.findFirst({
            where: { id: categoryId, eventId, type: gift.type },
          }))
        )
          throw new UnprocessableEntityException("Invalid gift category");
        const revision = await tx.giftRevision.create({
          data: {
            eventId,
            giftId,
            authorId: actorId,
            revisionNo: latest.revisionNo + 1,
            ...values,
            categoryId,
            notes: base.notes,
          },
        });
        const correction = await tx.giftCorrection.create({
          data: {
            id: correctionId,
            eventId,
            giftId,
            baseVersion: expectedVersion,
            baseRevisionId: base.id,
            proposedRevisionId: revision.id,
            requestedBy: actorId,
            reason,
          },
        });
        await tx.outboxEvent.create({
          data: {
            eventId: randomUUID(),
            eventIdScope: eventId,
            aggregateId: giftId,
            aggregateVersion: version,
            eventType: DOMAIN_EVENT_TYPES.GIFT_CORRECTION_PROPOSED,
            schemaVersion: EVENT_SCHEMA_VERSION,
            correlationId,
            occurredAt: correction.createdAt,
            payloadJson: {
              actorId,
              safeChangeJson: {
                correctionId,
                baseRevisionId: base.id,
                proposedRevisionId: revision.id,
                version,
                status: "PENDING",
              },
            },
          },
        });
        return receipt(correctionId, revision.id);
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted },
    );
  }
}
