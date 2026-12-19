import { queryOptions, useQueryClient } from "@tanstack/react-query";
import { useRef, useState } from "react";
import { ReadError, type EventScope } from "@/lib/events/queries";
import { useCurrentForm, useEventContext } from "@/components/events/query-boundary";
import type { Access } from "./model";

const base = "/api/bff/communications/";
export function query<T>(scope: EventScope, path: string) {
  return queryOptions({
    queryKey: ["communications", scope.partition, scope.eventId, path],
    queryFn: async ({ signal }): Promise<T> => {
      const r = await fetch(base + path, {
        headers: { "x-wgms-partition": scope.partition },
        cache: "no-store",
        signal,
        redirect: "error",
      });
      if (!r.ok) throw new ReadError(r.status);
      return r.json();
    },
  });
}
export function invitationAccess(scope: EventScope) {
  return { ...query<{ data: Access }>(scope, scope.eventId + "/access"), enabled: !!scope.eventId };
}
export function useCommand() {
  const { scope } = useEventContext(),
    client = useQueryClient(),
    active = useCurrentForm();
  const retry = useRef<{ request: string; key: string } | null>(null),
    lock = useRef(false);
  const [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  async function save<T = unknown>(
    path: string,
    values: unknown,
    method = "POST",
  ): Promise<T | undefined> {
    if (lock.current) return;
    lock.current = true;
    setBusy(true);
    setError("");
    const body = JSON.stringify(values),
      request = method + ":" + path + ":" + body;
    if (retry.current?.request !== request) retry.current = { request, key: crypto.randomUUID() };
    try {
      const r = await fetch(base + path, {
        method,
        body,
        headers: {
          "content-type": "application/json",
          "x-wgms-partition": scope.partition,
          "idempotency-key": retry.current.key,
        },
        cache: "no-store",
        redirect: "error",
      });
      if (!active()) return;
      if (!r.ok) {
        if (r.status === 401 || r.status === 403) {
          window.location.reload();
          return;
        }
        if (r.status === 409 || r.status === 404)
          await client.invalidateQueries({ queryKey: ["communications"] });
        setError(
          r.status === 409
            ? "This record changed or the action is unavailable. Review the latest status."
            : r.status === 422
              ? "Check your entries and try again."
              : r.status === 404
                ? "This record is no longer available."
                : "Could not confirm the change. Retry with the same details.",
        );
        return;
      }
      const result = await r.json();
      retry.current = null;
      await client.invalidateQueries({ queryKey: ["communications"] });
      if (active()) return result.data as T;
    } catch {
      if (active()) setError("Could not confirm the change. Retry with the same details.");
    } finally {
      lock.current = false;
      if (active()) setBusy(false);
    }
    return undefined;
  }
  return { busy, error, save };
}
