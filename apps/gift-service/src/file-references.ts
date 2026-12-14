import { ServiceUnavailableException, UnprocessableEntityException } from "@nestjs/common";
import { FILE_AND_RETENTION_POLICY } from "@wgms/contracts";
import { z } from "zod";
import type { ServiceEnv } from "./config/env.js";

type FileScope = {
  eventId: string;
  actorId: string;
  idempotencyKey: string;
  correlationId: string;
};
export type FileReferences = (scope: FileScope, fileIds: readonly string[]) => Promise<void>;

// File owns scanning, private storage, and binding the upload intent to a submission key.
// Gift accepts only safe metadata and never handles object paths or download URLs.
const metadata = z.strictObject({
  eventId: z.uuid(),
  actorId: z.uuid(),
  submissionKey: z.uuid(),
  fileId: z.uuid(),
  ownerType: z.literal("GIFT"),
  status: z.literal("READY"),
  mimeType: z.enum(FILE_AND_RETENTION_POLICY.allowedMimeTypes),
  sizeBytes: z.int().positive().max(FILE_AND_RETENTION_POLICY.maxUploadBytes),
  expiresAt: z.iso.datetime(),
});
export function fileReferences(env: ServiceEnv): FileReferences {
  return async ({ eventId, actorId, idempotencyKey, correlationId }, fileIds) => {
    const { FILE_SERVICE_ORIGIN: origin, INTERNAL_SERVICE_TOKEN: token } = env;
    if (!origin || !token)
      throw new ServiceUnavailableException("Attachment verification unavailable");
    let response: Response;
    try {
      response = await fetch(
        new URL("/internal/events/" + eventId + "/gift-files/validate", origin),
        {
          method: "POST",
          headers: {
            authorization: "Bearer " + token,
            "content-type": "application/json",
            "x-correlation-id": correlationId,
          },
          body: JSON.stringify({ actorId, submissionKey: idempotencyKey, fileIds }),
          redirect: "error",
          cache: "no-store",
          signal: AbortSignal.timeout(2000),
        },
      );
    } catch {
      throw new ServiceUnavailableException();
    }
    const invalid = () => new UnprocessableEntityException("Invalid gift attachment");
    if ([403, 404, 410, 422].includes(response.status)) throw invalid();
    if (response.status !== 200) throw new ServiceUnavailableException();
    const parsed = z
      .object({ data: z.array(metadata).max(10) })
      .safeParse(await response.json().catch(() => null));
    if (!parsed.success) throw invalid();
    const pending = new Set(fileIds);
    for (const file of parsed.data.data) {
      if (
        !pending.delete(file.fileId) ||
        file.eventId !== eventId ||
        file.actorId !== actorId ||
        file.submissionKey !== idempotencyKey ||
        Date.parse(file.expiresAt) <= Date.now()
      )
        throw invalid();
    }
    if (pending.size) throw invalid();
  };
}
