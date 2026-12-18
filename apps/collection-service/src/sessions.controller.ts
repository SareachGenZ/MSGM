import { randomUUID } from "node:crypto";
import {
  BadRequestException,
  Controller,
  Delete,
  Get,
  Header,
  HttpException,
  Inject,
  NotFoundException,
  Post,
  Req,
  UnauthorizedException,
} from "@nestjs/common";
import { verifyInternalServiceBearer } from "@wgms/authz";
import type { ApiErrorCode, ApiErrorEnvelope } from "@wgms/contracts";
import { z } from "zod";
import { CollectionDatabase } from "./admission.controller.js";
import { SERVICE_ENV_TOKEN, type ServiceEnv } from "./config/env.js";
import { authorize } from "./session-access.js";
import { writeSession, type Command } from "./sessions.js";

type Request = {
  headers: Record<string, string | undefined>;
  params: { eventId: string; sessionId?: string; operation?: string; assignmentId?: string };
  query: Record<string, unknown>;
  body: unknown;
};
const version = { expectedVersion: z.int().positive().max(2147483646) };
const codes: Partial<Record<number, ApiErrorCode>> = {
  400: "BAD_REQUEST",
  401: "UNAUTHENTICATED",
  403: "FORBIDDEN",
  404: "NOT_FOUND",
  409: "CONFLICT",
  422: "VALIDATION_ERROR",
};
function command({ params, body }: Request): Command {
  const { sessionId, operation, assignmentId } = params;
  if (!sessionId)
    return {
      action: "CREATE",
      ...z.strictObject({ name: z.string().trim().min(1).max(160) }).parse(body),
    };
  if (assignmentId)
    return { action: "REVOKE", sessionId, assignmentId, ...z.strictObject(version).parse(body) };
  switch (operation) {
    case "assignments":
      return {
        action: "ASSIGN",
        sessionId,
        ...z.strictObject({ ...version, userId: z.uuid() }).parse(body),
      };
    case "reopen":
      return {
        action: "REOPEN",
        sessionId,
        ...z.strictObject({ ...version, reason: z.string().trim().min(1).max(500) }).parse(body),
      };
    case "open":
    case "close":
      return {
        action: operation === "open" ? "OPEN" : "CLOSE",
        sessionId,
        ...z.strictObject(version).parse(body),
      };
    default:
      throw new NotFoundException();
  }
}

@Controller("events/:eventId/collection-sessions")
export class SessionsController {
  constructor(
    @Inject(SERVICE_ENV_TOKEN) private readonly env: ServiceEnv,
    @Inject(CollectionDatabase) private readonly db: CollectionDatabase,
  ) {}
  @Get(["", ":sessionId", ":sessionId/:operation"])
  @Header("Cache-Control", "private, no-store")
  read(@Req() req: Request) {
    return this.handle(req, false);
  }
  @Post(["", ":sessionId/:operation"])
  @Header("Cache-Control", "private, no-store")
  post(@Req() req: Request) {
    return this.handle(req, true);
  }
  @Delete(":sessionId/assignments/:assignmentId")
  @Header("Cache-Control", "private, no-store")
  revoke(@Req() req: Request) {
    return this.handle(req, true);
  }

  private async handle(req: Request, write: boolean) {
    const { headers, params, query } = req;
    const correlationId = z.uuid().safeParse(headers["x-correlation-id"]).data ?? randomUUID();
    try {
      const actorId = z.uuid().safeParse(headers["x-actor-id"]).data;
      if (
        !actorId ||
        !verifyInternalServiceBearer(headers.authorization, this.env.INTERNAL_SERVICE_TOKEN)
      )
        throw new UnauthorizedException();
      const { eventId, sessionId, operation, assignmentId } = params;
      if (
        !z.uuid().safeParse(eventId).success ||
        [sessionId, assignmentId].some((id) => id !== undefined && !z.uuid().safeParse(id).success)
      )
        throw new BadRequestException();
      if (!write && operation && operation !== "assignments") throw new NotFoundException();
      const assignments = operation === "assignments" || !!assignmentId;
      const scope = { eventId, actorId, correlationId };
      const cmd = write ? command(req) : undefined;
      if ((write || (sessionId && !assignments)) && Object.keys(query).length)
        throw new BadRequestException();
      const capabilities = await authorize(
        this.env,
        scope,
        assignments ? "collection.assign" : "collection.manage",
        cmd?.action,
        cmd?.action === "ASSIGN" ? cmd.userId : undefined,
      );
      if (cmd) return { data: await writeSession(this.db, scope, cmd), correlationId };
      if (sessionId) {
        const data = await this.db.collectionSession.findFirst({
          where: { eventId, id: sessionId },
        });
        if (!data) throw new NotFoundException();
        if (!assignments) return { data, correlationId };
      }
      const { limit, after } = z
        .strictObject({
          limit: z
            .string()
            .regex(/^[1-9][0-9]?$|^100$/)
            .transform(Number)
            .optional(),
          after: z.uuid().optional(),
        })
        .parse(query);
      const size = limit ?? 25;
      const page = { orderBy: { id: "asc" as const }, take: size + 1 };
      const where = { eventId, id: after ? { gt: after } : undefined };
      const rows = assignments
        ? await this.db.collectorAssignment.findMany({
            ...page,
            where: { ...where, sessionId, status: "ACTIVE" },
          })
        : await this.db.collectionSession.findMany({ ...page, where });
      const data = rows.slice(0, size);
      return {
        data,
        meta: { ...capabilities, nextCursor: rows.length > size ? data.at(-1)?.id : null },
        correlationId,
      };
    } catch (error) {
      const status =
        error instanceof HttpException
          ? error.getStatus()
          : error instanceof z.ZodError
            ? 422
            : 503;
      const message =
        error instanceof HttpException && status < 500
          ? error.message
          : status === 422
            ? "Invalid session request"
            : "Collection unavailable";
      throw new HttpException(
        {
          error: { code: codes[status] ?? "SERVICE_UNAVAILABLE", message, fieldErrors: [] },
          correlationId,
        } satisfies ApiErrorEnvelope,
        status,
      );
    }
  }
}
