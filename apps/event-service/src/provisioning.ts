import { text, timezone } from "./event-fields.js";
import { createHash, randomUUID } from "node:crypto";
import { BadRequestException, ConflictException } from "@nestjs/common";
import { z } from "zod";
import { Prisma, type OwnerProvisioning, type PrismaClient } from "../generated/prisma/index.js";
import type { OwnerAuthority } from "./owner-client.js";

const draftSchema = z.strictObject({
  title: text,
  timezone: timezone.optional(),
  venue: text.optional(),
  location: text.optional(),
  contact: text.optional(),
  description: text.optional(),
  coupleNames: z.array(text).min(1),
  startsAt: z.iso.datetime({ offset: true }),
});
const creationContext = z.strictObject({
  actorId: z.uuid(),
  correlationId: z.uuid(),
  idempotencyKey: z.string().trim().min(1).max(255),
});

export class OwnerProvisioner {
  constructor(
    private readonly db: PrismaClient,
    private readonly authority: OwnerAuthority,
  ) {}

  // The actor is supplied by the authenticated service boundary, never the draft.
  async create(context: z.input<typeof creationContext>, input: unknown) {
    const request = creationContext.safeParse(context);
    const parsed = draftSchema.safeParse(input);
    if (!request.success || !parsed.success)
      throw new BadRequestException("Invalid event creation request");
    const { actorId: ownerId, correlationId, idempotencyKey } = request.data;
    await this.authority.authorize(ownerId, correlationId);
    const draft = { ...parsed.data, startsAt: new Date(parsed.data.startsAt).toISOString() };
    const digest = (value: string) => createHash("sha256").update(value).digest("hex");
    const requestKey = digest(idempotencyKey);
    const requestHash = digest(JSON.stringify(draft));
    await this.db.ownerProvisioning.createMany({
      data: [{ ownerId, correlationId, draft, requestKey, requestHash }],
      skipDuplicates: true,
    });
    const row = await this.db.ownerProvisioning.findUniqueOrThrow({
      where: { ownerId_requestKey: { ownerId, requestKey } },
    });
    if (row.requestHash !== requestHash)
      throw new ConflictException("Idempotency key reused for a different event");
    if (!row.assignmentId) await this.complete(row);
    // A receipt is not an access grant. Reads still require current event access.
    return { eventId: row.eventId };
  }

  private async complete(row: OwnerProvisioning) {
    const { eventId, ownerId, correlationId } = row;
    const draft = draftSchema.parse(row.draft);
    // Keep network I/O outside the transaction. Concurrent calls may receive the same grant.
    const assignmentId = await this.authority.assign(eventId, ownerId, correlationId);
    await this.db.$transaction(async (tx) => {
      const claimed = await tx.ownerProvisioning.updateMany({
        where: { eventId, ownerId, assignmentId: null },
        data: { assignmentId, draft: Prisma.DbNull },
      });
      if (!claimed.count) return;
      const event = await tx.weddingEvent.create({ data: { ...draft, id: eventId, ownerId } });
      await tx.outboxEvent.create({
        data: {
          eventId: randomUUID(),
          aggregateId: eventId,
          eventIdScope: eventId,
          aggregateVersion: event.version,
          eventType: "event.created",
          schemaVersion: 1,
          occurredAt: event.createdAt,
          correlationId,
          payloadJson: { actorId: ownerId, ownerId, assignmentId, status: event.status },
        },
      });
    });
  }

  // One bounded pass per invocation. Rotate failures to avoid starving newer work.
  async reconcile(limit = 25) {
    if (!Number.isInteger(limit) || limit < 1 || limit > 100)
      throw new BadRequestException("Invalid batch size");
    const pending = await this.db.ownerProvisioning.findMany({
      where: { assignmentId: null },
      orderBy: [{ lastAttemptAt: "asc" }, { eventId: "asc" }],
      take: limit,
    });
    let failed = 0;
    for (const row of pending) {
      const claim = await this.db.ownerProvisioning.updateMany({
        where: { eventId: row.eventId, assignmentId: null, lastAttemptAt: row.lastAttemptAt },
        data: { lastAttemptAt: new Date() },
      });
      if (!claim.count) continue;
      try {
        await this.authority.authorize(row.ownerId, row.correlationId);
        await this.complete(row);
      } catch {
        failed++;
      }
    }
    return { scanned: pending.length, failed };
  }
}
