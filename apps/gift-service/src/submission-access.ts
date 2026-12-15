import { ServiceUnavailableException } from "@nestjs/common";
import { fetchAuthoritativePermissions } from "@wgms/authz";
import { CURRENCY_CODES, EVENT_STATUSES } from "@wgms/contracts";
import { z } from "zod";
import type { ServiceEnv } from "./config/env.js";
import type { CheckSubmissionAccess } from "./submission.js";

const eventSchema = z.object({
  eventId: z.uuid(),
  status: z.enum(EVENT_STATUSES),
  allowedCurrencies: z
    .array(z.enum(CURRENCY_CODES))
    .min(1)
    .max(CURRENCY_CODES.length)
    .refine((codes) => new Set(codes).size === codes.length),
});
const guestSchema = z.object({
  id: z.uuid(),
  eventId: z.uuid(),
  archivedAt: z.iso.datetime().nullable(),
});
const admissionSchema = z.strictObject({
  eventId: z.uuid(),
  sessionId: z.uuid(),
  actorId: z.uuid(),
  admitted: z.boolean(),
});

export async function giftAccess(
  env: ServiceEnv,
  actorId: string,
  eventId: string,
  correlationId: string,
  permission:
    | "gifts.read"
    | "gifts.history"
    | "reports.read"
    | "gifts.submit"
    | "gifts.verify"
    | "gifts.correct.request"
    | "gifts.correct.approve",
) {
  const {
    INTERNAL_SERVICE_TOKEN: token,
    USER_SERVICE_ORIGIN: userServiceOrigin,
    EVENT_SERVICE_ORIGIN: events,
    GUEST_SERVICE_ORIGIN: guests,
    COLLECTION_SERVICE_ORIGIN: collection,
  } = env;
  if (!env.DATABASE_URL || !token || !userServiceOrigin || !events || !guests || !collection) {
    throw new ServiceUnavailableException("Gift admission is not configured");
  }
  const read = async <T>(origin: string, path: string, schema: z.ZodType<T>) => {
    const url = new URL("/internal/events/" + eventId + path, origin);
    const response = await fetch(url, {
      headers: { authorization: "Bearer " + token, "x-correlation-id": correlationId },
      redirect: "error",
      cache: "no-store",
      signal: AbortSignal.timeout(2000),
    });
    if (response.status === 404) return null;
    if (response.status !== 200) throw new ServiceUnavailableException();
    return z.object({ data: schema }).parse(await response.json()).data;
  };
  try {
    const permissions = await fetchAuthoritativePermissions({
      userServiceOrigin,
      internalServiceToken: token,
      userId: actorId,
      eventId,
      correlationId,
    });
    const canReadHistory =
      !!permissions?.eventRoles?.some((role) => role === "OWNER" || role === "EVENT_ADMIN") &&
      permissions.eventPermissions.includes("gifts.history");
    if (
      !permissions?.isActive ||
      permissions.userId !== actorId ||
      !permissions.hasEventAccess ||
      (permission === "gifts.history" && !canReadHistory) ||
      !permissions.eventPermissions.includes(permission)
    )
      return null;
    return {
      readEvent: () => read(events, "/gift-state", eventSchema),
      read,
      collection,
      guests,
      canSubmit: permissions.eventPermissions.includes("gifts.submit"),
      canReadHistory,
      canRequest: permissions.eventPermissions.includes("gifts.correct.request"),
      canReview: permissions.eventPermissions.includes("gifts.correct.approve"),
      canAttach: permissions.eventPermissions.includes("files.upload"),
    };
  } catch {
    throw new ServiceUnavailableException("Gift admission unavailable");
  }
}

export function submissionAccess(env: ServiceEnv): CheckSubmissionAccess {
  return async (scope, correlationId) => {
    const { actorId, eventId, guestId, sessionId } = scope;
    const access = await giftAccess(env, actorId, eventId, correlationId, "gifts.submit");
    if (!access) return null;
    const { read, collection, guests } = access;
    try {
      const [event, guest, grant] = await Promise.all([
        access.readEvent(),
        read(guests, "/guests/" + guestId, guestSchema),
        read(collection, "/sessions/" + sessionId + "/collectors/" + actorId, admissionSchema),
      ]);
      if (
        event?.eventId !== eventId ||
        event.status !== "ACTIVE" ||
        guest?.eventId !== eventId ||
        guest.id !== guestId ||
        guest.archivedAt !== null ||
        !grant?.admitted ||
        grant.eventId !== eventId ||
        grant.sessionId !== sessionId ||
        grant.actorId !== actorId
      )
        return null;
      return { ...scope, allowedCurrencies: event.allowedCurrencies, canAttach: access.canAttach };
    } catch {
      throw new ServiceUnavailableException("Gift admission unavailable");
    }
  };
}
