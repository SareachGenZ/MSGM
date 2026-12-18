import { EVENT_SCHEMA_VERSION } from "@wgms/contracts";
import { replayDeadLetter } from "@wgms/observability";
import { z } from "zod";
import { parseServiceEnv } from "./config/env.js";
import {
  incomingAuditEnvelopeSchema,
  normalizeIncomingAuditEnvelope,
} from "./domain/audit/audit-entry.entity.js";

// Operator entry point only. No HTTP handler, bulk replay, or arbitrary destination.
async function main() {
  const { BROKER_URL, AUDIT_SERVICE_QUEUE } = parseServiceEnv();
  const id = z.uuid().parse(process.argv[2]);
  if (!BROKER_URL || process.argv.length !== 3) throw new Error("Invalid replay configuration");
  await replayDeadLetter(BROKER_URL, AUDIT_SERVICE_QUEUE, id, (body) => {
    const event = incomingAuditEnvelopeSchema.parse(body);
    if (event.schemaVersion !== EVENT_SCHEMA_VERSION) throw new Error("Unsupported version");
    if (event.eventIdScope != null) z.uuid().parse(event.eventIdScope);
    normalizeIncomingAuditEnvelope(event);
  });
  console.log("Confirmed single Audit replay", id);
}

main().catch(() => {
  console.error(
    "Audit replay not confirmed. Check configuration, DLQ head and inbox before retrying.",
  );
  process.exitCode = 1;
});
