import { randomUUID } from "node:crypto";
import { Inject, Injectable, type OnModuleDestroy } from "@nestjs/common";
import {
  PrismaClient,
  Prisma,
  type ResponseIntent,
  type DeliveryStatus,
} from "../generated/prisma/index.js";
import { SERVICE_ENV_TOKEN, type ServiceEnv } from "./config/env.js";
import { digest, newReference, qrRows } from "./reference.js";

export class Failure extends Error {
  constructor(readonly status: number) {
    super("Invitation request failed");
  }
}
export type Action = "create" | "edit" | "cancel" | "rotate-reference" | "send" | "resend";
export type Context = { eventId: string; actorId: string; correlationId: string };
type Command = {
  action: Action;
  key: string;
  id?: string;
  guestId?: string;
  expiresAt?: string | null;
  expectedVersion?: number;
};
const fields = {
  id: true,
  eventId: true,
  guestId: true,
  deliverySummaryStatus: true,
  version: true,
  expiresAt: true,
  revokedAt: true,
  createdAt: true,
} as const;
const latest = {
  orderBy: { attempt: "desc" },
  take: 1,
  select: { id: true, attempt: true, status: true, channel: true, createdAt: true },
} as const;
type Tx = Prisma.TransactionClient;
async function emit(
  tx: Tx,
  ctx: Context,
  id: string,
  version: number,
  verb: string,
  deliveryId?: string,
) {
  await tx.outboxEvent.create({
    data: {
      eventId: randomUUID(),
      aggregateId: id,
      aggregateVersion: version,
      eventType: "invitation." + verb,
      schemaVersion: 1,
      eventIdScope: ctx.eventId,
      correlationId: ctx.correlationId,
      occurredAt: new Date(),
      payloadJson: {
        actorId: ctx.actorId,
        invitationId: id,
        ...(deliveryId ? { deliveryId } : {}),
      },
    },
  });
}

@Injectable()
export class Invitations implements OnModuleDestroy {
  readonly db: PrismaClient;
  constructor(@Inject(SERVICE_ENV_TOKEN) env: ServiceEnv) {
    this.db = new PrismaClient({ datasourceUrl: env.DATABASE_URL });
  }
  async onModuleDestroy() {
    await this.db.$disconnect();
  }
  async list(
    eventId: string,
    guestId?: string,
    after?: string,
    filter?: "ALL" | "PENDING" | ResponseIntent,
  ) {
    const where = {
      eventId,
      guestId,
      ...(filter
        ? {
            revokedAt: null,
            rsvp:
              filter === "PENDING"
                ? null
                : filter === "ALL"
                  ? undefined
                  : { is: { response: filter } },
          }
        : {}),
    };
    const cursor = after
      ? await this.db.invitation.findFirst({
          where: { ...where, id: after },
          select: { createdAt: true },
        })
      : null;
    if (after && !cursor) throw new Failure(400);
    const data = await this.db.invitation.findMany({
      where: {
        ...where,
        ...(cursor
          ? {
              OR: [
                { createdAt: { lt: cursor.createdAt } },
                { createdAt: cursor.createdAt, id: { lt: after } },
              ],
            }
          : {}),
      },
      select: {
        ...fields,
        rsvp: filter ? { select: { response: true, companionCount: true, version: true } } : false,
      },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      take: 26,
    });
    return {
      data: data.slice(0, 25),
      meta: { nextCursor: data.length > 25 ? data[24]?.id : null },
    };
  }
  async one(eventId: string, id: string) {
    const row = await this.db.invitation.findFirst({
      where: { eventId, id },
      select: { ...fields, deliveries: latest },
    });
    if (!row) throw new Failure(404);
    return row;
  }
  // Internal lookup only. A QR reference is never a login credential.
  resolve(eventId: string, reference: string) {
    return this.db.invitation.findFirst({
      where: {
        eventId,
        referenceHash: digest(reference),
        revokedAt: null,
        OR: [{ expiresAt: null }, { expiresAt: { gt: new Date() } }],
      },
      select: fields,
    });
  }
  async execute(ctx: Context, c: Command, validateGuest: (id: string) => Promise<void>) {
    const { eventId, actorId } = ctx;
    const scope = { eventId, actorId, key: c.key };
    const requestHash = digest(JSON.stringify(c));
    const replay = async () => {
      const existing = await this.db.invitationCommand.findUnique({
        where: { eventId_actorId_key: scope },
      });
      if (!existing) return null;
      if (existing.requestHash !== requestHash) throw new Failure(409);
      return { id: existing.invitationId, version: existing.version, replayed: true };
    };
    const prior = await replay();
    if (prior) return prior;
    const current = c.id ? await this.one(eventId, c.id) : null;
    const guestId = current?.guestId ?? c.guestId;
    if (!guestId) throw new Failure(422);
    if (c.action !== "cancel") await validateGuest(guestId);
    const issuing = c.action === "create" || c.action === "rotate-reference";
    const reference = issuing ? newReference() : undefined;
    const expiresAt = c.expiresAt ? new Date(c.expiresAt) : c.expiresAt;
    try {
      const result = await this.db.$transaction(async (tx) => {
        const now = new Date();
        if (expiresAt && expiresAt <= now) throw new Failure(422);
        let id: string, version: number, deliveryId: string | undefined;
        if (!current && reference && c.action === "create") {
          const row = await tx.invitation.create({
            data: { eventId, guestId, referenceHash: digest(reference), expiresAt },
          });
          id = row.id;
          version = row.version;
        } else {
          if (!current || current.revokedAt || current.version !== c.expectedVersion)
            throw new Failure(409);
          id = current.id;
          version = current.version + 1;
          const status = current.deliverySummaryStatus;
          const queue = c.action === "send" || c.action === "resend";
          if (c.action !== "cancel" && current.expiresAt && current.expiresAt <= now)
            throw new Failure(409);
          if (
            (c.action === "send" && status !== "DRAFT") ||
            (c.action === "resend" && ["DRAFT", "QUEUED"].includes(status))
          )
            throw new Failure(409);
          const cancel = c.action === "cancel";
          const changed = await tx.invitation.updateMany({
            where: { eventId, id, version: current.version, revokedAt: null },
            data: {
              version,
              expiresAt,
              referenceHash: reference ? digest(reference) : undefined,
              revokedAt: cancel ? now : undefined,
              deliverySummaryStatus: cancel
                ? "CANCELLED"
                : queue
                  ? "QUEUED"
                  : reference
                    ? "DRAFT"
                    : undefined,
            },
          });
          if (!changed.count) throw new Failure(409);
          if (cancel || reference)
            await tx.invitationDelivery.updateMany({
              where: { eventId, invitationId: id, status: "QUEUED" },
              data: { status: "CANCELLED" },
            });
          if (queue) {
            const delivery = await tx.invitationDelivery.create({
              data: {
                eventId,
                invitationId: id,
                attempt: (current.deliveries[0]?.attempt ?? 0) + 1,
              },
            });
            deliveryId = delivery.id;
          }
        }
        await tx.invitationCommand.create({
          data: { ...scope, requestHash, invitationId: id, version },
        });
        await emit(
          tx,
          ctx,
          id,
          version,
          {
            create: "created",
            edit: "updated",
            cancel: "cancelled",
            "rotate-reference": "rotated",
            send: "queued",
            resend: "queued",
          }[c.action],
          deliveryId,
        );
        return { id, version };
      });
      return { ...result, ...(reference ? { reference, qrRows: qrRows(reference) } : {}) };
    } catch (e) {
      if (
        e instanceof Failure ||
        (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002")
      ) {
        const previous = await replay();
        if (previous) return previous;
      }
      throw e;
    }
  }
  // Called only by trusted delivery processing. No public status setter.
  async recordDelivery(
    ctx: Context,
    id: string,
    deliveryId: string,
    status: "SENT" | "DELIVERED" | "VIEWED" | "FAILED",
    providerMessageId?: string,
  ) {
    const allowed: Record<typeof status, DeliveryStatus[]> = {
      SENT: ["QUEUED"],
      DELIVERED: ["SENT"],
      VIEWED: ["DELIVERED"],
      FAILED: ["QUEUED", "SENT"],
    };
    const { eventId } = ctx;
    return this.db.$transaction(async (tx) => {
      const row = await tx.invitation.findFirst({
        where: { eventId, id, revokedAt: null },
        select: { ...fields, deliveries: latest },
      });
      const last = row?.deliveries[0];
      if (
        !row ||
        !last ||
        last.id !== deliveryId ||
        last.status !== row.deliverySummaryStatus ||
        (row.expiresAt && row.expiresAt <= new Date())
      )
        throw new Failure(409);
      if (last.status === status) return;
      if (!allowed[status].includes(last.status)) throw new Failure(409);
      const changed = await tx.invitation.updateMany({
        where: { eventId, id, version: row.version },
        data: { version: { increment: 1 }, deliverySummaryStatus: status },
      });
      if (!changed.count) throw new Failure(409);
      await tx.invitationDelivery.update({
        where: { id: deliveryId },
        data: { status, providerMessageId },
      });
      await emit(tx, ctx, id, row.version + 1, status.toLowerCase(), deliveryId);
    });
  }
}
