import { randomUUID } from "node:crypto";
import {
  BadRequestException,
  Controller,
  Delete,
  Get,
  Header,
  HttpCode,
  Inject,
  Patch,
  Post,
  Put,
  Req,
} from "@nestjs/common";
import { z } from "zod";
import { SERVICE_ENV_TOKEN, type ServiceEnv } from "./config/env.js";
import { EventStateClient } from "./event-state.client.js";
import { authorizeGuestEventRequest, mapGuestHttpError } from "./guest-auth.js";
import { GuestTaxonomyService } from "./guest-taxonomy.service.js";

interface TaxonomyRequest {
  params: { eventId: string; id?: string; guestId?: string };
  headers: Record<string, string | undefined>;
  query: Record<string, unknown>;
  body: unknown;
}

/**
 * Event-scoped guest categories and groups endpoints (`groups.manage`).
 */
@Controller("events/:eventId")
export class GuestTaxonomyController {
  constructor(
    @Inject(SERVICE_ENV_TOKEN) private readonly env: ServiceEnv,
    @Inject(GuestTaxonomyService) private readonly taxonomy: GuestTaxonomyService,
    @Inject(EventStateClient) private readonly eventState: EventStateClient,
  ) {}

  @Get("guest-categories")
  @Header("Cache-Control", "private, no-store")
  listCategories(@Req() req: TaxonomyRequest) {
    return this.execute(req, false, true, () =>
      this.taxonomy.listCategories(req.params.eventId, req.query),
    );
  }

  @Post("guest-categories")
  @Header("Cache-Control", "private, no-store")
  createCategory(@Req() req: TaxonomyRequest) {
    return this.execute(req, true, false, (actorId, correlationId) =>
      this.taxonomy.createCategory(req.params.eventId, req.body, actorId, correlationId),
    );
  }

  @Patch("guest-categories/:id")
  @Header("Cache-Control", "private, no-store")
  updateCategory(@Req() req: TaxonomyRequest) {
    return this.execute(req, true, false, (actorId, correlationId) =>
      this.taxonomy.updateCategory(
        req.params.eventId,
        this.requireUuid(req.params.id, "category"),
        req.body,
        actorId,
        correlationId,
      ),
    );
  }

  @Delete("guest-categories/:id")
  @HttpCode(200)
  @Header("Cache-Control", "private, no-store")
  deleteCategory(@Req() req: TaxonomyRequest) {
    return this.execute(req, true, false, (actorId, correlationId) =>
      this.taxonomy.deleteCategory(
        req.params.eventId,
        this.requireUuid(req.params.id, "category"),
        req.body,
        actorId,
        correlationId,
      ),
    );
  }

  @Get("guest-groups")
  @Header("Cache-Control", "private, no-store")
  listGroups(@Req() req: TaxonomyRequest) {
    return this.execute(req, false, true, () =>
      this.taxonomy.listGroups(req.params.eventId, req.query),
    );
  }

  @Post("guest-groups")
  @Header("Cache-Control", "private, no-store")
  createGroup(@Req() req: TaxonomyRequest) {
    return this.execute(req, true, false, (actorId, correlationId) =>
      this.taxonomy.createGroup(req.params.eventId, req.body, actorId, correlationId),
    );
  }

  @Patch("guest-groups/:id")
  @Header("Cache-Control", "private, no-store")
  updateGroup(@Req() req: TaxonomyRequest) {
    return this.execute(req, true, false, (actorId, correlationId) =>
      this.taxonomy.updateGroup(
        req.params.eventId,
        this.requireUuid(req.params.id, "group"),
        req.body,
        actorId,
        correlationId,
      ),
    );
  }

  @Delete("guest-groups/:id")
  @HttpCode(200)
  @Header("Cache-Control", "private, no-store")
  deleteGroup(@Req() req: TaxonomyRequest) {
    return this.execute(req, true, false, (actorId, correlationId) =>
      this.taxonomy.deleteGroup(
        req.params.eventId,
        this.requireUuid(req.params.id, "group"),
        req.body,
        actorId,
        correlationId,
      ),
    );
  }

  @Get("guest-groups/:id/members")
  @Header("Cache-Control", "private, no-store")
  listGroupMembers(@Req() req: TaxonomyRequest) {
    return this.execute(req, false, false, () =>
      this.taxonomy.listGroupMembers(req.params.eventId, this.requireUuid(req.params.id, "group")),
    );
  }

  @Put("guest-groups/:id/members/:guestId")
  @Header("Cache-Control", "private, no-store")
  addGroupMember(@Req() req: TaxonomyRequest) {
    return this.execute(req, true, false, (actorId, correlationId) =>
      this.taxonomy.addGroupMember(
        req.params.eventId,
        this.requireUuid(req.params.id, "group"),
        this.requireUuid(req.params.guestId, "guest"),
        actorId,
        correlationId,
      ),
    );
  }

  @Delete("guest-groups/:id/members/:guestId")
  @HttpCode(200)
  @Header("Cache-Control", "private, no-store")
  removeGroupMember(@Req() req: TaxonomyRequest) {
    return this.execute(req, true, false, (actorId, correlationId) =>
      this.taxonomy.removeGroupMember(
        req.params.eventId,
        this.requireUuid(req.params.id, "group"),
        this.requireUuid(req.params.guestId, "guest"),
        actorId,
        correlationId,
      ),
    );
  }

  private requireUuid(value: string | undefined, label: string): string {
    if (!value || !z.uuid().safeParse(value).success) {
      throw new BadRequestException(`Invalid ${label} ID`);
    }
    return value;
  }

  private async execute(
    req: TaxonomyRequest,
    isWrite: boolean,
    allowQuery: boolean,
    fn: (actorId: string, correlationId: string) => Promise<unknown>,
  ) {
    let correlationId = "";
    try {
      const ctx = await authorizeGuestEventRequest({
        env: this.env,
        eventState: this.eventState,
        req,
        eventId: req.params.eventId,
        requiredPermission: "groups.manage",
        isWrite,
        allowQuery,
      });
      correlationId = ctx.correlationId;
      const result = await fn(ctx.actorId, ctx.correlationId);
      if (result && typeof result === "object" && "data" in result) {
        return { ...(result as Record<string, unknown>), correlationId };
      }
      return { data: result, correlationId };
    } catch (error) {
      throw mapGuestHttpError(
        error,
        correlationId || (z.uuid().safeParse(req.headers["x-correlation-id"]).data ?? randomUUID()),
      );
    }
  }
}
