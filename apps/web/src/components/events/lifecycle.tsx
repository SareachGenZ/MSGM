"use client";
import { useState } from "react";
import { useCurrentForm } from "./query-boundary";
import { saveEvent } from "@/lib/events/actions";
import { nextStatus, labels, type Status } from "@/lib/events/model";

export function Lifecycle({
  id,
  status,
  version,
  archiveReady,
}: {
  id: string;
  status: Status;
  version: number;
  archiveReady: boolean;
}) {
  const [pending, setPending] = useState(false);
  const current = useCurrentForm();
  const [error, setError] = useState("");
  const [target, setTarget] = useState<Status | null>(null);
  const next = nextStatus[status];
  if (!next) return null;
  const blocked = next === "ARCHIVED" && !archiveReady;
  const reasonRequired = status === "ARCHIVED" || target === "CANCELLED";
  const action =
    status === "ARCHIVED"
      ? "Reopen wedding"
      : next === "ARCHIVED"
        ? "Archive wedding"
        : "Mark as " + labels[next].toLowerCase();
  async function confirm(data: FormData) {
    if (!target || pending) return;
    setPending(true);
    try {
      const result = await saveEvent({
        kind: "transition",
        id,
        version,
        toStatus: target,
        reason: data.get("reason") || undefined,
      });
      if (!current()) return;
      if ("error" in result) setError(result.error);
      else window.location.reload();
    } catch {
      setError("Check your connection and reload the wedding before retrying.");
    } finally {
      setPending(false);
    }
  }
  return (
    <section className="wedding-panel wedding-section">
      <h2>Wedding status</h2>
      {blocked && (
        <p id="archive-note">
          Archiving requires confirmation that gift collection is closed and reconciled.
          Confirmation is currently unavailable.
        </p>
      )}
      {!target ? (
        <div className="wedding-actions">
          <button
            className="wedding-secondary"
            disabled={blocked}
            aria-describedby={blocked ? "archive-note" : undefined}
            onClick={() => setTarget(next)}
          >
            {action}
          </button>
          {["DRAFT", "UPCOMING", "ACTIVE"].includes(status) && (
            <button className="wedding-danger" onClick={() => setTarget("CANCELLED")}>
              Cancel wedding
            </button>
          )}
        </div>
      ) : (
        <form action={confirm}>
          <p>
            {target === "CANCELLED"
              ? "Cancel this wedding permanently? This cannot be undone."
              : action + "?"}
          </p>
          {reasonRequired && (
            <label>
              Reason
              <textarea name="reason" required rows={2} />
            </label>
          )}
          {error && <p role="alert">{error}</p>}
          <div className="wedding-actions">
            <button className="wedding-primary" disabled={pending}>
              {pending ? "Updating…" : "Confirm"}
            </button>
            <button
              type="button"
              disabled={pending}
              onClick={() => {
                setTarget(null);
                setError("");
              }}
            >
              Go back
            </button>
          </div>
        </form>
      )}
    </section>
  );
}
