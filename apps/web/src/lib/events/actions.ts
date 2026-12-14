"use server";
import { randomUUID } from "node:crypto";
import { headers } from "next/headers";
import { z } from "zod";
import { WgmsApiError } from "@wgms/api-client";
import { accountGateway } from "@/lib/account/gateway";
import { assertSameOriginMutation, CsrfOriginError } from "@/lib/auth/security";
import { getVerifiedBffSession } from "@/lib/auth/bff-session";
import { parseWebServerEnv } from "@/lib/env";
import { fields, statuses, toInstant } from "./model";

const revision = { id: z.uuid(), version: z.int().positive() };
const commands = z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.literal("create"), key: z.uuid(), values: fields }),
  z.strictObject({ kind: z.literal("edit"), ...revision, values: fields }),
  z.strictObject({
    kind: z.literal("transition"),
    ...revision,
    toStatus: z.enum(statuses),
    reason: z.string().trim().optional(),
  }),
]);
export async function saveEvent(input: unknown): Promise<{ id: string } | { error: string }> {
  try {
    assertSameOriginMutation(
      { method: "POST", headers: new Headers(await headers()) },
      parseWebServerEnv(),
    );
    const session = await getVerifiedBffSession();
    if (session.status !== "authenticated")
      return {
        error:
          session.status === "unavailable"
            ? "Session verification unavailable. Try again."
            : "Sign in again to continue.",
      };
    const action = commands.parse(input);
    const gateway = accountGateway(session.accessToken);
    const base = "/api/v1/events";
    const correlationId = randomUUID();
    if (action.kind === "transition") {
      await gateway.request(base + "/" + action.id + "/transitions", {
        method: "POST",
        correlationId,
        body: JSON.stringify({
          expectedVersion: action.version,
          toStatus: action.toStatus,
          reason: action.reason || undefined,
        }),
      });
      return { id: action.id };
    }
    const { local, timezone, title, coupleNames, venue, contact, location, description } =
      action.values;
    const startsAt = toInstant(local, timezone);
    if (!startsAt)
      return { error: "Check the time zone and choose a valid, unambiguous local time." };
    const creating = action.kind === "create";
    if (creating && !session.platformPermissions.includes("events.create"))
      return { error: "You cannot create weddings." };
    const empty = creating ? undefined : null;
    const body = JSON.stringify({
      title,
      coupleNames,
      startsAt,
      timezone,
      venue: venue || empty,
      contact: contact || empty,
      location: location || empty,
      description: description || empty,
      expectedVersion: creating ? undefined : action.version,
    });
    if (!creating) {
      await gateway.request(base + "/" + action.id, { method: "PATCH", correlationId, body });
      return { id: action.id };
    }
    const result = await gateway.request<{ data: { eventId: string } }>(base, {
      method: "POST",
      correlationId,
      idempotencyKey: action.key,
      body,
    });
    return { id: z.uuid().parse(result.data.eventId) };
  } catch (error) {
    if (error instanceof CsrfOriginError) return { error: "Reload the page to verify this form." };
    if (error instanceof z.ZodError) return { error: "Check the wedding details and try again." };
    if (error instanceof WgmsApiError) {
      if (error.status === 403 || error.status === 404)
        return { error: "This wedding or action is unavailable for your account." };
      if (error.status === 409)
        return {
          error:
            "The wedding changed or this action is blocked. Reload and review before trying again.",
        };
      if (error.status === 400 || error.status === 422)
        return { error: "Check the required details, time zone and date." };
    }
    return {
      error: "Could not confirm the change. Check your connection and retry with the same details.",
    };
  }
}
