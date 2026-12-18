import { randomUUID } from "node:crypto";
import {
  Controller,
  Get,
  Post,
  Patch,
  Header,
  HttpCode,
  HttpException,
  Inject,
  Param,
  Req,
} from "@nestjs/common";
import { fetchAuthoritativePermissions, verifyInternalServiceBearer } from "@wgms/authz";
import { z } from "zod";
import { SERVICE_ENV_TOKEN, type ServiceEnv } from "./config/env.js";
import { Inbox, InboxError, page, preference } from "./inbox.js";

type Request = { headers: Record<string, string | undefined>; body: unknown; query: unknown };
const uuid = z.uuid().toLowerCase();
const codes: Record<number, string> = {
  400: "BAD_REQUEST",
  401: "UNAUTHENTICATED",
  404: "NOT_FOUND",
  409: "CONFLICT",
  422: "VALIDATION_ERROR",
  503: "SERVICE_UNAVAILABLE",
};

@Controller()
export class InboxController {
  constructor(
    @Inject(SERVICE_ENV_TOKEN) private readonly env: ServiceEnv,
    @Inject(Inbox) private readonly inbox: Inbox,
  ) {}

  @Get("notifications")
  @Header("Cache-Control", "private, no-store")
  list(@Req() req: Request) {
    return this.run(req, "list");
  }
  @Post("notifications/read-all")
  @HttpCode(200)
  @Header("Cache-Control", "private, no-store")
  all(@Req() req: Request) {
    return this.run(req, "all");
  }
  @Post("notifications/:id/read")
  @HttpCode(200)
  @Header("Cache-Control", "private, no-store")
  read(@Req() req: Request, @Param("id") id: string) {
    return this.run(req, "read", id);
  }
  @Get("me/notification-preferences")
  @Header("Cache-Control", "private, no-store")
  settings(@Req() req: Request) {
    return this.run(req, "settings");
  }
  @Patch("me/notification-preferences")
  @Header("Cache-Control", "private, no-store")
  update(@Req() req: Request) {
    return this.run(req, "preference");
  }

  private async run(
    req: Request,
    action: "list" | "settings" | "preference" | "all" | "read",
    rawId?: string,
  ) {
    const correlationId = uuid.safeParse(req.headers["x-correlation-id"]).data ?? randomUUID();
    try {
      const {
        INTERNAL_SERVICE_TOKEN: internalServiceToken,
        USER_SERVICE_ORIGIN: userServiceOrigin,
      } = this.env;
      if (!internalServiceToken || !userServiceOrigin || !this.env.DATABASE_URL)
        throw new InboxError(503);
      const userId = uuid.safeParse(req.headers["x-actor-id"]).data;
      if (!userId || !verifyInternalServiceBearer(req.headers.authorization, internalServiceToken))
        throw new InboxError(401);
      const access = async (eventId?: string) => {
        const snapshot = await fetchAuthoritativePermissions({
          userId,
          eventId,
          internalServiceToken,
          userServiceOrigin,
          correlationId,
        });
        if (!snapshot?.isActive || snapshot.userId !== userId) throw new InboxError(401);
        return snapshot.hasEventAccess ? snapshot.eventPermissions : [];
      };
      await access();
      if (action === "list")
        return { ...(await this.inbox.list(userId, access, page.parse(req.query))), correlationId };
      z.strictObject({}).parse(req.query);
      if (action === "settings") return { data: await this.inbox.settings(userId), correlationId };
      const key = uuid.parse(req.headers["idempotency-key"]);
      if (action === "preference") {
        const input = preference.safeParse(req.body).data;
        if (!input) throw new InboxError(422);
        return {
          data: await this.inbox.change(userId, key, { action, input }, access),
          correlationId,
        };
      }
      z.strictObject({}).optional().parse(req.body);
      const command = action === "read" ? { action, id: uuid.parse(rawId) } : { action };
      return { data: await this.inbox.change(userId, key, command, access), correlationId };
    } catch (error) {
      const status =
        error instanceof InboxError ? error.status : error instanceof z.ZodError ? 400 : 503;
      throw new HttpException(
        {
          error: { code: codes[status], message: "Notification request failed", fieldErrors: [] },
          correlationId,
        },
        status,
      );
    }
  }
}
