import { randomUUID } from "node:crypto";
import {
  Controller,
  Get,
  Post,
  Patch,
  Put,
  Req,
  Param,
  Inject,
  HttpException,
  Header,
  HttpCode,
} from "@nestjs/common";
import { fetchAuthoritativePermissions, verifyInternalServiceBearer } from "@wgms/authz";
import { z } from "zod";
import { SERVICE_ENV_TOKEN, type ServiceEnv } from "./config/env.js";
import { Invitations, Failure } from "./invitations.js";
import { attendance, currentResponse, responseHistory, submitResponse } from "./rsvp.js";
type Request = { headers: Record<string, string | undefined>; body: unknown; query: unknown };
const uuid = z.uuid().toLowerCase();
const expiry = z.iso.datetime().nullable();
const version = { expectedVersion: z.int().positive() };
const actions = z.enum(["send", "resend", "cancel", "rotate-reference"]);
const codes: Record<number, string> = {
  400: "BAD_REQUEST",
  401: "UNAUTHENTICATED",
  403: "FORBIDDEN",
  404: "NOT_FOUND",
  409: "CONFLICT",
  422: "VALIDATION_ERROR",
  503: "SERVICE_UNAVAILABLE",
};

@Controller("events/:eventId/invitations")
export class InvitationController {
  constructor(
    @Inject(SERVICE_ENV_TOKEN) private readonly env: ServiceEnv,
    @Inject(Invitations) private readonly invitations: Invitations,
  ) {}
  @Get()
  @Header("Cache-Control", "private, no-store")
  list(@Req() req: Request, @Param("eventId") event: string) {
    return this.handle(req, event, "list");
  }
  @Get(":id")
  @Header("Cache-Control", "private, no-store")
  detail(@Req() req: Request, @Param("eventId") event: string, @Param("id") id: string) {
    return this.handle(req, event, "detail", id);
  }
  @Post()
  @Header("Cache-Control", "private, no-store")
  create(@Req() req: Request, @Param("eventId") event: string) {
    return this.handle(req, event, "create");
  }
  @Patch(":id")
  @Header("Cache-Control", "private, no-store")
  edit(@Req() req: Request, @Param("eventId") event: string, @Param("id") id: string) {
    return this.handle(req, event, "edit", id);
  }
  @Post(":id/:action")
  @HttpCode(200)
  @Header("Cache-Control", "private, no-store")
  command(
    @Req() req: Request,
    @Param("eventId") event: string,
    @Param("id") id: string,
    @Param("action") action: string,
  ) {
    return this.handle(req, event, actions.safeParse(action).data ?? "invalid", id);
  }
  @Get(":id/rsvp")
  @Header("Cache-Control", "private, no-store")
  response(@Req() req: Request, @Param("eventId") event: string, @Param("id") id: string) {
    return this.handle(req, event, "response", id);
  }
  @Get(":id/rsvp/history")
  @Header("Cache-Control", "private, no-store")
  history(@Req() req: Request, @Param("eventId") event: string, @Param("id") id: string) {
    return this.handle(req, event, "history", id);
  }
  @Put(":id/rsvp")
  @Header("Cache-Control", "private, no-store")
  submit(@Req() req: Request, @Param("eventId") event: string, @Param("id") id: string) {
    return this.handle(req, event, "submit", id);
  }
  private async handle(
    req: Request,
    event: string,
    action:
      | "history"
      | "response"
      | "submit"
      | "list"
      | "detail"
      | "create"
      | "edit"
      | "invalid"
      | z.infer<typeof actions>,
    rawId?: string,
  ) {
    const correlationId = uuid.safeParse(req.headers["x-correlation-id"]).data ?? randomUUID();
    try {
      const {
        INTERNAL_SERVICE_TOKEN: token,
        USER_SERVICE_ORIGIN: userServiceOrigin,
        EVENT_SERVICE_ORIGIN: events,
        GUEST_SERVICE_ORIGIN: guests,
      } = this.env;
      if (!token || !userServiceOrigin || !events || !this.env.DATABASE_URL) throw new Failure(503);
      const actorId = uuid.safeParse(req.headers["x-actor-id"]).data;
      if (!actorId || !verifyInternalServiceBearer(req.headers.authorization, token))
        throw new Failure(401);
      const eventId = uuid.parse(event);
      const id = uuid.optional().parse(rawId);
      if (action === "invalid") throw new Failure(404);
      const perms = await fetchAuthoritativePermissions({
        userServiceOrigin,
        internalServiceToken: token,
        userId: actorId,
        eventId,
        correlationId,
      });
      const permission =
        action === "submit"
          ? "rsvp.write"
          : action === "response" || action === "history"
            ? "rsvp.read"
            : "invitations.manage";
      if (
        !perms?.isActive ||
        perms.userId !== actorId ||
        !perms.hasEventAccess ||
        !perms.eventPermissions.includes(permission)
      )
        throw new Failure(403);
      const read = async (origin: string | undefined, path: string) => {
        if (!origin) throw new Failure(503);
        const res = await fetch(new URL("/internal/events/" + eventId + path, origin), {
          headers: { authorization: "Bearer " + token, "x-correlation-id": correlationId },
          cache: "no-store",
          redirect: "error",
          signal: AbortSignal.timeout(2500),
        });
        if (res.status === 404) throw new Failure(404);
        if (!res.ok) throw new Failure(503);
        return (await res.json()).data as unknown;
      };
      const state = z
        .object({
          id: z.literal(eventId),
          status: z.enum(["DRAFT", "UPCOMING", "ACTIVE", "COMPLETED", "ARCHIVED", "CANCELLED"]),
        })
        .safeParse(await read(events, "/staff-state")).data;
      if (!state) throw new Failure(503);
      const validateGuest = async (guestId: string) => {
        const guest = z
          .object({
            id: z.literal(guestId),
            eventId: z.literal(eventId),
            archivedAt: z.string().nullable(),
          })
          .safeParse(await read(guests, "/guests/" + guestId)).data;
        if (!guest) throw new Failure(503);
        if (guest.archivedAt) throw new Failure(409);
      };
      if (action === "history" && id) {
        const { after } = z.strictObject({ after: uuid.optional() }).parse(req.query);
        return {
          ...(await responseHistory(this.invitations.db, eventId, id, after)),
          correlationId,
        };
      }
      if (action === "list") {
        const q = z
          .strictObject({
            guestId: uuid.optional(),
            after: uuid.optional(),
            rsvp: z.enum(["ALL", "PENDING", "ATTENDING", "NOT_ATTENDING", "MAYBE"]).optional(),
          })
          .parse(req.query);
        if (q.rsvp && !perms.eventPermissions.includes("rsvp.read")) throw new Failure(403);
        const page = await this.invitations.list(eventId, q.guestId, q.after, q.rsvp);
        if (!q.rsvp) return { ...page, correlationId };
        return {
          ...page,
          data: page.data.map((row) => ({ ...row, rsvp: attendance(row.rsvp) })),
          correlationId,
        };
      }
      z.strictObject({}).parse(req.query);
      if (action === "response" && id)
        return { data: await currentResponse(this.invitations.db, eventId, id), correlationId };
      if (action === "detail" && id)
        return { data: await this.invitations.one(eventId, id), correlationId };
      if (action === "detail" || ["ARCHIVED", "CANCELLED"].includes(state.status))
        throw new Failure(409);
      const key = uuid.parse(req.headers["idempotency-key"]);
      if (action === "submit" || action === "response" || action === "history") {
        if (!id || action !== "submit") throw new Failure(404);
        const data = await submitResponse(
          this.invitations.db,
          { eventId, actorId, correlationId },
          id,
          key,
          req.body,
          validateGuest,
        );
        return { data, correlationId };
      }
      const input =
        action === "create"
          ? z.strictObject({ guestId: uuid, expiresAt: expiry.optional() }).parse(req.body)
          : action === "edit"
            ? z.strictObject({ ...version, expiresAt: expiry }).parse(req.body)
            : action === "send" || action === "resend"
              ? z.strictObject({ ...version, channel: z.literal("EMAIL") }).parse(req.body)
              : z.strictObject(version).parse(req.body);
      const data = await this.invitations.execute(
        { eventId, actorId, correlationId },
        { id, key, action, ...input },
        validateGuest,
      );
      return { data, correlationId };
    } catch (error) {
      const status =
        error instanceof Failure ? error.status : error instanceof z.ZodError ? 400 : 503;
      throw new HttpException(
        {
          error: { code: codes[status], message: "Invitation request failed", fieldErrors: [] },
          correlationId,
        },
        status,
      );
    }
  }
}
