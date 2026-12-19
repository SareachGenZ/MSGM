import { createHmac, timingSafeEqual } from "node:crypto";
import {
  Inject,
  Injectable,
  Logger,
  type OnModuleInit,
  type OnModuleDestroy,
} from "@nestjs/common";
import { z } from "zod";
import { Prisma, type FileObject } from "../generated/prisma/index.js";
import { SERVICE_ENV_TOKEN, type ServiceEnv } from "./config/env.js";
import { FileError, PrivateStorage } from "./storage.js";
import { Uploads, type Context } from "./uploads.js";

const lifetime = 60000;
const ticket = z.strictObject({
  expires: z.string().regex(/^\d{13}$/),
  signature: z.string().regex(/^[0-9a-f]{64}$/),
});
function sign(secret: string, actor: string, file: FileObject, expires: string) {
  return createHmac("sha256", secret)
    .update(
      JSON.stringify(["file-content-v1", actor, file.eventId, file.id, file.generation, expires]),
    )
    .digest("hex");
}
export function issue(
  secret: string,
  actor: string,
  file: FileObject,
  deadline: Date | null,
  now = Date.now(),
) {
  const end = Math.min(
    now + lifetime,
    file.expiresAt?.getTime() ?? Infinity,
    deadline?.getTime() ?? Infinity,
  );
  if (end <= now) throw new FileError(410);
  const expires = String(end);
  const signature = sign(secret, actor, file, expires);
  return {
    downloadUrl:
      "/api/v1/events/" +
      file.eventId +
      "/files/" +
      file.id +
      "/content?" +
      new URLSearchParams({ expires, signature }),
    expiresAt: new Date(end).toISOString(),
  };
}
export function verify(
  secret: string,
  actor: string,
  file: FileObject,
  query: unknown,
  now = Date.now(),
) {
  const parsed = ticket.safeParse(query).data;
  if (
    !parsed ||
    !timingSafeEqual(
      Buffer.from(parsed.signature),
      Buffer.from(sign(secret, actor, file, parsed.expires)),
    )
  )
    throw new FileError(403);
  if (Number(parsed.expires) <= now || Number(parsed.expires) > now + lifetime)
    throw new FileError(410);
}

@Injectable()
export class FileLifecycle implements OnModuleInit, OnModuleDestroy {
  private timer?: ReturnType<typeof setInterval>;
  private active?: Promise<void>;
  constructor(
    @Inject(SERVICE_ENV_TOKEN) private readonly env: ServiceEnv,
    @Inject(Uploads) private readonly uploads: Uploads,
    @Inject(PrivateStorage) private readonly storage: PrivateStorage,
  ) {}
  private async resource(ctx: Context, id: string, action: "download" | "delete") {
    const file = await this.uploads.db.fileObject.findFirst({
      where: { id, eventId: ctx.eventId },
      include: { intent: { select: { expiresAt: true } } },
    });
    if (!file) throw new FileError(404);
    // A pre-submission gift is private to its uploader. Reporting also checks the job requester.
    if (action === "download" && file.ownerType === "GIFT" && ctx.uploaderId !== file.uploaderId)
      throw new FileError(404);
    const deadline = await this.uploads.authorize(ctx, file, action);
    if (action === "download") {
      if (
        ["DELETED", "EXPIRED"].includes(file.status) ||
        (file.expiresAt && file.expiresAt.getTime() <= Date.now())
      )
        throw new FileError(410);
      if (file.status !== "READY" || !file.generation) throw new FileError(409);
    }
    return { file, deadline };
  }
  async link(ctx: Context, id: string) {
    const { file, deadline } = await this.resource(ctx, id, "download");
    const secret = this.env.FILE_DOWNLOAD_SECRET;
    if (!secret) throw new FileError(503);
    return issue(secret, ctx.uploaderId, file, deadline);
  }
  async content(ctx: Context, id: string, query: unknown) {
    const { file } = await this.resource(ctx, id, "download");
    const secret = this.env.FILE_DOWNLOAD_SECRET;
    if (!secret) throw new FileError(503);
    verify(secret, ctx.uploaderId, file, query);
    const bytes = await this.storage.download(file);
    // Permission, deletion and expiry can change during a slow object read.
    const { file: current } = await this.resource(ctx, id, "download");
    verify(secret, ctx.uploaderId, current, query);
    return { bytes, mimeType: file.mimeType };
  }
  async delete(ctx: Context, id: string, key: string) {
    const { file } = await this.resource(ctx, id, "delete");
    const { db } = this.uploads;
    const now = new Date();
    if (file.evidenceHold) throw new FileError(409);
    if (file.status === "EXPIRED") throw new FileError(410);
    const receipt = { fileId: id, status: "DELETED" };
    try {
      // Invalidate access now. Wait out outstanding PUTs before removing the stored generation.
      const result = await db.fileObject.updateMany({
        where: {
          id,
          eventId: ctx.eventId,
          status: { notIn: ["DELETED", "EXPIRED"] },
          evidenceHold: false,
        },
        data: {
          status: "DELETED",
          deletedAt: now,
          deletedBy: ctx.uploaderId,
          deletionKey: key,
          purgeAfter: new Date(Math.max(now.getTime(), file.intent?.expiresAt.getTime() ?? 0)),
        },
      });
      if (result.count) return receipt;
    } catch (e) {
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002")
        throw new FileError(409);
      throw e;
    }
    const replay = await db.fileObject.findFirst({
      where: {
        id,
        eventId: ctx.eventId,
        status: "DELETED",
        deletedBy: ctx.uploaderId,
        deletionKey: key,
      },
    });
    if (!replay) throw new FileError(409);
    return receipt;
  }

  onModuleInit() {
    if (this.env.FILE_CLEANUP_ENABLED !== "true") return;
    this.timer = setInterval(() => {
      if (!this.active)
        this.active = this.sweep()
          .catch(() => {
            Logger.warn("File cleanup unavailable");
          })
          .finally(() => {
            this.active = undefined;
          });
    }, 60000);
  }
  async onModuleDestroy() {
    clearInterval(this.timer);
    await this.active;
  }

  async sweep(now = new Date()) {
    const db = this.uploads.db;
    const due: Prisma.FileObjectWhereInput = {
      status: { in: ["INTENT", "UPLOADED", "READY", "QUARANTINED"] },
      expiresAt: { lte: now },
      evidenceHold: false,
    };
    const expired = await db.fileObject.findMany({
      where: due,
      orderBy: { expiresAt: "asc" },
      take: 25,
      select: { id: true },
    });
    if (expired.length)
      await db.fileObject.updateMany({
        where: { ...due, id: { in: expired.map((f) => f.id) } },
        data: { status: "EXPIRED", purgeAfter: now },
      });
    const pending: Prisma.FileObjectWhereInput = {
      status: { in: ["EXPIRED", "DELETED"] },
      evidenceHold: false,
      purgedAt: null,
      purgeAfter: { lte: now },
    };
    const jobs = await db.fileObject.findMany({
      where: pending,
      orderBy: { purgeAfter: "asc" },
      take: 25,
    });
    for (const job of jobs) {
      const lease = new Date(now.getTime() + 300000);
      const claimed = await db.fileObject.updateMany({
        where: { ...pending, id: job.id },
        data: { purgeAfter: lease },
      });
      if (!claimed.count) continue;
      try {
        await this.storage.remove(job);
        await db.fileObject.updateMany({
          where: { id: job.id, purgeAfter: lease },
          data: { purgedAt: new Date(), purgeAfter: null },
        });
      } catch {
        Logger.warn("Private file cleanup deferred for retry");
      }
    }
  }
}
