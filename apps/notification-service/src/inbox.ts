import { createHash } from "node:crypto";
import { Inject, Injectable, type OnModuleDestroy } from "@nestjs/common";
import { z } from "zod";
import { Channel, NotificationKind, Prisma, PrismaClient } from "../generated/prisma/index.js";
import { SERVICE_ENV_TOKEN, type ServiceEnv } from "./config/env.js";

// Never render arbitrary event payloads or sender-supplied links in the inbox.
export const templates = {
  USER_INVITATION: ["Account invitation", null],
  PASSWORD_RESET: ["Password reset requested", null],
  SECURITY_ALERT: ["Account security alert", null],
  EVENT_CREATED: ["Wedding created", "events.read"],
  INVITATION_DELIVERY: ["Invitation delivery updated", "invitations.manage"],
  RSVP_SUBMITTED: ["RSVP updated", "rsvp.read"],
  GIFT_SUBMITTED: ["Gift submitted", "gifts.read"],
  GIFT_VERIFIED: ["Gift verified", "gifts.read"],
  GIFT_REJECTED: ["Gift rejected", "gifts.read"],
} as const satisfies Record<NotificationKind, readonly [string, string | null]>;
const kinds = Object.values(NotificationKind);
export const preference = z.strictObject({
  channel: z.enum(Channel),
  kind: z.enum(NotificationKind),
  enabled: z.boolean(),
  expectedVersion: z.int().min(0).max(2147483646),
});
export const page = z.strictObject({
  after: z.uuid().optional(),
  limit: z
    .string()
    .regex(/^[1-9]\d?$|^100$/)
    .transform(Number)
    .default(25),
  unread: z.enum(["true", "false"]).optional(),
});
export class InboxError extends Error {
  constructor(readonly status: number) {
    super("Notification request failed");
  }
}
type Access = (eventId: string) => Promise<readonly string[]>;
type Filter = Prisma.NotificationWhereInput;
type Command =
  | { action: "read"; id: string }
  | { action: "all" }
  | { action: "preference"; input: z.infer<typeof preference> };
type Result = { ok: true } | { version: number };
export function permittedKinds(permissions: readonly string[]) {
  return kinds.filter((k) => {
    const required = templates[k][1];
    return required !== null && permissions.includes(required);
  });
}
export function defaultEnabled(channel: Channel) {
  return channel === "IN_APP";
}

@Injectable()
export class Inbox implements OnModuleDestroy {
  readonly db: PrismaClient;
  constructor(@Inject(SERVICE_ENV_TOKEN) env: ServiceEnv) {
    this.db = new PrismaClient({ datasourceUrl: env.DATABASE_URL });
  }
  async onModuleDestroy() {
    await this.db.$disconnect();
  }

  // For trusted producers after recipient selection. No HTTP create route.
  async enqueue(
    userId: string,
    eventId: string | null,
    template: NotificationKind,
    dedupeKey: string,
  ) {
    if ((templates[template][1] === null) !== (eventId === null)) throw new InboxError(422);
    const setting = await this.db.notificationPreference.findUnique({
      where: { userId_channel_kind: { userId, channel: "IN_APP", kind: template } },
    });
    if (!(setting?.enabled ?? defaultEnabled("IN_APP"))) return false;
    const result = await this.db.notification.createMany({
      data: [{ userId, eventId, template, dedupeKey }],
      skipDuplicates: true,
    });
    return result.count === 1;
  }

  async settings(userId: string) {
    const saved = await this.db.notificationPreference.findMany({ where: { userId } });
    return Object.values(Channel).flatMap((channel) =>
      kinds.map((kind) => {
        const row = saved.find((p) => p.channel === channel && p.kind === kind);
        return {
          channel,
          kind,
          enabled: row?.enabled ?? defaultEnabled(channel),
          version: row?.version ?? 0,
        };
      }),
    );
  }

  // Apply visibility in SQL before pagination, unread totals or read-state changes.
  private async visible(userId: string, access: Access, onlyId?: string): Promise<Filter> {
    const byKind = new Map<NotificationKind, string[]>();
    let after: string | undefined;
    for (;;) {
      const events = await this.db.notification.groupBy({
        by: ["eventId"],
        where: { userId, inApp: true, id: onlyId, eventId: { not: null, gt: after } },
        orderBy: { eventId: "asc" },
        take: 8,
      });
      await Promise.all(
        events.map(async ({ eventId }) => {
          if (!eventId) return;
          const permissions = await access(eventId);
          for (const kind of permittedKinds(permissions)) {
            const ids = byKind.get(kind) ?? [];
            ids.push(eventId);
            byKind.set(kind, ids);
          }
        }),
      );
      after = events.at(-1)?.eventId ?? undefined;
      if (events.length < 8 || !after) break;
    }
    return {
      userId,
      inApp: true,
      id: onlyId,
      OR: [
        { eventId: null },
        ...[...byKind].map(([template, ids]) => ({ template, eventId: { in: ids } })),
      ],
    };
  }

  async list(userId: string, access: Access, query: z.infer<typeof page>) {
    const scope = await this.visible(userId, access);
    const { limit, after, unread } = query;
    const cursor = after
      ? await this.db.notification.findFirst({
          where: { ...scope, id: after },
          select: { createdAt: true },
        })
      : null;
    if (after && !cursor) throw new InboxError(400);
    const where: Filter = {
      AND: [
        scope,
        { readAt: unread === "true" ? null : unread === "false" ? { not: null } : undefined },
        cursor
          ? {
              OR: [
                { createdAt: { lt: cursor.createdAt } },
                { createdAt: cursor.createdAt, id: { lt: after } },
              ],
            }
          : {},
      ],
    };
    const [rows, unreadCount] = await this.db.$transaction(
      [
        this.db.notification.findMany({
          where,
          orderBy: [{ createdAt: "desc" }, { id: "desc" }],
          take: limit + 1,
          select: { id: true, eventId: true, template: true, createdAt: true, readAt: true },
        }),
        this.db.notification.count({ where: { ...scope, readAt: null } }),
      ],
      { isolationLevel: "RepeatableRead" },
    );
    return {
      data: rows.slice(0, limit).map((row) => ({ ...row, message: templates[row.template][0] })),
      meta: { unreadCount, nextCursor: rows.length > limit ? rows[limit - 1]?.id : null },
    };
  }

  async change(userId: string, key: string, command: Command, access: Access) {
    const requestHash = createHash("sha256").update(JSON.stringify(command)).digest("hex");
    const prior = async () => {
      const receipt = await this.db.inboxCommand.findUnique({
        where: { userId_key: { userId, key } },
      });
      if (receipt && receipt.requestHash !== requestHash) throw new InboxError(409);
      return receipt?.result;
    };
    const replay = await prior();
    if (replay) return replay;
    const scope =
      command.action === "preference"
        ? null
        : await this.visible(userId, access, command.action === "read" ? command.id : undefined);
    try {
      return await this.db.$transaction(async (tx) => {
        let result: Result = { ok: true };
        if (command.action === "preference") {
          const { expectedVersion, ...input } = command.input;
          const version = expectedVersion + 1;
          if (expectedVersion === 0)
            await tx.notificationPreference.create({ data: { userId, ...input } });
          else {
            const { count } = await tx.notificationPreference.updateMany({
              where: { userId, channel: input.channel, kind: input.kind, version: expectedVersion },
              data: { enabled: input.enabled, version },
            });
            if (!count) throw new InboxError(409);
          }
          result = { version };
        } else if (scope) {
          if (
            command.action === "read" &&
            !(await tx.notification.findFirst({ where: scope, select: { id: true } }))
          )
            throw new InboxError(404);
          await tx.notification.updateMany({
            where: { ...scope, readAt: null },
            data: { readAt: new Date() },
          });
        }
        await tx.inboxCommand.create({ data: { userId, key, requestHash, result } });
        return result;
      });
    } catch (error) {
      if (
        error instanceof InboxError ||
        (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002")
      ) {
        const previous = await prior();
        if (previous) return previous;
        throw new InboxError(error instanceof InboxError ? error.status : 409);
      }
      throw error;
    }
  }
}
