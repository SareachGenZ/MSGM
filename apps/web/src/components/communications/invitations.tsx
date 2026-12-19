"use client";
import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEventContext } from "@/components/events/query-boundary";
import { EventSubnav } from "@/components/guests/event-subnav";
import { detailsQuery } from "@/lib/events/queries";
import { guestDetailQuery, guestListQuery } from "@/lib/guests/queries";
import { defaultGuestFilterState } from "@/lib/guests/model";
import { query, invitationAccess, useCommand } from "@/lib/communications/queries";
import type { Invitation, Receipt, Page, Access } from "@/lib/communications/model";
import { Rsvp } from "./rsvp";

function GuestName({ id, allowed }: { id: string; allowed: boolean }) {
  const { scope } = useEventContext();
  const guest = useQuery({ ...guestDetailQuery(scope, id), enabled: allowed, staleTime: 30000 });
  return (
    <strong>{allowed && guest.isSuccess ? guest.data.name : "Guest " + id.slice(0, 8)}</strong>
  );
}
function Reference({ result, close }: { result: Receipt; close: () => void }) {
  return (
    <section
      className="wedding-panel wedding-section mail-row"
      aria-label="New invitation reference"
    >
      {result.qrRows && (
        <svg
          role="img"
          aria-label="Invitation QR code"
          viewBox="0 0 37 37"
          width="185"
          height="185"
          shapeRendering="crispEdges"
        >
          <rect width="37" height="37" fill="white" />
          {result.qrRows.map((line, y) =>
            [...line].map(
              (bit, x) =>
                bit === "1" && (
                  <rect key={x} x={4 + x} y={4 + y} width="1" height="1" fill="black" />
                ),
            ),
          )}
        </svg>
      )}
      <div className="min-w-0 flex-1">
        <h2>Invitation reference</h2>
        {result.reference ? (
          <>
            <p>
              Save this code now. It identifies the invitation and cannot be used to submit an RSVP.
            </p>
            <code className="block my-3 select-all">{result.reference}</code>
          </>
        ) : (
          <p>This invitation already exists. Replace the reference to get a new code.</p>
        )}
        <button className="wedding-secondary" onClick={close}>
          Dismiss
        </button>
      </div>
    </section>
  );
}
function Create({ onCreated }: { onCreated: (r: Receipt) => void }) {
  const { scope } = useEventContext(),
    cmd = useCommand();
  const [search, setSearch] = useState(""),
    [cursor, setCursor] = useState<string>();
  const guests = useQuery(guestListQuery(scope, { ...defaultGuestFilterState, q: search, cursor }));
  return (
    <form
      className="wedding-section grid gap-3"
      onSubmit={async (e) => {
        e.preventDefault();
        const form = new FormData(e.currentTarget);
        const expiry = String(form.get("expiry"));
        const result = await cmd.save<Receipt>(String(scope.eventId), {
          guestId: form.get("guest"),
          expiresAt: expiry ? new Date(expiry).toISOString() : null,
        });
        if (result) onCreated(result);
      }}
    >
      <label>
        Search guests
        <input
          type="search"
          placeholder="Guest name"
          value={search}
          onChange={(e) => {
            setSearch(e.target.value);
            setCursor(undefined);
          }}
        />
      </label>
      <label>
        Guest
        <select
          name="guest"
          required
          key={search + cursor}
          defaultValue=""
          disabled={!guests.isSuccess}
        >
          <option value="" disabled>
            {guests.isPending
              ? "Loading guests…"
              : guests.data?.data.length
                ? "Choose a guest"
                : "No matching guests"}
          </option>
          {guests.isSuccess &&
            guests.data.data.map((g) => (
              <option key={g.id} value={g.id}>
                {g.name} · {g.id.slice(0, 8)}
              </option>
            ))}
        </select>
      </label>
      {guests.isError && <p role="alert">Guest list unavailable.</p>}
      <div className="flex gap-2">
        {cursor && (
          <button type="button" onClick={() => setCursor(undefined)}>
            First guests
          </button>
        )}
        {guests.data?.meta.nextCursor && (
          <button type="button" onClick={() => setCursor(guests.data.meta.nextCursor ?? undefined)}>
            More guests
          </button>
        )}
      </div>
      <label>
        Expiry (optional, local time)
        <input name="expiry" type="datetime-local" />
      </label>
      {cmd.error && <p role="alert">{cmd.error}</p>}
      <button
        className="wedding-primary"
        disabled={cmd.busy || !guests.isSuccess || !guests.data.data.length}
      >
        Create draft
      </button>
    </form>
  );
}

function Controls({
  item,
  access,
  locked,
  onIssued,
}: {
  item: Invitation;
  access: Access;
  locked: boolean;
  onIssued: (r?: Receipt) => void;
}) {
  const cmd = useCommand(),
    [message, setMessage] = useState("");
  const path = item.eventId + "/" + item.id;
  const expired = !!item.expiresAt && Date.parse(item.expiresAt) <= Date.now();
  const writable = !locked && !item.revokedAt;
  const status = item.deliverySummaryStatus;
  async function act(action: string) {
    const send = action === "send" || action === "resend";
    if (
      !send &&
      !window.confirm(
        action === "cancel"
          ? "Cancel this invitation and revoke its code?"
          : "Invalidate the current code and return this invitation to draft?",
      )
    )
      return;
    setMessage("");
    const result = await cmd.save<Receipt>(path + "/" + action, {
      expectedVersion: item.version,
      ...(send ? { channel: "EMAIL" } : {}),
    });
    if (result) {
      if (action === "rotate-reference") onIssued(result);
      if (action === "cancel") onIssued();
      setMessage(
        send
          ? "Email queued. Check delivery status for confirmation."
          : action === "cancel"
            ? "Invitation cancelled."
            : "Reference replaced.",
      );
    }
  }
  return (
    <div className="mail-controls">
      <p>
        Created {new Date(item.createdAt).toLocaleString()} ·{" "}
        {item.expiresAt
          ? (expired ? "Expired " : "Expires ") + new Date(item.expiresAt).toLocaleString()
          : "No expiry"}
      </p>
      {writable && (
        <fieldset disabled={cmd.busy} className="wedding-actions">
          {!expired && (
            <>
              {status !== "QUEUED" && (
                <button
                  className="wedding-primary"
                  onClick={() => act(status === "DRAFT" ? "send" : "resend")}
                >
                  {status === "DRAFT" ? "Send email" : "Resend email"}
                </button>
              )}
              <button className="wedding-secondary" onClick={() => act("rotate-reference")}>
                Replace code
              </button>
            </>
          )}
          <button className="wedding-danger" onClick={() => act("cancel")}>
            Cancel invitation
          </button>
        </fieldset>
      )}
      {message && <p role="status">{message}</p>}
      {cmd.error && <p role="alert">{cmd.error}</p>}
      {access.read && <Rsvp path={path} writable={writable && !expired && access.write} />}
    </div>
  );
}

export function Invitations({ id }: { id: string }) {
  const { scope } = useEventContext(),
    client = useQueryClient();
  const access = useQuery(invitationAccess(scope)),
    event = useQuery(detailsQuery(scope));
  const [filter, setFilter] = useState(""),
    [after, setAfter] = useState(""),
    [open, setOpen] = useState(""),
    [create, setCreate] = useState(false),
    [issued, setIssued] = useState<Receipt>();
  const permissions = access.data?.data;
  const params = new URLSearchParams();
  if (filter && permissions?.read) params.set("rsvp", filter);
  if (after) params.set("after", after);
  const rows = useQuery({
    ...query<Page<Invitation>>(scope, id + (params.size ? "?" + params : "")),
    enabled: scope.eventId === id && access.isSuccess && permissions?.manage,
  });
  if (scope.eventId !== id || event.isError || access.isError)
    return <p role="alert">Wedding access unavailable. Reload to try again.</p>;
  if (!event.data || !permissions) return <p role="status">Checking access…</p>;
  if (!permissions.manage)
    return <p role="alert">You do not have permission to manage invitations.</p>;
  const locked = ["ARCHIVED", "CANCELLED"].includes(event.data.data.status);
  function reset() {
    setAfter("");
    setOpen("");
    setIssued(undefined);
  }
  return (
    <>
      <header className="wedding-heading">
        <div>
          <small>{event.data.data.title}</small>
          <h1>Invitations &amp; RSVP</h1>
        </div>
        {!locked && permissions.guests && (
          <button
            className="wedding-primary"
            aria-expanded={create}
            onClick={() => {
              setCreate(!create);
              setIssued(undefined);
            }}
          >
            {create ? "Close form" : "+ New invitation"}
          </button>
        )}
      </header>
      <EventSubnav eventId={id} active="invitations" />
      {locked && <p role="status">This wedding is read-only.</p>}
      {create && !locked && permissions.guests && (
        <section className="wedding-panel">
          <Create
            onCreated={(r) => {
              reset();
              setFilter("");
              setCreate(false);
              setIssued(r);
              setOpen(r.id);
            }}
          />
        </section>
      )}
      {issued && <Reference result={issued} close={() => setIssued(undefined)} />}
      <section className="wedding-panel">
        <div className="wedding-filters">
          <h2 className="mr-auto">Guest invitations</h2>
          {permissions.read && (
            <select
              aria-label="Filter by RSVP"
              value={filter}
              onChange={(e) => {
                reset();
                setFilter(e.target.value);
              }}
            >
              <option value="">All invitations</option>
              <option value="ALL">All active RSVPs</option>
              <option value="PENDING">Pending</option>
              <option value="ATTENDING">Accepted</option>
              <option value="NOT_ATTENDING">Declined</option>
              <option value="MAYBE">Maybe</option>
            </select>
          )}
          <button
            className="wedding-secondary"
            onClick={() => client.invalidateQueries({ queryKey: ["communications"] })}
          >
            Refresh
          </button>
        </div>
        {rows.isError ? (
          <p role="alert">Invitations unavailable. Refresh to try again.</p>
        ) : !rows.data ? (
          <p className="wedding-section" role="status">
            Loading invitations…
          </p>
        ) : (
          <>
            {!rows.data.data.length && (
              <div className="wedding-empty">
                <h2>{filter || after ? "No matching invitations" : "No invitations yet"}</h2>
                <p>
                  {filter || after
                    ? "Try a different filter."
                    : "Create a draft for a guest to get started."}
                </p>
              </div>
            )}
            {rows.data.data.map((item) => (
              <article key={item.id} className="mail-item">
                <button
                  className="mail-row w-full text-left"
                  aria-expanded={open === item.id}
                  onClick={() => {
                    setOpen(open === item.id ? "" : item.id);
                    setIssued(undefined);
                  }}
                >
                  <span className="min-w-0 flex-1">
                    <GuestName id={item.guestId} allowed={permissions.guests} />
                    <small className="block">
                      #{item.id.slice(0, 8)} · {new Date(item.createdAt).toLocaleDateString()}
                    </small>
                  </span>
                  {item.rsvp && (
                    <span>
                      {item.rsvp.label} · {item.rsvp.attendeeCount} attending
                    </span>
                  )}
                  <span className="mail-badge" data-state={item.deliverySummaryStatus}>
                    {item.deliverySummaryStatus.toLowerCase()}
                  </span>
                  <span aria-hidden="true">{open === item.id ? "−" : "+"}</span>
                </button>
                {open === item.id && (
                  <Controls item={item} access={permissions} locked={locked} onIssued={setIssued} />
                )}
              </article>
            ))}
            {(after || rows.data.meta.nextCursor) && (
              <footer className="wedding-footer">
                {after && <button onClick={reset}>First page</button>}
                {rows.data.meta.nextCursor && (
                  <button
                    onClick={() => {
                      reset();
                      setAfter(rows.data.meta.nextCursor ?? "");
                    }}
                  >
                    Next page
                  </button>
                )}
              </footer>
            )}
          </>
        )}
      </section>
    </>
  );
}
