import { z } from "zod";

export const statuses = [
  "DRAFT",
  "UPCOMING",
  "ACTIVE",
  "COMPLETED",
  "ARCHIVED",
  "CANCELLED",
] as const;
export type Status = (typeof statuses)[number];
export interface Summary {
  id: string;
  title: string;
  coupleNames: string[];
  venue: string | null;
  status: Status;
  startsAt: string;
  timezone: string;
}
export interface Wedding extends Summary {
  location: string | null;
  contact: string | null;
  description: string | null;
  version: number;
}
export interface Access {
  canEdit: boolean;
  canTransition: boolean;
  archiveReady: boolean;
}
export function localDateTime(iso: string, zone: string) {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: zone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
  }).formatToParts(new Date(iso));
  const get = (name: string) => parts.find((p) => p.type === name)?.value;
  return (
    get("year") +
    "-" +
    get("month") +
    "-" +
    get("day") +
    "T" +
    get("hour") +
    ":" +
    get("minute") +
    ":" +
    get("second")
  );
}
// Sample both offsets across a clock change and require an unambiguous local time.
export function toInstant(local: string, zone: string) {
  if (!/^\d{4}-\d\d-\d\dT\d\d:\d\d(:\d\d)?$/.test(local)) return null;
  const full = local.length === 16 ? local + ":00" : local;
  const time = Date.parse(full + "Z");
  if (!Number.isFinite(time)) return null;
  try {
    const matches = new Set<string>();
    for (const delta of [-86400000, 0, 86400000]) {
      const probe = time + delta;
      const offset = Date.parse(localDateTime(new Date(probe).toISOString(), zone) + "Z") - probe;
      const candidate = new Date(time - offset).toISOString();
      if (localDateTime(candidate, zone) === full) matches.add(candidate);
    }
    return matches.size === 1 ? [...matches][0] : null;
  } catch {
    return null;
  }
}
const required = z.string().trim().min(1);
export const fields = z.strictObject({
  title: required,
  coupleNames: z.array(required).min(1),
  local: required,
  timezone: required,
  venue: z.string().trim(),
  location: z.string().trim(),
  contact: z.string().trim(),
  description: z.string().trim(),
});
export type Fields = z.infer<typeof fields>;
export const nextStatus: Partial<Record<Status, Status>> = {
  DRAFT: "UPCOMING",
  UPCOMING: "ACTIVE",
  ACTIVE: "COMPLETED",
  COMPLETED: "ARCHIVED",
  ARCHIVED: "COMPLETED",
};
export const labels: Record<Status, string> = {
  DRAFT: "Draft",
  UPCOMING: "Upcoming",
  ACTIVE: "Active",
  COMPLETED: "Completed",
  ARCHIVED: "Archived",
  CANCELLED: "Cancelled",
};
