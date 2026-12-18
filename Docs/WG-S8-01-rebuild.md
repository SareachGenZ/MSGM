# Reporting projection recovery

Reporting stores derived data. Gift owns financial history. Use the Reporting runtime role for ingestion and the Reporting migrator for schema changes. Never query another service's database or publish a rebuild to the shared exchange.

## Recover a failed delivery

With `BROKER_URL` configured, Reporting consumes `wgms.reporting.events`. Start the consumer before publishers so the queue exists. RabbitMQ retains messages routed after binding. A queue created later cannot recover earlier activity.

1. Investigate the dead-letter reason using message identifiers. Keep payloads and credentials out of logs. Resolve unsupported schemas, invalid amounts or conflicting wedding IDs with the owning service.
2. Use an authorized broker operation to redeliver the original valid envelope to the Reporting queue only. Retain its message ID. Confirm the database transaction committed before retiring the dead letter.
3. Check the inbox by message ID and the checkpoint by consumer `reporting-service` and partition `gift:<uuid>` or `guest:<uuid>`. A duplicate has no further effect. An older snapshot gets an inbox claim without advancing the checkpoint. A failed write rolls back all three records.

## Rebuild in isolation

1. Pause Reporting consumption while preserving its durable queue. Retain the original database, inbox and checkpoints together. Mark affected reports unavailable until reconciliation succeeds.
2. Prepare a separate empty Reporting database with the same migrations. Obtain a complete authorized snapshot stream from the owning services with a documented cutoff overlapping the paused queue. Preserve original IDs, wedding scopes and versions. If coverage cannot be established, keep the affected data unavailable.
3. With the broker disconnected, pass each eligible envelope to `applyProjection(db, envelope)` from `apps/reporting-service/dist/projections.js` using a Prisma client for the replacement database. Await each transaction. Stop on validation errors. A restart can replay the same input safely. Only use the event types in `routingKeys`. Correction proposals do not replace approved values.
4. Connect the replacement consumer to the retained queue. Drain the backlog and investigate dead letters. Compare per-wedding verified cash counts and totals by currency with Gift's authorized reconciliation endpoint at a consistent cutoff. Check physical estimates separately. Compare guest counts and categories against authorized Guest data. A high aggregate version alone cannot establish completeness.
5. Switch reads only after verification. If verification fails, stop the replacement consumer and preserve both databases. Replay any messages acknowledged by the replacement into the original database before resuming reads there.

## Current limits and rehearsal

Guest events currently omit attendance and category values. Missing values stay null. Guest relay and historical source exports are unavailable, so a complete production rebuild has not been demonstrated. Never infer zero attendance or report complete coverage from an empty queue.

For a local rehearsal follow the disposable PostgreSQL and RabbitMQ setup in the PR workflow. After migration, client generation and Reporting build, run `node infra/postgres/verify-s8-01.mjs` with `WGMS_TEST_REPORTING_URL` and `WGMS_TEST_BROKER_URL` pointing at the empty loopback fixture. The test starts with a later gift snapshot, delivers older versions and duplicates, forces a failed transaction and checks the final state after broker delivery.
