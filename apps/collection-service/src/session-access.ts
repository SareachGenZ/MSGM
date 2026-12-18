import {
  ForbiddenException,
  NotFoundException,
  ServiceUnavailableException,
  ConflictException,
} from "@nestjs/common";
import { fetchAuthoritativePermissions } from "@wgms/authz";
import { EVENT_STATUSES } from "@wgms/contracts";
import { z } from "zod";
import type { ServiceEnv } from "./config/env.js";

export type Scope = { eventId: string; actorId: string; correlationId: string };
export type Action = "CREATE" | "OPEN" | "CLOSE" | "REOPEN" | "ASSIGN" | "REVOKE" | "REVIEW";

export async function authorize(
  env: ServiceEnv,
  scope: Scope,
  permission: "collection.manage" | "collection.assign" | "gifts.verify",
  action?: Action,
  collectorId?: string,
) {
  const {
    USER_SERVICE_ORIGIN: userServiceOrigin,
    EVENT_SERVICE_ORIGIN: events,
    INTERNAL_SERVICE_TOKEN: internalServiceToken,
  } = env;
  if (!env.DATABASE_URL || !userServiceOrigin || !events || !internalServiceToken)
    throw new ServiceUnavailableException();
  const { eventId, actorId, correlationId } = scope;
  const requirePermission = async (userId: string, code: string) => {
    const current = await fetchAuthoritativePermissions({
      userServiceOrigin,
      internalServiceToken,
      userId,
      eventId,
      correlationId,
    });
    if (
      !current?.isActive ||
      current.userId !== userId ||
      !current.hasEventAccess ||
      !current.eventPermissions.includes(code)
    )
      throw new ForbiddenException();
    return current.eventPermissions;
  };
  const permissions = await requirePermission(actorId, permission);
  if (collectorId) await requirePermission(collectorId, "gifts.submit");
  const response = await fetch(new URL("/internal/events/" + eventId + "/staff-state", events), {
    headers: { authorization: "Bearer " + internalServiceToken, "x-correlation-id": correlationId },
    redirect: "error",
    cache: "no-store",
    signal: AbortSignal.timeout(2000),
  });
  if (response.status === 404) throw new NotFoundException();
  if (response.status !== 200) throw new ServiceUnavailableException();
  const parsed = z
    .object({
      data: z.object({ id: z.literal(eventId.toLowerCase()), status: z.enum(EVENT_STATUSES) }),
    })
    .safeParse(await response.json());
  if (!parsed.success) throw new ServiceUnavailableException();
  const { data } = parsed.data;
  if (!action)
    return {
      canAssign: permissions.includes("collection.assign"),
      canSummarize: permissions.includes("gifts.read"),
    };
  if (data.status === "ARCHIVED" || data.status === "CANCELLED")
    throw new ConflictException("Event is read-only");
  if ((action === "OPEN" || action === "REOPEN") && data.status !== "ACTIVE")
    throw new ConflictException("Collection requires an active event");
  return undefined;
}
