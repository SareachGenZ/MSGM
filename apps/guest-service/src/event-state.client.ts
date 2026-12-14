import {
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
  ServiceUnavailableException,
} from "@nestjs/common";
import { z } from "zod";
import { SERVICE_ENV_TOKEN, type ServiceEnv } from "./config/env.js";

const eventStateSchema = z.object({
  data: z.object({
    id: z.uuid(),
    status: z.enum(["DRAFT", "UPCOMING", "ACTIVE", "COMPLETED", "ARCHIVED", "CANCELLED"]),
  }),
});

/**
 * Verifies authoritative event existence and read-only status from event-service.
 */
@Injectable()
export class EventStateClient {
  constructor(@Inject(SERVICE_ENV_TOKEN) private readonly env: ServiceEnv) {}

  async check(eventId: string, write: boolean, correlationId: string): Promise<void> {
    const { EVENT_SERVICE_ORIGIN: origin, INTERNAL_SERVICE_TOKEN: token } = this.env;
    if (!origin || !token) {
      throw new ServiceUnavailableException("Event state verification unavailable");
    }

    const url = new URL(`/internal/events/${encodeURIComponent(eventId)}/staff-state`, origin);
    let response: Response;
    try {
      response = await fetch(url, {
        headers: {
          authorization: `Bearer ${token}`,
          "x-correlation-id": correlationId,
        },
        redirect: "error",
        signal: AbortSignal.timeout(2000),
      });
    } catch {
      throw new ServiceUnavailableException("Event state verification unavailable");
    }

    if (response.status === 404) {
      throw new NotFoundException("Event not found");
    }
    if (!response.ok) {
      throw new ServiceUnavailableException("Event state verification unavailable");
    }

    let payload: unknown;
    try {
      payload = await response.json();
    } catch {
      throw new ServiceUnavailableException("Event state verification unavailable");
    }
    const parsed = eventStateSchema.safeParse(payload);
    if (!parsed.success || parsed.data.data.id !== eventId.toLowerCase()) {
      throw new ServiceUnavailableException("Event state verification unavailable");
    }

    if (
      write &&
      (parsed.data.data.status === "ARCHIVED" || parsed.data.data.status === "CANCELLED")
    ) {
      throw new ConflictException("Event is read-only");
    }
  }
}
