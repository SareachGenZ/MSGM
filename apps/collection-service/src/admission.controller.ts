import {
  Controller,
  Get,
  Header,
  Headers,
  Inject,
  NotFoundException,
  Param,
  ServiceUnavailableException,
} from "@nestjs/common";
import { verifyInternalServiceBearer } from "@wgms/authz";
import { z } from "zod";
import { PrismaClient } from "../generated/prisma/index.js";
import { SERVICE_ENV_TOKEN, type ServiceEnv } from "./config/env.js";

export class CollectionDatabase extends PrismaClient {
  async onModuleDestroy() {
    await this.$disconnect();
  }
}

@Controller("internal/events/:eventId/sessions")
export class AdmissionController {
  constructor(
    @Inject(SERVICE_ENV_TOKEN) private readonly env: ServiceEnv,
    @Inject(CollectionDatabase) private readonly db: CollectionDatabase,
  ) {}

  @Get("assigned/:actorId")
  @Header("Cache-Control", "no-store")
  async assigned(
    @Param("eventId") eventId: string,
    @Param("actorId") actorId: string,
    @Headers("authorization") bearer?: string,
  ) {
    if (
      !verifyInternalServiceBearer(bearer, this.env.INTERNAL_SERVICE_TOKEN) ||
      ![eventId, actorId].every((id) => z.uuid().safeParse(id).success)
    )
      throw new NotFoundException();
    if (!this.env.DATABASE_URL) throw new ServiceUnavailableException();
    const sessions = await this.db.collectionSession.findMany({
      where: {
        eventId,
        status: "OPEN",
        openedAt: { lte: new Date() },
        closedAt: null,
        assignments: { some: { eventId, userId: actorId, status: "ACTIVE" } },
      },
      orderBy: [{ name: "asc" }, { id: "asc" }],
      select: { id: true, name: true },
    });
    return { data: { eventId, actorId, sessions } };
  }

  @Get(":sessionId/collectors/:actorId")
  @Header("Cache-Control", "no-store")
  async check(
    @Param("eventId") eventId: string,
    @Param("sessionId") sessionId: string,
    @Param("actorId") actorId: string,
    @Headers("authorization") bearer?: string,
  ) {
    if (
      !verifyInternalServiceBearer(bearer, this.env.INTERNAL_SERVICE_TOKEN) ||
      ![eventId, sessionId, actorId].every((id) => z.uuid().safeParse(id).success)
    )
      throw new NotFoundException();
    if (!this.env.DATABASE_URL) throw new ServiceUnavailableException();
    // One statement observes assignment and session state in the same snapshot.
    const grant = await this.db.collectorAssignment
      .findFirst({
        where: {
          eventId,
          sessionId,
          userId: actorId,
          status: "ACTIVE",
          session: { eventId, status: "OPEN", openedAt: { lte: new Date() }, closedAt: null },
        },
        select: { eventId: true, sessionId: true, userId: true },
      })
      .catch(() => {
        throw new ServiceUnavailableException();
      });
    if (!grant) throw new NotFoundException();
    return {
      data: {
        eventId: grant.eventId,
        sessionId: grant.sessionId,
        actorId: grant.userId,
        admitted: true,
      },
    };
  }
}
