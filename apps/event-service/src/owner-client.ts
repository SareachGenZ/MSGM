import { ForbiddenException, ServiceUnavailableException } from "@nestjs/common";
import { z } from "zod";

export interface OwnerAuthority {
  authorize(ownerId: string, correlationId: string): Promise<void>;
  assign(eventId: string, ownerId: string, correlationId: string): Promise<string>;
}

const permissions = z.object({
  userId: z.uuid(),
  isActive: z.boolean(),
  platformPermissions: z.array(z.string()),
});
const assignment = z.object({
  id: z.uuid(),
  eventId: z.uuid(),
  userId: z.uuid(),
  roleName: z.literal("OWNER"),
  status: z.literal("ACTIVE"),
  revokedAt: z.null(),
});

// The origin and token come from trusted service configuration, never from a request.
export class UserOwnerClient implements OwnerAuthority {
  constructor(
    private readonly origin: string,
    private readonly token: string,
  ) {
    const url = new URL(origin);
    if (!["http:", "https:"].includes(url.protocol) || url.origin !== origin || token.length < 32)
      throw new Error("Invalid internal User service configuration");
  }

  private async call<T>(
    path: string,
    correlationId: string,
    schema: z.ZodType<T>,
    body?: object,
  ): Promise<T> {
    try {
      const response = await fetch(this.origin + path, {
        method: body ? "POST" : "GET",
        redirect: "error",
        signal: AbortSignal.timeout(5000),
        headers: {
          authorization: "Bearer " + this.token,
          "x-correlation-id": correlationId,
          "content-type": "application/json",
        },
        body: body ? JSON.stringify(body) : undefined,
      });
      if (!response.ok) throw new Error();
      return z
        .object({ correlationId: z.literal(correlationId), data: schema })
        .parse(await response.json()).data;
    } catch {
      throw new ServiceUnavailableException("Owner verification unavailable");
    }
  }

  async readableEvents(userId: string, correlationId: string, after?: string) {
    return this.call(
      "/internal/users/" + userId + "/readable-events" + (after ? "?after=" + after : ""),
      correlationId,
      z.object({
        userId: z.literal(userId),
        ids: z.array(z.uuid()).max(100),
        hasMore: z.boolean(),
      }),
    );
  }
  async authorize(ownerId: string, correlationId: string) {
    const snapshot = await this.call(
      "/internal/users/" + ownerId + "/permissions",
      correlationId,
      permissions,
    );
    if (
      snapshot.userId !== ownerId ||
      !snapshot.isActive ||
      !snapshot.platformPermissions.includes("events.create")
    )
      throw new ForbiddenException("Event creation denied");
  }

  async assign(eventId: string, ownerId: string, correlationId: string) {
    const result = await this.call(
      "/internal/events/" + eventId + "/owner-assignment",
      correlationId,
      assignment,
      { ownerUserId: ownerId, actorUserId: ownerId },
    );
    if (result.eventId !== eventId || result.userId !== ownerId)
      throw new ServiceUnavailableException("Owner assignment mismatch");
    return result.id;
  }
}
