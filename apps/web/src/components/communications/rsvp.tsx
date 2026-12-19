"use client";
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useEventContext } from "@/components/events/query-boundary";
import { query, useCommand } from "@/lib/communications/queries";
import type { Answer, HistoryItem, Page } from "@/lib/communications/model";

function History({ path }: { path: string }) {
  const { scope } = useEventContext();
  const [cursor, setCursor] = useState("");
  const rows = useQuery(
    query<Page<HistoryItem>>(scope, path + "/history" + (cursor ? "?after=" + cursor : "")),
  );
  if (rows.isError) return <p role="alert">History unavailable.</p>;
  if (!rows.data) return <p role="status">Loading history…</p>;
  return (
    <div>
      {rows.data.data.map((r) => (
        <div key={r.id} className="mail-item py-3">
          <strong>
            {r.label} · {r.companionCount} companions
          </strong>
          <p>
            {new Date(r.createdAt).toLocaleString()} · Staff {r.actorId.slice(0, 8)}
          </p>
          {r.notes && <p>{r.notes}</p>}
        </div>
      ))}
      {cursor && <button onClick={() => setCursor("")}>Latest responses</button>}{" "}
      {rows.data.meta.nextCursor && (
        <button onClick={() => setCursor(rows.data.meta.nextCursor ?? "")}>Older responses</button>
      )}
    </div>
  );
}
function Editor({ value, path }: { value: Answer; path: string }) {
  const [response, setResponse] = useState(
    value.response === "PENDING" ? "" : String(value.response),
  );
  const cmd = useCommand();
  const declined = response === "NOT_ATTENDING";
  return (
    <form
      className="grid gap-3 mt-4"
      onSubmit={async (e) => {
        e.preventDefault();
        const data = new FormData(e.currentTarget);
        await cmd.save(
          path,
          {
            expectedVersion: value.version,
            response,
            companionCount: declined ? 0 : Number(data.get("companions")),
            notes: String(data.get("notes") || "").trim() || null,
          },
          "PUT",
        );
      }}
    >
      <div className="grid sm:grid-cols-2 gap-3">
        <label>
          Guest response
          <select required value={response} onChange={(e) => setResponse(e.target.value)}>
            <option disabled value="">
              Choose a response
            </option>
            <option value="ATTENDING">Accepted</option>
            <option value="NOT_ATTENDING">Declined</option>
            <option value="MAYBE">Maybe</option>
          </select>
        </label>
        <label>
          Companions
          <input
            key={String(declined)}
            type="number"
            min="0"
            max="50"
            required
            name="companions"
            disabled={declined}
            defaultValue={declined ? 0 : value.companionCount}
          />
        </label>
      </div>
      <label>
        Staff notes
        <textarea name="notes" rows={2} maxLength={1000} defaultValue={value.notes ?? ""} />
      </label>
      {cmd.error && <p role="alert">{cmd.error}</p>}
      <button disabled={cmd.busy} className="wedding-primary justify-self-start">
        Save RSVP
      </button>
    </form>
  );
}
export function Rsvp({ path, writable }: { path: string; writable: boolean }) {
  const { scope } = useEventContext(),
    [history, setHistory] = useState(false);
  const url = path + "/rsvp";
  const current = useQuery(query<{ data: Answer }>(scope, url));
  if (current.isError) return <p role="alert">RSVP unavailable.</p>;
  if (!current.data) return <p role="status">Loading RSVP…</p>;
  const value = current.data.data;
  return (
    <section className="mail-item mt-4 pt-4">
      <div className="wedding-heading">
        <h2>Staff RSVP</h2>
        {!!value.version && (
          <button
            className="wedding-secondary"
            aria-expanded={history}
            onClick={() => setHistory(!history)}
          >
            {history ? "Hide history" : "Response history"}
          </button>
        )}
      </div>
      <p role="status">
        {value.label} · {value.attendeeCount} confirmed attendees
      </p>
      {history && <History path={url} />}
      {writable ? (
        <Editor key={value.version} value={value} path={url} />
      ) : (
        value.notes && <p>{value.notes}</p>
      )}
    </section>
  );
}
