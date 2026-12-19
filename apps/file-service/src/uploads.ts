import { randomUUID } from "node:crypto";
import { Inject, Injectable, type OnModuleDestroy } from "@nestjs/common";
import { fetchAuthoritativePermissions } from "@wgms/authz";
import { FILE_AND_RETENTION_POLICY as policy } from "@wgms/contracts";
import { z } from "zod";
import { PrismaClient, Prisma, FileOwner, type FileObject } from "../generated/prisma/index.js";
import { SERVICE_ENV_TOKEN, type ServiceEnv } from "./config/env.js";
import { FileError, PrivateStorage } from "./storage.js";

export const uuid = z.uuid().toLowerCase();
export const requestSchema = z.strictObject({
  ownerType: z.enum(FileOwner),
  ownerId: uuid,
  mimeType: z.enum(policy.allowedMimeTypes),
  sizeBytes: z.int().positive().max(policy.maxUploadBytes),
  checksum: z
    .string()
    .regex(/^[0-9a-f]{64}$/i)
    .toLowerCase(),
});
export const giftSchema = z.strictObject({
  actorId: uuid,
  submissionKey: uuid,
  fileIds: z
    .array(uuid)
    .min(1)
    .max(10)
    .refine((ids) => new Set(ids).size === ids.length),
});
export type Context = { eventId: string; uploaderId: string; correlationId: string };
type Owner = Pick<FileObject, "ownerType" | "ownerId">;
const grants = {
  EVENT: "events.update",
  GUEST: "guests.write",
  GIFT: "gifts.submit",
  REPORT: "reports.export",
};
const reads = {
  EVENT: "events.read",
  GUEST: "guests.read",
  GIFT: "gifts.read",
  REPORT: "reports.read",
};
function duplicate(error: unknown) {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002";
}

@Injectable()
export class Uploads implements OnModuleDestroy {
  readonly db: PrismaClient;
  constructor(
    @Inject(SERVICE_ENV_TOKEN) private readonly env: ServiceEnv,
    @Inject(PrivateStorage) private readonly storage: PrivateStorage,
  ) {
    this.db = new PrismaClient({ datasourceUrl: env.DATABASE_URL });
  }
  async onModuleDestroy() {
    await this.db.$disconnect();
  }

  async authorize(
    ctx: Context,
    { ownerType, ownerId }: Owner,
    action: "upload" | "download" | "delete" = "upload",
  ): Promise<Date | null> {
    const { eventId, uploaderId, correlationId } = ctx;
    const {
      INTERNAL_SERVICE_TOKEN: internalServiceToken,
      USER_SERVICE_ORIGIN: userServiceOrigin,
      EVENT_SERVICE_ORIGIN: events,
      GUEST_SERVICE_ORIGIN: guests,
      REPORTING_SERVICE_ORIGIN: reports,
    } = this.env;
    if (!internalServiceToken || !userServiceOrigin || !this.env.DATABASE_URL)
      throw new FileError(503);
    const access = await fetchAuthoritativePermissions({
      userId: uploaderId,
      eventId,
      correlationId,
      userServiceOrigin,
      internalServiceToken,
    });
    if (
      !access?.isActive ||
      access.userId !== uploaderId ||
      !access.hasEventAccess ||
      !["files." + action, action === "download" ? reads[ownerType] : grants[ownerType]].every(
        (p) => access.eventPermissions.includes(p),
      )
    )
      throw new FileError(403);
    const read = async (origin: string | undefined, path: string) => {
      if (!origin) throw new FileError(503);
      const res = await fetch(new URL(path, origin), {
        headers: {
          authorization: "Bearer " + internalServiceToken,
          "x-actor-id": uploaderId,
          "x-correlation-id": correlationId,
        },
        signal: AbortSignal.timeout(2500),
        redirect: "error",
        cache: "no-store",
      });
      if (res.status === 404 || res.status === 403) throw new FileError(404);
      if (!res.ok) throw new FileError(503);
      return (await res.json()).data;
    };
    const base = "/internal/events/" + eventId;
    const event = await read(events, base + "/staff-state");
    if (
      event?.id !== eventId ||
      ![
        "DRAFT",
        "UPCOMING",
        "ACTIVE",
        "COMPLETED",
        ...(action === "download" ? ["ARCHIVED", "CANCELLED"] : []),
      ].includes(event.status)
    )
      throw new FileError(409);
    if (ownerType === "EVENT" && ownerId !== eventId) throw new FileError(404);
    if (ownerType === "GUEST") {
      const guest = await read(guests, base + "/guests/" + ownerId);
      if (guest?.id !== ownerId || guest.eventId !== eventId || guest.archivedAt !== null)
        throw new FileError(404);
    }
    if (ownerType === "REPORT") {
      const job = await read(reports, "/events/" + eventId + "/reports/exports/" + ownerId);
      if (job?.jobId !== ownerId || job.eventId !== eventId || job.status !== "SUCCEEDED")
        throw new FileError(404);
      const expiry = z.iso.datetime().safeParse(job.expiresAt).data;
      if (!expiry || Date.parse(expiry) <= Date.now()) throw new FileError(410);
      return new Date(expiry);
    }
    return null;
  }

  async create(ctx: Context, key: string, input: z.infer<typeof requestSchema>) {
    if (!this.env.GCS_TOKEN_FILE) throw new FileError(503);
    const { eventId, uploaderId } = ctx;
    await this.authorize(ctx, input);
    const scope = { eventId, uploaderId, key };
    const find = () =>
      this.db.uploadIntent.findUnique({
        where: { eventId_uploaderId_key: scope },
        include: { file: true },
      });
    let intent = await find();
    if (!intent) {
      const id = randomUUID(),
        expiresAt = new Date(Date.now() + 15 * 60000);
      try {
        intent = await this.db.uploadIntent.create({
          data: {
            ...scope,
            expiresAt,
            file: {
              create: { ...input, eventId, uploaderId, id, objectKey: "uploads/" + id, expiresAt },
            },
          },
          include: { file: true },
        });
      } catch (e) {
        if (!duplicate(e)) throw e;
        intent = await find();
      }
    }
    if (!intent) throw new FileError(503);
    const { file } = intent;
    if (
      file.status !== "INTENT" ||
      Object.entries(input).some(([k, v]) => file[k as keyof typeof input] !== v)
    )
      throw new FileError(409);
    const signed = await this.storage.sign(file, intent.expiresAt);
    return { fileId: file.id, expiresAt: intent.expiresAt, ...signed };
  }

  async complete(ctx: Context, id: string, key: string) {
    const { eventId, uploaderId } = ctx;
    const where = { id, eventId, uploaderId };
    const load = () => this.db.fileObject.findFirst({ where, include: { intent: true } });
    const file = await load();
    if (!file?.intent) throw new FileError(404);
    await this.authorize(ctx, file);
    const receipt = (row: typeof file) => {
      if (row.status === "QUARANTINED") throw new FileError(422);
      if (
        row.status === "EXPIRED" ||
        row.status === "DELETED" ||
        (row.expiresAt && row.expiresAt.getTime() <= Date.now())
      )
        throw new FileError(410);
      if (row.status === "READY" && row.intent?.completionKey === key)
        return { fileId: id, status: row.status };
      throw new FileError(409);
    };
    if (file.intent.completedAt || !["INTENT", "UPLOADED"].includes(file.status))
      return receipt(file);
    if (file.intent.expiresAt.getTime() <= Date.now()) {
      await this.db.fileObject.updateMany({
        where: { ...where, status: file.status },
        data: { status: "EXPIRED", purgeAfter: new Date() },
      });
      throw new FileError(410);
    }
    const { state, generation } = await this.storage.inspect(file);
    const reportDeadline = state === "READY" ? await this.authorize(ctx, file) : null;
    try {
      await this.db.$transaction(async (tx) => {
        const now = new Date();
        const updated = await tx.fileObject.updateMany({
          where: { ...where, status: file.status, expiresAt: { gt: now } },
          data: {
            status: state,
            generation,
            expiresAt:
              state === "READY"
                ? file.ownerType === "GIFT"
                  ? new Date(now.getTime() + 3600000)
                  : reportDeadline
                    ? new Date(
                        Math.min(
                          reportDeadline.getTime(),
                          file.createdAt.getTime() + policy.exportExpiryDays * 86400000,
                        ),
                      )
                    : null
                : undefined,
          },
        });
        if (updated.count && state !== "UPLOADED")
          await tx.uploadIntent.update({
            where: { fileId: id },
            data: { completionKey: key, completedAt: now },
          });
      });
    } catch (e) {
      if (duplicate(e)) throw new FileError(409);
      throw e;
    }
    const saved = await load();
    if (!saved) throw new FileError(404);
    return receipt(saved);
  }

  async validateGift(
    eventId: string,
    correlationId: string,
    { actorId, submissionKey, fileIds }: z.infer<typeof giftSchema>,
  ) {
    await this.authorize(
      { eventId, uploaderId: actorId, correlationId },
      { ownerType: "GIFT", ownerId: submissionKey },
    );
    // Protect evidence before Gift can commit. A concurrent deletion must win or lose atomically.
    const rows = await this.db.$transaction(async (tx) => {
      const where: Prisma.FileObjectWhereInput = {
        id: { in: fileIds },
        eventId,
        uploaderId: actorId,
        ownerType: "GIFT",
        ownerId: submissionKey,
        status: "READY",
        expiresAt: { gt: new Date() },
      };
      const claim = await tx.fileObject.updateMany({ where, data: { evidenceHold: true } });
      if (claim.count !== fileIds.length) throw new FileError(422);
      return tx.fileObject.findMany({ where });
    });
    return rows.map(({ id: fileId, ownerType, status, mimeType, sizeBytes, expiresAt }) => ({
      eventId,
      actorId,
      submissionKey,
      fileId,
      ownerType,
      status,
      mimeType,
      sizeBytes,
      expiresAt,
    }));
  }
}
