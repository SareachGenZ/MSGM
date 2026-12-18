import { randomUUID } from "node:crypto";
import {
  Inject,
  Injectable,
  Logger,
  HttpException,
  type OnModuleInit,
  type OnModuleDestroy,
} from "@nestjs/common";
import {
  createPrismaOutboxRelayAdapter,
  OutboxRelayRunner,
  RabbitMqDomainPublisher,
} from "@wgms/observability";
import { DOMAIN_EVENT_TYPES } from "@wgms/contracts";
import type { ReportJob, Prisma } from "../generated/prisma/index.js";
import { SERVICE_ENV_TOKEN, type ServiceEnv } from "./config/env.js";
import { ReportingDatabase } from "./reporting-database.js";
import { ReportReader } from "./summary.controller.js";
import { renderExport, type Format } from "./export-formats.js";
import { filtersSchema } from "./summary.js";

export function auditExport(job: ReportJob, correlationId: string, download = false) {
  return {
    eventId: randomUUID(),
    eventIdScope: job.eventId,
    aggregateId: job.id,
    aggregateVersion: download ? 2 : 1,
    eventType: download
      ? DOMAIN_EVENT_TYPES.EXPORT_DOWNLOADED
      : DOMAIN_EVENT_TYPES.REPORT_GENERATED,
    schemaVersion: 1,
    correlationId,
    occurredAt: new Date(),
    payloadJson: {
      resourceType: "ReportJob",
      resourceId: job.id,
      actorId: job.requestedBy,
      safeChangeJson: { format: job.format },
    },
  };
}

@Injectable()
export class ExportWorker implements OnModuleInit, OnModuleDestroy {
  private timer?: NodeJS.Timeout;
  private active?: Promise<void>;
  private relay?: OutboxRelayRunner;
  constructor(
    @Inject(SERVICE_ENV_TOKEN) private readonly env: ServiceEnv,
    @Inject(ReportingDatabase) private readonly database: ReportingDatabase,
    @Inject(ReportReader) private readonly reader: ReportReader,
  ) {}
  onModuleInit() {
    if (!this.env.DATABASE_URL || this.env.NODE_ENV === "production") return;
    if (this.env.BROKER_URL) {
      this.relay = new OutboxRelayRunner(
        createPrismaOutboxRelayAdapter(() => this.database.get()),
        new RabbitMqDomainPublisher(this.env.BROKER_URL, {
          queueName: this.env.AUDIT_SERVICE_QUEUE,
          routingKeys: ["report.#"],
        }),
      );
      this.relay.start();
    }
    this.timer = setInterval(() => {
      if (!this.active)
        this.active = this.processNext()
          .catch(() => {
            Logger.warn("Report queue unavailable");
          })
          .finally(() => {
            this.active = undefined;
          });
    }, 1000);
    this.timer.unref();
  }
  async onModuleDestroy() {
    clearInterval(this.timer);
    await this.active;
    await this.relay?.stop();
  }
  async processNext() {
    const db = this.database.get();
    const leaseId = randomUUID();
    // Expiry is enforced independently on every download, even between sweeps.
    await db.$executeRaw`WITH expired AS (
   UPDATE "ReportJob" SET status='EXPIRED' WHERE status='SUCCEEDED' AND "expiresAt"<=now() RETURNING id
 ) DELETE FROM "ExportArtifact" WHERE "jobId" IN (SELECT id FROM expired)`;
    const [job] = await db.$queryRaw<ReportJob[]>`
 UPDATE "ReportJob" SET status='RUNNING',"leaseId"=${leaseId}::uuid,"leaseUntil"=now()+interval '5 minutes'
 WHERE id=(SELECT id FROM "ReportJob" WHERE status='QUEUED' OR (status='RUNNING' AND "leaseUntil"<now())
 ORDER BY "createdAt" LIMIT 1 FOR UPDATE SKIP LOCKED) RETURNING *`;
    if (!job) return;
    const where = { id: job.id, leaseId, status: "RUNNING" as const };
    const release = { leaseId: null, leaseUntil: null };
    let code = "GENERATION_FAILED";
    try {
      const context = await this.reader.authorize(
        job.eventId,
        {
          authorization: "Bearer " + this.env.INTERNAL_SERVICE_TOKEN,
          "x-actor-id": job.requestedBy,
          "x-correlation-id": job.correlationId,
        },
        "export",
      );
      const { data } = await this.reader.load(context, filtersSchema.parse(job.filtersJson), true);
      if (data.timezone !== job.timezone) {
        code = "TIMEZONE_CHANGED";
        throw new Error(code);
      }
      const sourceWatermark = data.freshness.sourceWatermark;
      if (!sourceWatermark || data.freshness.status !== "RECONCILED") {
        code = "STALE_REPORT";
        throw new Error(code);
      }
      const generatedAt = new Date();
      const content = renderExport(data, job.format as Format, generatedAt);
      const totalsJson = JSON.parse(
        JSON.stringify({ ...data, filters: job.filtersJson }),
      ) as Prisma.InputJsonObject;
      await db.$transaction(async (tx) => {
        const updated = await tx.reportJob.updateMany({
          where,
          data: {
            ...release,
            status: "SUCCEEDED",
            snapshotAt: generatedAt,
            expiresAt: new Date(generatedAt.getTime() + 7 * 86400000),
          },
        });
        if (!updated.count) return;
        await tx.reportSnapshot.create({
          data: { jobId: job.id, totalsJson, sourceWatermark, generatedAt },
        });
        await tx.exportArtifact.create({
          data: { jobId: job.id, content: new Uint8Array(content) },
        });
        await tx.outboxEvent.create({ data: auditExport(job, job.correlationId) });
      });
    } catch (error) {
      if (error instanceof HttpException && error.getStatus() === 403) code = "ACCESS_REVOKED";
      await db.reportJob.updateMany({
        where,
        data: { ...release, status: "FAILED", errorCode: code },
      });
    }
  }
}
