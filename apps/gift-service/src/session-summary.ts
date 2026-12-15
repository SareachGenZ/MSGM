import {
  BadRequestException,
  ForbiddenException,
  NotFoundException,
  ServiceUnavailableException,
} from "@nestjs/common";
import {
  CURRENCY_POLICY,
  type CurrencyCode,
  type GiftStatus,
  type GiftType,
} from "@wgms/contracts";
import { z } from "zod";
import type { PrismaClient, Prisma } from "../generated/prisma/index.js";
import type { ServiceEnv } from "./config/env.js";
import { giftAccess } from "./submission-access.js";

type Row = {
  status: GiftStatus;
  type: GiftType;
  currency: CurrencyCode | null;
  count: number;
  amount: Prisma.Decimal | null;
};
export async function sessionSummary(
  db: PrismaClient,
  env: ServiceEnv,
  eventId: string,
  sessionId: string,
  actorId: string,
  correlationId: string,
) {
  if (!z.uuid().safeParse(sessionId).success) throw new BadRequestException();
  const access = await giftAccess(env, actorId, eventId, correlationId, "gifts.read");
  if (!access || !env.INTERNAL_SERVICE_TOKEN) throw new ForbiddenException();
  // Collection checks collection.manage and event ownership even for empty sessions.
  const response = await fetch(
    new URL("/events/" + eventId + "/collection-sessions/" + sessionId, access.collection),
    {
      headers: {
        authorization: "Bearer " + env.INTERNAL_SERVICE_TOKEN,
        "x-actor-id": actorId,
        "x-correlation-id": correlationId,
      },
      cache: "no-store",
      redirect: "error",
      signal: AbortSignal.timeout(2000),
    },
  );
  if (response.status === 403) throw new ForbiddenException();
  if (response.status === 404) throw new NotFoundException();
  if (!response.ok) throw new ServiceUnavailableException();
  z.object({ data: z.object({ eventId: z.literal(eventId), id: z.literal(sessionId) }) }).parse(
    await response.json(),
  );
  // One PostgreSQL snapshot. Never aggregate history or physical estimates.
  const rows = await db.$queryRaw<Row[]>`
    SELECT g.status, g.type, r.currency, count(*)::int AS count, sum(r.amount) AS amount
    FROM "Gift" g
    JOIN LATERAL (
      SELECT v.currency, v.amount FROM "GiftRevision" v
      WHERE v."giftId" = g.id AND v."eventId" = g."eventId"
        AND (g.status <> 'VERIFIED' OR v.id = g."effectiveRevisionId")
      ORDER BY v."revisionNo" DESC LIMIT 1
    ) r ON true
    WHERE g."eventId" = ${eventId}::uuid AND g."sessionId" = ${sessionId}::uuid
    GROUP BY g.status, g.type, r.currency ORDER BY g.status, g.type, r.currency
  `;
  return {
    data: {
      eventId,
      sessionId,
      rows: rows.map(({ amount, currency, ...row }) => ({
        ...row,
        currency,
        amount: amount && currency ? amount.toFixed(CURRENCY_POLICY[currency].decimals) : null,
      })),
    },
    correlationId,
  };
}
