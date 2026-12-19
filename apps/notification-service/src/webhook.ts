import { createHmac, timingSafeEqual } from "node:crypto";
import {
  Controller,
  HttpCode,
  Inject,
  Post,
  Req,
  UnauthorizedException,
  BadRequestException,
  ServiceUnavailableException,
} from "@nestjs/common";
import { verifyInternalServiceBearer } from "@wgms/authz";
import { z } from "zod";
import type { Prisma } from "../generated/prisma/index.js";
import { Inbox } from "./inbox.js";
import { SERVICE_ENV_TOKEN, type ServiceEnv } from "./config/env.js";

type Headers = Record<string, string | undefined>;
export function verifySignature(secret: string, headers: Headers, body: Buffer, now = Date.now()) {
  const id = headers["svix-id"],
    time = headers["svix-timestamp"],
    signature = headers["svix-signature"];
  if (
    !id ||
    !/^[A-Za-z0-9_-]{1,128}$/.test(id) ||
    !time ||
    !/^\d{10}$/.test(time) ||
    !signature ||
    signature.length > 1024 ||
    Math.abs(Math.floor(now / 1000) - Number(time)) > 300
  )
    return false;
  const mac = createHmac("sha256", Buffer.from(secret.slice(6), "base64"))
    .update(id + "." + time + ".")
    .update(body)
    .digest("base64");
  return signature
    .split(" ")
    .some(
      (part) =>
        /^v1,[a-zA-Z0-9+/]{43}=$/.test(part) &&
        timingSafeEqual(Buffer.from(part.slice(3)), Buffer.from(mac)),
    );
}
const states = new Map([
  ["email.sent", "SENT"],
  ["email.delivery_delayed", "DELAYED"],
  ["email.delivered", "DELIVERED"],
  ["email.failed", "FAILED"],
  ["email.suppressed", "SUPPRESSED"],
  ["email.bounced", "BOUNCED"],
  ["email.complained", "COMPLAINED"],
]);
const event = z.object({
  type: z.string().max(80),
  data: z.object({ email_id: z.uuid().toLowerCase() }),
});

// Serialize acceptance and callbacks for one provider ID. Early receipts survive a slow send response.
export async function reconcile(tx: Prisma.TransactionClient, providerId: string) {
  await tx.$queryRaw`SELECT 1 FROM pg_advisory_xact_lock(hashtextextended(${providerId},0))`;
  const receipts = await tx.resendReceipt.findMany({
    where: { providerId },
    distinct: ["status"],
    select: { status: true },
  });
  const status = [...states.values()].reverse().find((s) => receipts.some((r) => r.status === s));
  if (status) await tx.deliveryAttempt.updateMany({ where: { providerId }, data: { status } });
}

@Controller("internal/webhooks")
export class WebhookController {
  constructor(
    @Inject(SERVICE_ENV_TOKEN) private readonly env: ServiceEnv,
    @Inject(Inbox) private readonly inbox: Inbox,
  ) {}
  @Post("resend")
  @HttpCode(204)
  async receive(@Req() req: { rawBody?: Buffer; headers: Headers; body: unknown }) {
    const { RESEND_WEBHOOK_SECRET: secret, INTERNAL_SERVICE_TOKEN: token } = this.env;
    if (!token || !verifyInternalServiceBearer(req.headers.authorization, token))
      throw new UnauthorizedException();
    if (!secret) throw new ServiceUnavailableException();
    const messageId = req.headers["svix-id"];
    if (!messageId || !req.rawBody || !verifySignature(secret, req.headers, req.rawBody))
      throw new UnauthorizedException();
    const type = z.object({ type: z.string() }).safeParse(req.body).data?.type;
    if (!type) throw new BadRequestException();
    const status = states.get(type);
    if (!status) return;
    const parsed = event.safeParse(req.body).data;
    if (!parsed) throw new BadRequestException();
    const providerId = parsed.data.email_id;
    try {
      await this.inbox.db.$transaction(async (tx) => {
        const result = await tx.resendReceipt.createMany({
          data: [{ messageId, providerId, status }],
          skipDuplicates: true,
        });
        if (result.count) await reconcile(tx, providerId);
      });
    } catch {
      throw new ServiceUnavailableException();
    }
  }
}
