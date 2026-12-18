"use client";
import Link from "next/link";
import { useRef, useState } from "react";
import { useForm } from "react-hook-form";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { GIFT_STATUSES, type GiftFormOptions } from "@wgms/contracts";
import { useCurrentForm, useEventContext } from "@/components/events/query-boundary";
import { EventSubnav } from "@/components/guests/event-subnav";
import { detailsQuery, eventKey, ReadError } from "@/lib/events/queries";
import { giftQuery } from "@/lib/gifts/queries";
import { collectionPages, collectionQuery, saveSession } from "@/lib/collection/queries";
import type { Assignment, Session, Staff, Summary } from "@/lib/collection/model";

function label(value: string) {
  return value[0] + value.slice(1).toLowerCase().replaceAll("_", " ");
}
function Badge({ status }: { status: Session["status"] }) {
  return (
    <span className="desk-state" data-state={status}>
      {label(status)}
    </span>
  );
}
function Totals({ id }: { id: string }) {
  const { scope } = useEventContext();
  const result = useQuery(collectionQuery<Summary>(scope, id + "/summary"));
  if (result.isError) return <p role="alert">Totals unavailable. Refresh to try again.</p>;
  if (!result.data) return <p role="status">Loading totals…</p>;
  const { rows } = result.data.data;
  return (
    <section className="wedding-panel wedding-section">
      <h2>Gift totals</h2>
      <table>
        <caption>
          Cash by currency and review status. Items are counted separately. Updated{" "}
          {new Date(result.dataUpdatedAt).toLocaleTimeString()}.
        </caption>
        <thead>
          <tr>
            <th scope="col">Status</th>
            <th scope="col">USD</th>
            <th scope="col">KHR</th>
            <th scope="col">Items</th>
          </tr>
        </thead>
        <tbody>
          {GIFT_STATUSES.map((status) => {
            const items = rows.filter((r) => r.status === status);
            const amount = (currency: string) =>
              items.find((r) => r.currency === currency && r.type === "CASH")?.amount;
            return (
              <tr key={status}>
                <th scope="row">{label(status)}</th>
                <td>{amount("USD") ?? "0.00"}</td>
                <td>{amount("KHR") ?? "0"}</td>
                <td>{items.reduce((sum, r) => (r.type === "CASH" ? sum : sum + r.count), 0)}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </section>
  );
}
type Change = (path: string, body: Record<string, unknown>, method?: string) => Promise<boolean>;
function Collectors({
  session,
  change,
  editable,
}: {
  session: Session;
  change: Change;
  editable: boolean;
}) {
  const { scope } = useEventContext();
  const path = session.id + "/assignments";
  const assigned = useQuery(collectionPages<Assignment>(scope, path));
  const people = useQuery(collectionQuery<{ staff: Staff }>(scope, "staff"));
  if (assigned.isError || people.isError)
    return <p role="alert">Staff unavailable. Check access and refresh.</p>;
  if (!assigned.data || !people.data) return <p role="status">Loading collectors…</p>;
  const staff = people.data.data.staff;
  const rows = assigned.data.data;
  const choices = staff.filter((p) => !rows.some((a) => a.userId === p.id));
  const version = { expectedVersion: session.version };
  const name = (person: Staff[number]) =>
    person.displayName +
    (staff.some((p) => p.id !== person.id && p.displayName === person.displayName)
      ? " · " + person.id.slice(0, 8)
      : "");
  return (
    <section className="wedding-panel wedding-section space-y-3">
      <h2>Collectors</h2>
      {rows.length === 0 && <p>No collectors assigned.</p>}
      {rows.map((row) => {
        const person = staff.find((p) => p.id === row.userId);
        return (
          <div key={row.id} className="flex flex-wrap items-center justify-between gap-2">
            <span>
              {person ? name(person) : "Ineligible collector · " + row.userId.slice(0, 8)}
            </span>
            {editable && (
              <button
                type="button"
                className="wedding-secondary"
                onClick={() => {
                  if (window.confirm("Remove this collector from " + session.name + "?"))
                    void change(path + "/" + row.id, version, "DELETE");
                }}
              >
                Remove
              </button>
            )}
          </div>
        );
      })}
      {editable &&
        session.status !== "CLOSED" &&
        (choices.length ? (
          <form
            className="flex flex-wrap gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              const userId = new FormData(e.currentTarget).get("userId");
              if (userId) void change(path, { ...version, userId });
            }}
          >
            <select name="userId" aria-label="Eligible collector" required defaultValue="">
              <option value="">Choose a collector</option>
              {choices.map((p) => (
                <option key={p.id} value={p.id}>
                  {name(p)}
                </option>
              ))}
            </select>
            <button className="wedding-secondary">Assign</button>
          </form>
        ) : (
          <p>No other eligible collectors for this wedding.</p>
        ))}
    </section>
  );
}
function FastEntry({ id }: { id: string }) {
  const { scope } = useEventContext();
  const options = useQuery(giftQuery<{ data: GiftFormOptions }>(scope, "options"));
  if (
    !options.isSuccess ||
    !options.data.data.active ||
    !options.data.data.sessions.some((s) => s.id === id)
  )
    return null;
  return (
    <Link
      className="wedding-primary"
      href={"/events/" + scope.eventId + "/gifts/new?sessionId=" + id}
    >
      Record gift
    </Link>
  );
}
function Lifecycle({
  session,
  change,
  active,
  editable,
  zone,
}: {
  session: Session;
  change: Change;
  active: boolean;
  editable: boolean;
  zone: string;
}) {
  const { status, id, version, name } = session;
  const body = { expectedVersion: version };
  const date = status === "CLOSED" ? session.closedAt : session.openedAt;
  return (
    <section className="wedding-panel wedding-section space-y-3">
      <div className="flex flex-wrap items-center gap-3">
        <h2>{name}</h2>
        <Badge status={status} />
      </div>
      {date && (
        <p>
          {status === "CLOSED" ? "Closed" : "Opened"}{" "}
          {new Intl.DateTimeFormat("en-GB", {
            timeZone: zone,
            dateStyle: "medium",
            timeStyle: "short",
          }).format(new Date(date))}{" "}
          · {zone}
        </p>
      )}
      <p>
        {active && status === "OPEN"
          ? "Assigned collectors can record gifts."
          : "Gift entry is unavailable."}{" "}
        {!editable
          ? "This wedding is read-only."
          : !active
            ? "Opening requires an active wedding."
            : ""}
      </p>
      {editable && status === "OPEN" && (
        <div className="flex flex-wrap gap-2">
          {active && <FastEntry id={id} />}
          <button
            className="wedding-secondary"
            onClick={() => {
              if (window.confirm("Close " + name + " and stop new gifts?"))
                void change(id + "/close", body);
            }}
          >
            Close session
          </button>
        </div>
      )}
      {active && status === "DRAFT" && (
        <button className="wedding-primary" onClick={() => void change(id + "/open", body)}>
          Open session
        </button>
      )}
      {active && status === "CLOSED" && (
        <form
          className="flex flex-wrap gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            void change(id + "/reopen", {
              ...body,
              reason: new FormData(e.currentTarget).get("reason"),
            });
          }}
        >
          <input
            aria-label="Reason for reopening"
            placeholder="Reason for reopening"
            name="reason"
            required
            pattern=".*\S.*"
            maxLength={500}
          />
          <button className="wedding-primary">Reopen session</button>
        </form>
      )}
    </section>
  );
}

export function Collection({ id }: { id: string }) {
  const { scope } = useEventContext();
  const client = useQueryClient();
  const current = useCurrentForm();
  const wedding = useQuery(detailsQuery(scope));
  const list = useQuery(
    collectionPages<Session>(scope, "list", scope.eventId === id && wedding.isSuccess),
  );
  const [selected, select] = useState("");
  const [message, announce] = useState("");
  const [saving, setSaving] = useState(false);
  const lock = useRef(false);
  const { register, handleSubmit, reset } = useForm<{ name: string }>();
  const refresh = () =>
    client.invalidateQueries({ queryKey: eventKey(scope, "collection").slice(0, 4) });
  const change: Change = async (path, body, method) => {
    if (lock.current) return false;
    lock.current = true;
    setSaving(true);
    announce("Saving…");
    try {
      const result = await saveSession(scope, path, body, method);
      if (!current()) return false;
      select(result.data.id);
      announce("Saved changes to " + result.data.name + ".");
      return true;
    } catch (error) {
      if (current())
        announce(
          error instanceof ReadError && error.status === 409
            ? "Session changed or action unavailable. Check the refreshed session before retrying."
            : error instanceof ReadError && error.status === 403
              ? "Access denied. Check your permissions."
              : error instanceof ReadError && error.status === 422
                ? "Check your input and try again."
                : "Save could not be confirmed. Check the session before retrying.",
        );
      return false;
    } finally {
      if (current()) {
        await Promise.all([
          refresh(),
          client.invalidateQueries({ queryKey: eventKey(scope, "gifts").slice(0, 4) }),
          wedding.refetch(),
        ]);
        lock.current = false;
        setSaving(false);
      }
    }
  };
  const rows = list.data?.data ?? [];
  const session =
    rows.find((s) => s.id === selected) ?? rows.find((s) => s.status === "OPEN") ?? rows[0];
  const event = wedding.data?.data;
  const editable = event?.status !== "ARCHIVED" && event?.status !== "CANCELLED";
  const error = wedding.error ?? list.error;
  return (
    <div className="collection-view space-y-5">
      <EventSubnav eventId={id} active="collection" />
      <div className="wedding-heading">
        <div>
          <p>{wedding.isSuccess && event?.title}</p>
          <h1>Collection sessions</h1>
        </div>
        <button
          className="wedding-secondary"
          disabled={saving}
          onClick={() => {
            announce("");
            void wedding.refetch();
            void refresh();
          }}
        >
          Refresh
        </button>
      </div>
      {message && <p role="status">{message}</p>}
      {error ? (
        <p role="alert">
          {error instanceof ReadError && error.status === 403
            ? "You do not have access to collection sessions."
            : "Sessions unavailable. Refresh to try again."}
        </p>
      ) : !event || !list.data || scope.eventId !== id ? (
        <p role="status">Loading sessions…</p>
      ) : (
        <fieldset className="desk-grid" disabled={saving} aria-busy={saving}>
          <aside className="wedding-panel wedding-section space-y-4">
            <h2>Sessions ({rows.length})</h2>
            {rows.map((s) => (
              <button
                className="desk-choice"
                type="button"
                key={s.id}
                aria-pressed={s.id === session?.id}
                onClick={() => {
                  select(s.id);
                  announce("");
                }}
              >
                <span>{s.name}</span>
                <Badge status={s.status} />
              </button>
            ))}
            {editable && (
              <form
                className="space-y-3"
                onSubmit={handleSubmit(async ({ name }) => {
                  if (await change("list", { name })) reset();
                })}
              >
                <label htmlFor="desk-name">New session</label>
                <input
                  id="desk-name"
                  {...register("name")}
                  maxLength={160}
                  placeholder="e.g. Reception desk"
                  required
                  pattern=".*\S.*"
                />
                <button className="wedding-primary">Create session</button>
              </form>
            )}
          </aside>
          {session ? (
            <div className="space-y-4" key={session.id + ":" + session.version}>
              <Lifecycle
                session={session}
                change={change}
                active={event.status === "ACTIVE"}
                editable={editable}
                zone={event.timezone}
              />
              {list.data.meta.canAssign && (
                <Collectors session={session} change={change} editable={editable} />
              )}
              {list.data.meta.canSummarize && <Totals id={session.id} />}
            </div>
          ) : (
            <section className="wedding-section wedding-panel">
              <h2>No sessions yet</h2>
              {editable && <p>Create a session to assign collectors.</p>}
            </section>
          )}
        </fieldset>
      )}
    </div>
  );
}
