import { randomUUID } from "node:crypto";
import {
  Controller,
  Header,
  HttpCode,
  HttpException,
  Inject,
  Param,
  Post,
  Req,
} from "@nestjs/common";
import { verifyInternalServiceBearer } from "@wgms/authz";
import { z } from "zod";
import { SERVICE_ENV_TOKEN, type ServiceEnv } from "./config/env.js";
import { FileError } from "./storage.js";
import { Uploads, giftSchema, requestSchema, uuid } from "./uploads.js";
type Request = { headers: Record<string, string | undefined>; query: unknown; body: unknown };
const codes: Record<number, string> = {
  400: "BAD_REQUEST",
  401: "UNAUTHENTICATED",
  403: "FORBIDDEN",
  404: "NOT_FOUND",
  409: "CONFLICT",
  410: "EXPIRED",
  422: "VALIDATION_ERROR",
  503: "SERVICE_UNAVAILABLE",
};

@Controller()
export class UploadController {
  constructor(
    @Inject(SERVICE_ENV_TOKEN) private readonly env: ServiceEnv,
    @Inject(Uploads) private readonly uploads: Uploads,
  ) {}
  @Post("events/:eventId/files/upload-intents")
  @Header("Cache-Control", "private, no-store")
  create(@Req() req: Request, @Param("eventId") event: string) {
    return this.handle(req, event, "create");
  }
  @Post("events/:eventId/files/:id/complete")
  @HttpCode(200)
  @Header("Cache-Control", "private, no-store")
  complete(@Req() req: Request, @Param("eventId") event: string, @Param("id") id: string) {
    return this.handle(req, event, "complete", id);
  }
  @Post("internal/events/:eventId/gift-files/validate")
  @HttpCode(200)
  @Header("Cache-Control", "private, no-store")
  validate(@Req() req: Request, @Param("eventId") event: string) {
    return this.handle(req, event, "validate");
  }
  private async handle(
    req: Request,
    event: string,
    action: "create" | "complete" | "validate",
    id?: string,
  ) {
    const correlationId = uuid.safeParse(req.headers["x-correlation-id"]).data ?? randomUUID();
    try {
      const token = this.env.INTERNAL_SERVICE_TOKEN;
      if (!token || !this.env.DATABASE_URL) throw new FileError(503);
      if (!verifyInternalServiceBearer(req.headers.authorization, token)) throw new FileError(401);
      const eventId = uuid.safeParse(event).data;
      if (!eventId || !z.strictObject({}).safeParse(req.query).success) throw new FileError(400);
      if (action === "validate") {
        const input = giftSchema.safeParse(req.body).data;
        if (!input) throw new FileError(422);
        return {
          data: await this.uploads.validateGift(eventId, correlationId, input),
          correlationId,
        };
      }
      const uploaderId = uuid.safeParse(req.headers["x-actor-id"]).data;
      if (!uploaderId) throw new FileError(401);
      const key = uuid.safeParse(req.headers["idempotency-key"]).data;
      if (!key) throw new FileError(400);
      const ctx = { eventId, uploaderId, correlationId };
      if (action === "complete") {
        const fileId = uuid.safeParse(id).data;
        if (!fileId || !z.strictObject({}).safeParse(req.body).success) throw new FileError(400);
        return { data: await this.uploads.complete(ctx, fileId, key), correlationId };
      }
      const input = requestSchema.safeParse(req.body).data;
      if (!input) throw new FileError(422);
      return { data: await this.uploads.create(ctx, key, input), correlationId };
    } catch (e) {
      const status = e instanceof FileError ? e.status : 503;
      throw new HttpException(
        {
          error: { code: codes[status], message: "File request failed", fieldErrors: [] },
          correlationId,
        },
        status,
      );
    }
  }
}
