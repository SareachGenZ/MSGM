import {
  BadRequestException,
  Controller,
  Get,
  Header,
  HttpCode,
  Inject,
  Post,
  Req,
} from "@nestjs/common";
import { z } from "zod";
import { SERVICE_ENV_TOKEN, type ServiceEnv } from "./config/env.js";
import { EventStateClient } from "./event-state.client.js";
import { authorizeGuestEventRequest, mapGuestHttpError } from "./guest-auth.js";
import { GuestImportService } from "./guest-import.service.js";

interface GuestImportRequest {
  params: { eventId: string; jobId?: string };
  headers: Record<string, string | undefined>;
  query: Record<string, unknown>;
  body: unknown;
}

/**
 * Event-scoped CSV guest preview and import job endpoints at `/events/:eventId/guest-imports`.
 */
@Controller("events/:eventId/guest-imports")
export class GuestImportController {
  constructor(
    @Inject(SERVICE_ENV_TOKEN) private readonly env: ServiceEnv,
    @Inject(GuestImportService) private readonly imports: GuestImportService,
    @Inject(EventStateClient) private readonly eventState: EventStateClient,
  ) {}

  @Post("preview")
  @HttpCode(200)
  @Header("Cache-Control", "private, no-store")
  preview(@Req() req: GuestImportRequest) {
    return this.handle(req, "preview");
  }

  @Get()
  @Header("Cache-Control", "private, no-store")
  list(@Req() req: GuestImportRequest) {
    return this.handle(req, "list");
  }

  @Post()
  @Header("Cache-Control", "private, no-store")
  create(@Req() req: GuestImportRequest) {
    return this.handle(req, "create");
  }

  @Get(":jobId")
  @Header("Cache-Control", "private, no-store")
  read(@Req() req: GuestImportRequest) {
    return this.handle(req, "read");
  }

  @Get(":jobId/errors")
  @Header("Cache-Control", "private, no-store")
  errors(@Req() req: GuestImportRequest) {
    return this.handle(req, "errors");
  }

  private async handle(
    req: GuestImportRequest,
    op: "preview" | "list" | "create" | "read" | "errors",
  ) {
    let correlationId = "";
    try {
      const { eventId, jobId } = req.params;
      if (jobId !== undefined && !z.uuid().safeParse(jobId).success) {
        throw new BadRequestException("Invalid import job ID");
      }

      const ctx = await authorizeGuestEventRequest({
        env: this.env,
        eventState: this.eventState,
        req,
        eventId,
        requiredPermission: "guests.import",
        isWrite: op === "create",
        allowQuery: op === "list" || op === "errors",
      });
      correlationId = ctx.correlationId;

      if (op === "preview") {
        return { ...(await this.imports.preview(eventId, req.body, correlationId)), correlationId };
      }
      if (op === "create") {
        return {
          data: await this.imports.createImport(
            eventId,
            req.body,
            req.headers["idempotency-key"],
            ctx.actorId,
            correlationId,
          ),
          correlationId,
        };
      }
      if (op === "list") {
        return { ...(await this.imports.listImports(eventId, req.query)), correlationId };
      }
      if (op === "read" && jobId) {
        return { data: await this.imports.getImport(eventId, jobId), correlationId };
      }
      if (op === "errors" && jobId) {
        return {
          ...(await this.imports.listImportErrors(eventId, jobId, req.query)),
          correlationId,
        };
      }

      throw new BadRequestException("Unsupported guest import operation");
    } catch (error) {
      throw mapGuestHttpError(error, correlationId || req.headers["x-correlation-id"] || "");
    }
  }
}
