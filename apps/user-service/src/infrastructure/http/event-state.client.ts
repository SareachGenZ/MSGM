import { Inject, Injectable } from "@nestjs/common";
import { z } from "zod";
import { SERVICE_ENV_TOKEN, type ServiceEnv } from "../../config/env.js";
import { AssignmentNotFoundError, EventReadOnlyError } from "../../domain/rbac/rbac.entity.js";

const state = z.object({
  data: z.object({
    id: z.uuid(),
    status: z.enum(["DRAFT", "UPCOMING", "ACTIVE", "COMPLETED", "ARCHIVED", "CANCELLED"]),
  }),
});

@Injectable()
export class EventStateClient {
  constructor(@Inject(SERVICE_ENV_TOKEN) private readonly env: ServiceEnv) {}
  async check(eventId: string, write: boolean, correlationId: string) {
    const { EVENT_SERVICE_ORIGIN: origin, INTERNAL_SERVICE_TOKEN: token } = this.env;
    if (!origin || !token) throw new Error("Event service unavailable");
    const url = new URL("/internal/events/" + encodeURIComponent(eventId) + "/staff-state", origin);
    const response = await fetch(url, {
      headers: { authorization: "Bearer " + token, "x-correlation-id": correlationId },
      redirect: "error",
      signal: AbortSignal.timeout(2000),
    });
    if (response.status === 404) throw new AssignmentNotFoundError();
    if (!response.ok) throw new Error("Event service unavailable");
    const { data } = state.parse(await response.json());
    if (data.id !== eventId.toLowerCase()) throw new Error("Event scope mismatch");
    if (write && (data.status === "ARCHIVED" || data.status === "CANCELLED"))
      throw new EventReadOnlyError();
  }
}
