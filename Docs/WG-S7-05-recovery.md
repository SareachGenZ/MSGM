# Audit delivery and recovery

This procedure covers the Audit consumer under ADR-003. The Operations owner coordinates recovery with the producing service owner. Keep the environment, incident ID, authorized operator, event ID, correlation ID, timestamps and outcomes in the restricted incident record. Omit bodies, broker URLs, tokens and guest details.

## Determine where delivery stopped

1. Check the owning service's unpublished outbox count, oldest due row, attempt count and lease expiry. Check connectivity and credentials privately. An unexpired lease can indicate work in progress. After a process dies the next poll can claim an expired lease. Never clear a live lease or set a publication timestamp by hand.
2. Check RabbitMQ consumer counts, ready and unacknowledged deliveries, queue bindings and the depth of the configured Audit queue and its `.dlq`. Restore missing bindings or restart an unhealthy consumer after correcting the cause. Producers retry unconfirmed or unroutable messages. A routing confirmation establishes delivery to at least one bound queue. Check Audit separately.
3. Check the Audit inbox key (`audit-service`, event ID) and the matching AuditEntry source event ID using authorized read-only diagnostics. A completed pair means the effect committed. If only one exists, stop and escalate the consistency incident. Preserve both tables. Replaying cannot repair a missing effect behind an existing inbox key.

## Recover one Audit dead letter

1. Review the DLQ head metadata and compare the event identity, scope, type and schema version with the source outbox. The message ID identifies the domain event. The wedding ID is a separate scope. Investigate `MALFORMED_JSON` or `MAX_RETRIES_EXCEEDED` and correct the cause first. Escalate malformed, unsupported or conflicting records to the producer owner. Do not edit an envelope or mint a replacement ID.
2. Obtain incident-specific replay authorization. Use the built Audit service in the approved environment with its scoped broker credentials and the exact configured `AUDIT_SERVICE_QUEUE`. Coordinate a single operator. The following command accepts one reviewed UUID.

   ```sh
   pnpm --filter @wgms/audit-service run replay <reviewed-event-uuid>
   ```

3. The command checks the queue head, AMQP message ID, envelope ID and current Audit schema. It sends the unchanged body directly to the configured Audit queue with a fresh retry budget and acknowledges the DLQ delivery only after a routing confirmation. A mismatch leaves the original unacknowledged for requeue. A failed command can have an ambiguous outcome. Recheck the inbox and queues before trying again.
4. Confirm exactly one matching audit entry and inbox key. Verify the event-scoped audit action and correlation ID, normal consumption, and DLQ depth. A successful command confirms publication only. If the event returns to the DLQ, stop retries, preserve evidence and escalate.

Never purge the queue, delete inbox rows, reset financial history or broadcast a replay to the topic. Reporting reconciliation and notification delivery have separate recovery requirements. No email or other external effect is authorized by this procedure.
