import { readAccountData } from "@/lib/account/gateway";
import { z } from "zod";
import { statuses, type Summary } from "./model";
export async function directory(
  token: string,
  params: Record<string, string | string[] | undefined> = {},
) {
  const query = new URLSearchParams();
  const q = z.string().max(120).safeParse(params.q).data?.trim();
  const status = z.enum(statuses).safeParse(params.status).data;
  const after = z.uuid().safeParse(params.after).data;
  if (q) query.set("q", q);
  if (status) query.set("status", status);
  if (after) query.set("after", after);
  const { data, meta } = await readAccountData<Summary[]>(token, "events?" + query.toString());
  const next = meta?.nextCursor;
  if (next) query.set("after", next);
  return { items: data, next: next ? "/events?" + query.toString() : null, q, status };
}
