import { createHash } from "node:crypto";
import {
  Body,
  Controller,
  Get,
  Header,
  Headers,
  HttpCode,
  Inject,
  Param,
  Post,
  Query,
  StreamableFile,
} from "@nestjs/common";
import { z } from "zod";
import type { ReportJob } from "../generated/prisma/index.js";
import { SERVICE_ENV_TOKEN, type ServiceEnv } from "./config/env.js";
import { ReportingDatabase } from "./reporting-database.js";
import { ReportReader } from "./summary.controller.js";
import { filtersSchema } from "./summary.js";
import { auditExport } from "./export-worker.js";
import { mediaTypes, type Format } from "./export-formats.js";

type RequestHeaders = Record<string, string | undefined>;
const request = z.strictObject({
  reportType: z.literal("SUMMARY"),
  format: z.enum(["CSV", "XLSX", "PDF"]),
  timezone: z.string().min(1).max(100),
  filters: z
    .record(z.string(), z.string())
    .default({})
    .refine((f) => !("limit" in f || "offset" in f))
    .pipe(filtersSchema),
});

function present(job: ReportJob) {
  const { id, eventId, format, status, createdAt, snapshotAt, expiresAt, errorCode } = job;
  return {
    jobId: id,
    eventId,
    format,
    status: expiresAt && expiresAt.getTime() <= Date.now() ? "EXPIRED" : status,
    createdAt,
    snapshotAt,
    expiresAt,
    errorCode,
  };
}

@Controller("events/:eventId/reports/exports")
export class ExportController {
  constructor(
    @Inject(SERVICE_ENV_TOKEN) private readonly env: ServiceEnv,
    @Inject(ReportingDatabase) private readonly database: ReportingDatabase,
    @Inject(ReportReader) private readonly reader: ReportReader,
  ) {}

  private async access(rawId: string, headers: RequestHeaders, query: unknown) {
    const context = await this.reader.authorize(rawId, headers, "export");
    if (!z.strictObject({}).safeParse(query).success) throw context.fail(400, "BAD_REQUEST");
    // D10 private fixture adapter only. Production requires File service integration.
    if (this.env.NODE_ENV === "production" || !this.env.DATABASE_URL) throw context.unavailable();
    return context;
  }

  @Post()
  @HttpCode(202)
  @Header("Cache-Control", "private, no-store")
  async create(
    @Param("eventId") rawId: string,
    @Headers() headers: RequestHeaders,
    @Query() query: unknown,
    @Body() body: unknown,
  ) {
    const { actorId, eventId, correlationId, fail, unavailable } = await this.access(
      rawId,
      headers,
      query,
    );
    const key = z.uuid().safeParse(headers["idempotency-key"]).data;
    const input = request.safeParse(body).data;
    if (!key || !input) throw fail(422, "VALIDATION_ERROR");
    const { format, timezone, filters } = input;
    const filtersJson = JSON.parse(
      JSON.stringify({ ...filters, offset: undefined, limit: undefined }),
    ) as Record<string, string>;
    const requestHash = createHash("sha256").update(JSON.stringify(input)).digest("hex");
    const job = await this.database
      .get()
      .$transaction(async (tx) => {
        await tx.reportJob.createMany({
          skipDuplicates: true,
          data: {
            eventId,
            requestedBy: actorId,
            correlationId,
            key,
            format,
            timezone,
            filtersJson,
            requestHash,
          },
        });
        return tx.reportJob.findUniqueOrThrow({ where: { eventId_key: { eventId, key } } });
      })
      .catch(() => {
        throw unavailable();
      });
    if (job.requestedBy !== actorId || job.requestHash !== requestHash)
      throw fail(409, "IDEMPOTENCY_CONFLICT");
    return { data: present(job), correlationId };
  }

  @Get(":jobId")
  @Header("Cache-Control", "private, no-store")
  async status(
    @Param("eventId") rawId: string,
    @Param("jobId") id: string,
    @Headers() headers: RequestHeaders,
    @Query() query: unknown,
  ) {
    const { actorId, eventId, correlationId, fail, unavailable } = await this.access(
      rawId,
      headers,
      query,
    );
    if (!z.uuid().safeParse(id).success) throw fail(404, "NOT_FOUND");
    const job = await this.database
      .get()
      .reportJob.findFirst({ where: { id, eventId, requestedBy: actorId } })
      .catch(() => {
        throw unavailable();
      });
    if (!job) throw fail(404, "NOT_FOUND");
    return { data: present(job), correlationId };
  }

  @Post(":jobId/download")
  @HttpCode(200)
  @Header("Cache-Control", "private, no-store")
  @Header("X-Content-Type-Options", "nosniff")
  async download(
    @Param("eventId") rawId: string,
    @Param("jobId") id: string,
    @Headers() headers: RequestHeaders,
    @Query() query: unknown,
  ) {
    const { actorId, eventId, correlationId, fail, unavailable } = await this.access(
      rawId,
      headers,
      query,
    );
    if (!z.uuid().safeParse(id).success) throw fail(404, "NOT_FOUND");
    const file = await this.database
      .get()
      .$transaction(async (tx) => {
        const job = await tx.reportJob.findFirst({
          where: {
            id,
            eventId,
            requestedBy: actorId,
            status: "SUCCEEDED",
            expiresAt: { gt: new Date() },
          },
          include: { artifact: true },
        });
        if (!job?.artifact || !job.expiresAt || job.expiresAt.getTime() <= Date.now()) return null;
        await tx.outboxEvent.create({ data: auditExport(job, correlationId, true) });
        return { content: job.artifact.content, format: job.format as Format };
      })
      .catch(() => {
        throw unavailable();
      });
    if (!file) throw fail(404, "NOT_FOUND");
    return new StreamableFile(Buffer.from(file.content), {
      type: mediaTypes[file.format],
      disposition:
        'attachment; filename="gift-summary-' + id + "." + file.format.toLowerCase() + '"',
    });
  }
}
