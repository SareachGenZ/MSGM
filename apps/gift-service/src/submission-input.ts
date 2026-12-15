import { ForbiddenException, UnprocessableEntityException } from "@nestjs/common";
import type { CurrencyCode } from "@wgms/contracts";
import { giftRequestForCurrencies } from "@wgms/validation";
import { z } from "zod";
const uuid = z.uuid().toLowerCase();
export const submissionContext = z.strictObject({
  actorId: uuid,
  eventId: uuid,
  idempotencyKey: uuid,
  correlationId: uuid,
});
const scopeSchema = z.object({ sessionId: uuid, guestId: uuid });
export type Context = z.input<typeof submissionContext>;
type Scope = Pick<Context, "actorId" | "eventId"> & z.output<typeof scopeSchema>;

// The adapter must verify current event, guest, collector grant and active session.
export type CheckSubmissionAccess = (
  scope: Readonly<Scope>,
  correlationId: string,
) => Promise<(Scope & { allowedCurrencies: readonly CurrencyCode[]; canAttach?: boolean }) | null>;

export async function validateSubmission(
  checkAccess: CheckSubmissionAccess,
  context: Context,
  input: unknown,
) {
  const { actorId, eventId, correlationId } = context;
  const scope = scopeSchema.safeParse(input);
  if (!scope.success) throw new UnprocessableEntityException("Invalid gift scope");
  const { guestId, sessionId } = scope.data;
  const access = await checkAccess({ actorId, eventId, guestId, sessionId }, correlationId);
  if (
    !access ||
    access.eventId !== eventId ||
    access.actorId !== actorId ||
    access.guestId !== guestId ||
    access.sessionId !== sessionId ||
    !access.allowedCurrencies?.length
  ) {
    throw new ForbiddenException("Gift submission denied");
  }
  const parsed = giftRequestForCurrencies(access.allowedCurrencies).safeParse(input);
  if (!parsed.success) throw new UnprocessableEntityException("Invalid gift");
  const gift = parsed.data;

  return { gift, access, guestId, sessionId };
}
export function revisionValues(gift: Awaited<ReturnType<typeof validateSubmission>>["gift"]) {
  const categoryId = gift.categoryId?.toLowerCase() ?? null;
  // Fixed field order and canonical decimal strings make hashing independent of JSON order.
  const values = {
    type: gift.type,
    categoryId,
    amount: gift.type === "CASH" ? gift.amount : null,
    currency: gift.type === "CASH" ? gift.currency : null,
    description: gift.type === "CASH" ? null : gift.description,
    estimateAmount: gift.type === "CASH" ? null : (gift.estimateAmount ?? null),
    estimateCurrency: gift.type === "CASH" ? null : (gift.estimateCurrency ?? null),
  };

  return values;
}
