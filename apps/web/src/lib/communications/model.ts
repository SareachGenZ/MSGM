import { z } from "zod";
const uuid = z.uuid(),
  date = z.iso.datetime({ offset: true }),
  version = z.int().positive(),
  count = z.int().nonnegative();
const choice = z.enum(["ATTENDING", "NOT_ATTENDING", "MAYBE"]);
const intent = z.enum([...choice.options, "PENDING"]);
const attendance = z.object({
  response: intent,
  label: z.string(),
  version: count,
  companionCount: count,
  attendeeCount: count,
});
export const invitation = z.object({
  id: uuid,
  guestId: uuid,
  eventId: uuid,
  version,
  expiresAt: date.nullable(),
  revokedAt: date.nullable(),
  createdAt: date,
  deliverySummaryStatus: z.enum([
    "DRAFT",
    "QUEUED",
    "SENT",
    "DELIVERED",
    "VIEWED",
    "FAILED",
    "CANCELLED",
  ]),
  rsvp: attendance.optional(),
});
export const answer = attendance.extend({
  invitationId: uuid,
  eventId: uuid,
  notes: z.string().nullable(),
});
const history = answer.extend({ id: uuid, createdAt: date, actorId: uuid });
export const receipt = z.object({
  id: uuid,
  version,
  replayed: z.boolean().optional(),
  reference: z
    .string()
    .regex(/^[\w-]{43}$/)
    .optional(),
  qrRows: z
    .array(z.string().regex(/^[01]{29}$/))
    .length(29)
    .optional(),
});
export const labels = {
  USER_INVITATION: "Account invitation",
  EVENT_CREATED: "Wedding created",
  INVITATION_DELIVERY: "Invitation delivery",
  RSVP_SUBMITTED: "RSVP updated",
  GIFT_SUBMITTED: "Gift submitted",
  GIFT_VERIFIED: "Gift verified",
  GIFT_REJECTED: "Gift rejected",
  PASSWORD_RESET: "Password reset",
  SECURITY_ALERT: "Security alert",
};
const kind = z.enum(Object.keys(labels) as (keyof typeof labels)[]);
export const preference = z.object({
  channel: z.enum(["IN_APP", "EMAIL"]),
  kind,
  enabled: z.boolean(),
  version: count,
});
export const notice = z.object({
  id: uuid,
  eventId: uuid.nullable(),
  template: kind,
  message: z.string(),
  createdAt: date,
  readAt: date.nullable(),
});
const empty = z.strictObject({}),
  cursor = z.object({ nextCursor: uuid.nullable() });
const ack = z.object({ ok: z.literal(true) });
const command = z.strictObject({ expectedVersion: version });
const after = uuid.optional();
export const permissions = z.object({
  hasEventAccess: z.boolean(),
  eventPermissions: z.array(z.string()),
});
export type Access = { manage: boolean; read: boolean; write: boolean; guests: boolean };
export function accessFor(raw: unknown): Access {
  const p = permissions.parse(raw);
  const has = (key: string) => p.hasEventAccess && p.eventPermissions.includes(key);
  return {
    manage: has("invitations.manage"),
    read: has("rsvp.read"),
    write: has("rsvp.write"),
    guests: has("guests.read"),
  };
}
type Route = {
  path: string;
  input?: z.ZodType;
  query?: z.ZodType;
  output: z.ZodType;
  meta?: z.ZodType;
  access?: boolean;
  created?: boolean;
};
export function routeFor(method: string, parts: string[]): Route | undefined {
  const [root, id, action, sub] = parts;
  const get = method === "GET",
    post = method === "POST";
  if (root === "preferences" && parts.length === 1) {
    const path = "me/notification-preferences";
    if (get) return { path, output: preference.array() };
    if (method === "PATCH")
      return {
        path,
        input: preference.omit({ version: true }).extend({ expectedVersion: count }).strict(),
        output: z.object({ version }),
      };
  }
  if (root === "notifications") {
    if (get && parts.length === 1)
      return {
        path: root,
        query: z.strictObject({ after, unread: z.literal("true").optional() }),
        output: notice.array(),
        meta: cursor.extend({ unreadCount: count }),
      };
    if (
      post &&
      ((parts.length === 2 && id === "read-all") ||
        (parts.length === 3 && uuid.safeParse(id).success && action === "read"))
    )
      return { path: parts.join("/"), input: empty, output: ack };
  }
  if (!root || !uuid.safeParse(root).success) return;
  const path = "events/" + root + "/invitations";
  if (get && id === "access" && parts.length === 2)
    return { path: "me/permissions?eventId=" + root, access: true, output: permissions };
  const scoped = invitation.extend({ eventId: z.literal(root) });
  if (parts.length === 1) {
    if (get)
      return {
        path,
        query: z.strictObject({
          guestId: uuid.optional(),
          after,
          rsvp: z.enum([...intent.options, "ALL"]).optional(),
        }),
        output: scoped.array(),
        meta: cursor,
      };
    if (post)
      return {
        path,
        input: z.strictObject({ guestId: uuid, expiresAt: date.nullable().optional() }),
        output: receipt,
        created: true,
      };
  }
  if (!id || !uuid.safeParse(id).success) return;
  const item = path + "/" + id;
  const identity = { eventId: z.literal(root), invitationId: z.literal(id) };
  const result = receipt.extend({ id: z.literal(id) });
  if (parts.length === 2 && method === "PATCH")
    return { path: item, input: command.extend({ expiresAt: date.nullable() }), output: result };
  if (action === "rsvp") {
    if (parts.length === 4 && sub === "history" && get)
      return {
        path: item + "/rsvp/history",
        query: z.strictObject({ after }),
        output: history.extend(identity).array(),
        meta: cursor,
      };
    if (parts.length !== 3) return;
    if (get) return { path: item + "/rsvp", output: answer.extend(identity) };
    if (method === "PUT")
      return {
        path: item + "/rsvp",
        input: z
          .strictObject({
            expectedVersion: count,
            response: choice,
            companionCount: count.max(50),
            notes: z.string().trim().max(1000).nullable(),
          })
          .refine((x) => x.response !== "NOT_ATTENDING" || !x.companionCount),
        output: z.object({ ...identity, version }),
      };
  }
  if (
    parts.length === 3 &&
    post &&
    action &&
    ["send", "resend", "rotate-reference", "cancel"].includes(action)
  )
    return {
      path: item + "/" + action,
      input:
        action === "send" || action === "resend"
          ? command.extend({ channel: z.literal("EMAIL") })
          : command,
      output: action === "rotate-reference" ? result : result.pick({ id: true, version: true }),
    };
  return undefined;
}
export type Invitation = z.infer<typeof invitation>;
export type Receipt = z.infer<typeof receipt>;
export type Answer = z.infer<typeof answer>;
export type HistoryItem = z.infer<typeof history>;
export type Notice = z.infer<typeof notice>;
export type Preference = z.infer<typeof preference>;
export type Page<T> = { data: T[]; meta: { nextCursor: string | null } };
