import { randomUUID } from "node:crypto";
import {
  BadRequestException,
  Controller,
  Get,
  Header,
  HttpCode,
  Inject,
  Patch,
  Post,
  Req,
  Res,
} from "@nestjs/common";
import { z } from "zod";
import { SERVICE_ENV_TOKEN, type ServiceEnv } from "./config/env.js";
import { EventStateClient } from "./event-state.client.js";
import { authorizeGuestEventRequest, mapGuestHttpError } from "./guest-auth.js";
import { GuestService } from "./guest.service.js";

interface GuestHttpResponse {
  setHeader(name: string, value: string): void;
}
interface GuestRequest {
  params: { eventId: string; guestId?: string };
  headers: Record<string, string | undefined>;
  query: Record<string, unknown>;
  body: unknown;
}

/**
 * Event-scoped guest management endpoints at `/events/:eventId/guests`.
 */
@Controller("events/:eventId/guests")
export class GuestController {
  constructor(
    @Inject(SERVICE_ENV_TOKEN) private readonly env: ServiceEnv,
    @Inject(GuestService) private readonly guests: GuestService,
    @Inject(EventStateClient) private readonly eventState: EventStateClient,
  ) {}

  @Get()
  @Header("Cache-Control", "private, no-store")
  list(@Req() req: GuestRequest) {
    return this.handle(req, "list");
  }

  @Get("duplicates")
  @Header("Cache-Control", "private, no-store")
  duplicates(@Req() req: GuestRequest) {
    return this.handle(req, "duplicates");
  }

  @Get("export")
  @Header("Cache-Control", "private, no-store")
  exportCsv(@Req() req: GuestRequest, @Res({ passthrough: true }) res: GuestHttpResponse) {
    return this.handle(req, "export", res);
  }

  @Post()
  @Header("Cache-Control", "private, no-store")
  create(@Req() req: GuestRequest) {
    return this.handle(req, "create");
  }

  @Get(":guestId")
  @Header("Cache-Control", "private, no-store")
  read(@Req() req: GuestRequest) {
    return this.handle(req, "read");
  }

  @Patch(":guestId")
  @Header("Cache-Control", "private, no-store")
  update(@Req() req: GuestRequest) {
    return this.handle(req, "update");
  }

  @Post(":guestId/archive")
  @HttpCode(200)
  @Header("Cache-Control", "private, no-store")
  archive(@Req() req: GuestRequest) {
    return this.handle(req, "archive");
  }

  private async handle(
    req: GuestRequest,
    op: "list" | "duplicates" | "export" | "create" | "read" | "update" | "archive",
    res?: GuestHttpResponse,
  ) {
    let correlationId = "";
    try {
      const { eventId, guestId } = req.params;
      if (guestId !== undefined && !z.uuid().safeParse(guestId).success) {
        throw new BadRequestException("Invalid guest ID");
      }

      const requiredPermission =
        op === "archive"
          ? "guests.archive"
          : op === "export"
            ? ["reports.export", "guests.read"]
            : op === "create" || op === "update"
              ? "guests.write"
              : "guests.read";
      const isWrite = op === "create" || op === "update" || op === "archive";

      const ctx = await authorizeGuestEventRequest({
        env: this.env,
        eventState: this.eventState,
        req,
        eventId,
        requiredPermission,
        isWrite,
        allowQuery: op === "list" || op === "duplicates" || op === "export",
      });
      correlationId = ctx.correlationId;

      if (op === "list") {
        return { ...(await this.guests.list(eventId, req.query)), correlationId };
      }
      if (op === "duplicates") {
        return { ...(await this.guests.findDuplicateHints(eventId, req.query)), correlationId };
      }
      if (op === "export") {
        const exported = await this.guests.exportCsv(
          eventId,
          req.query,
          ctx.actorId,
          correlationId,
        );
        if (res) {
          res.setHeader("content-type", "text/csv; charset=utf-8");
          res.setHeader("content-disposition", `attachment; filename="${exported.filename}"`);
          res.setHeader("cache-control", "private, no-store");
          res.setHeader("x-content-type-options", "nosniff");
          res.setHeader("x-correlation-id", correlationId);
        }
        return exported.csv;
      }
      if (op === "read" && guestId) {
        return { data: await this.guests.read(eventId, guestId), correlationId };
      }
      if (op === "create") {
        const { duplicateHints, ...data } = await this.guests.create(
          eventId,
          req.body,
          ctx.actorId,
          correlationId,
        );
        return { data, meta: { duplicateHints: duplicateHints ?? [] }, correlationId };
      }
      if (op === "update" && guestId) {
        const { duplicateHints, ...data } = await this.guests.update(
          eventId,
          guestId,
          req.body,
          ctx.actorId,
          correlationId,
        );
        return { data, meta: { duplicateHints: duplicateHints ?? [] }, correlationId };
      }
      if (op === "archive" && guestId) {
        return {
          data: await this.guests.archive(eventId, guestId, req.body, ctx.actorId, correlationId),
          correlationId,
        };
      }
      throw new BadRequestException("Invalid guest operation");
    } catch (error) {
      throw mapGuestHttpError(
        error,
        correlationId || (z.uuid().safeParse(req.headers["x-correlation-id"]).data ?? randomUUID()),
      );
    }
  }
}
