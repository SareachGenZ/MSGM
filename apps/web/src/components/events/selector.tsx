"use client";
import { useQuery } from "@tanstack/react-query";
import { useRouter } from "next/navigation";
import { choicesQuery } from "@/lib/events/queries";
import { useEventContext } from "./query-boundary";

export function EventSelector() {
  const { scope, leave } = useEventContext();
  const router = useRouter();
  const { data, isPending: busy, isError: failed } = useQuery(choicesQuery(scope));
  const items = failed ? [] : (data ?? []);
  const current = scope.eventId;
  return (
    <select
      className="min-h-11 max-w-[44vw] cursor-pointer truncate rounded-xl bg-[var(--surface-muted)] px-3 text-sm font-medium sm:max-w-64"
      aria-label="Switch wedding"
      value=""
      disabled={busy}
      onChange={(e) => {
        const destination = e.target.value;
        if (!destination) return;
        if (destination === window.location.pathname) {
          window.location.assign(destination);
          return;
        }
        leave();
        router.push(destination);
      }}
    >
      <option value="" disabled>
        {busy
          ? "Loading…"
          : failed
            ? "Unable to load weddings"
            : items.find((w) => w.id === current)?.title || "Switch wedding"}
      </option>
      <option value="/events">All wedding events</option>
      {items
        .filter((item) => item.id !== current)
        .map((w) => (
          <option key={w.id} value={"/events/" + w.id}>
            {w.title}
          </option>
        ))}
    </select>
  );
}
