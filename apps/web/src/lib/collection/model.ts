import { z } from "zod";
import { GIFT_STATUSES, GIFT_TYPES, CURRENCY_CODES } from "@wgms/contracts";
export const session = z.object({
  id: z.uuid(),
  eventId: z.uuid(),
  name: z.string(),
  status: z.enum(["DRAFT", "OPEN", "CLOSED"]),
  version: z.int().positive(),
  openedAt: z.iso.datetime().nullable(),
  closedAt: z.iso.datetime().nullable(),
});
export const assignment = z.object({
  id: z.uuid(),
  eventId: z.uuid(),
  sessionId: z.uuid(),
  userId: z.uuid(),
  status: z.enum(["ACTIVE", "REVOKED"]),
});
export const staff = z.object({
  eventId: z.uuid(),
  staff: z.array(z.object({ id: z.uuid(), displayName: z.string() })),
});
export const summary = z.object({
  eventId: z.uuid(),
  sessionId: z.uuid(),
  rows: z.array(
    z
      .object({
        status: z.enum(GIFT_STATUSES),
        type: z.enum(GIFT_TYPES),
        currency: z.enum(CURRENCY_CODES).nullable(),
        amount: z
          .string()
          .regex(/^\d+(\.\d{2})?$/)
          .nullable(),
        count: z.int().positive(),
      })
      .refine((row) =>
        row.type === "CASH"
          ? !!row.currency && row.amount !== null
          : row.currency === null && row.amount === null,
      ),
  ),
});
export const page = z.object({
  nextCursor: z.uuid().nullable(),
  canAssign: z.boolean(),
  canSummarize: z.boolean(),
});
export type Session = z.infer<typeof session>;
export type Staff = z.infer<typeof staff>["staff"];
export type Assignment = z.infer<typeof assignment>;
export type Summary = z.infer<typeof summary>;
export type Page<T> = { data: T[]; meta: z.infer<typeof page> };

export function collectionRoute(method: string, parts: string[]) {
  const [id, action, assignmentId] = parts;
  const version = { expectedVersion: z.int().positive().max(2147483646) };
  if (parts.length === 1 && id === "list") {
    if (method === "GET") return { kind: "list" } as const;
    if (method === "POST")
      return {
        kind: "write",
        body: z.strictObject({ name: z.string().trim().min(1).max(160) }),
      } as const;
  }
  if (parts.length === 1 && id === "staff" && method === "GET") return { kind: "staff" } as const;
  if (!z.uuid().safeParse(id).success) return;
  if (parts.length === 1 && method === "GET") return { kind: "detail" } as const;
  if (parts.length === 2) {
    if (method === "GET" && (action === "assignments" || action === "summary"))
      return { kind: action } as const;
    if (method === "POST") {
      if (action === "open" || action === "close")
        return { kind: "write", body: z.strictObject(version) } as const;
      if (action === "reopen")
        return {
          kind: "write",
          body: z.strictObject({ ...version, reason: z.string().trim().min(1).max(500) }),
        } as const;
      if (action === "assignments")
        return { kind: "write", body: z.strictObject({ ...version, userId: z.uuid() }) } as const;
    }
  }
  if (
    method === "DELETE" &&
    parts.length === 3 &&
    action === "assignments" &&
    z.uuid().safeParse(assignmentId).success
  )
    return { kind: "write", body: z.strictObject(version) } as const;
  return undefined;
}
