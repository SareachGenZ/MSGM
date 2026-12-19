"use client";
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useEventContext } from "@/components/events/query-boundary";
import { query, useCommand } from "@/lib/communications/queries";
import { labels, type Notice, type Preference, type Page } from "@/lib/communications/model";

function Preferences() {
  const { scope } = useEventContext(),
    cmd = useCommand();
  const settings = useQuery(query<{ data: Preference[] }>(scope, "preferences"));
  if (settings.isError) return <p role="alert">Preferences unavailable. Refresh to try again.</p>;
  if (!settings.data) return <p role="status">Loading preferences…</p>;
  return (
    <section className="wedding-panel">
      <header className="wedding-section">
        <h2>Notification preferences</h2>
        <p>
          Changes apply to future activity. Account invitations and password reset links are always
          handled by account security. Other emails depend on delivery being enabled.
        </p>
      </header>
      <div className="mail-settings">
        <span>Activity</span>
        <span>In-app</span>
        <span>Email</span>
      </div>
      {Object.entries(labels).map(([kind, name]) => (
        <div className="mail-settings mail-item" key={kind}>
          <strong>{name}</strong>
          {["IN_APP", "EMAIL"].map((channel) => {
            const row = settings.data.data.find((p) => p.channel === channel && p.kind === kind);
            if (
              !row ||
              (channel === "EMAIL" && ["USER_INVITATION", "PASSWORD_RESET"].includes(kind))
            )
              return <small key={channel}>Managed</small>;
            return (
              <button
                key={channel}
                role="switch"
                aria-label={name + " " + (channel === "EMAIL" ? "email" : "in-app")}
                aria-checked={row.enabled}
                className="mail-switch"
                disabled={cmd.busy}
                onClick={() =>
                  cmd.save(
                    "preferences",
                    { kind, channel, enabled: !row.enabled, expectedVersion: row.version },
                    "PATCH",
                  )
                }
              >
                <span />
              </button>
            );
          })}
        </div>
      ))}
      {cmd.error && <p role="alert">{cmd.error}</p>}
    </section>
  );
}
function Messages() {
  const { scope } = useEventContext(),
    cmd = useCommand();
  const [unread, setUnread] = useState(false),
    [after, setAfter] = useState("");
  const params = new URLSearchParams();
  if (unread) params.set("unread", "true");
  if (after) params.set("after", after);
  const list = useQuery(
    query<Page<Notice> & { meta: { unreadCount: number } }>(
      scope,
      "notifications" + (params.size ? "?" + params : ""),
    ),
  );
  const page = list.isSuccess ? list.data : null;
  async function mark(path: string) {
    if (await cmd.save(path, {})) setAfter("");
  }
  return (
    <section className="wedding-panel">
      <div className="wedding-filters">
        <h2 className="mr-auto" aria-live="polite">
          {page ? page.meta.unreadCount + " unread" : "Inbox"}
        </h2>
        <button
          className={unread ? "wedding-primary" : "wedding-secondary"}
          aria-pressed={unread}
          onClick={() => {
            setAfter("");
            setUnread(!unread);
          }}
        >
          Unread only
        </button>
        <button
          className="wedding-secondary"
          disabled={cmd.busy || !page?.meta.unreadCount}
          onClick={() => mark("notifications/read-all")}
        >
          Mark all as read
        </button>
      </div>
      {cmd.error && <p role="alert">{cmd.error}</p>}
      {list.isError ? (
        <p role="alert">
          Notifications unavailable.{" "}
          <button
            onClick={() => {
              setAfter("");
              void list.refetch();
            }}
          >
            Try again
          </button>
        </p>
      ) : !page ? (
        <p role="status" className="wedding-section">
          Loading notifications…
        </p>
      ) : (
        <>
          {!page.data.length && (
            <div className="wedding-empty">
              <h2>{unread ? "You're all caught up" : "No notifications yet"}</h2>
              <p>New activity will appear here.</p>
            </div>
          )}
          {page.data.map((row) => (
            <article key={row.id} className="mail-row mail-item" data-unread={!row.readAt}>
              <span aria-hidden="true" className="mail-dot" />
              <div className="flex-1 min-w-0">
                <strong>{row.message}</strong>
                <p>
                  <time dateTime={row.createdAt}>{new Date(row.createdAt).toLocaleString()}</time>
                </p>
              </div>
              {!row.readAt ? (
                <button
                  className="wedding-secondary"
                  disabled={cmd.busy}
                  onClick={() => mark("notifications/" + row.id + "/read")}
                >
                  Mark as read
                </button>
              ) : (
                <small>Read</small>
              )}
            </article>
          ))}
          {(after || page.meta.nextCursor) && (
            <footer className="wedding-footer">
              {after && <button onClick={() => setAfter("")}>Newest</button>}
              {page.meta.nextCursor && (
                <button onClick={() => setAfter(page.meta.nextCursor ?? "")}>
                  Older notifications
                </button>
              )}
            </footer>
          )}
        </>
      )}
    </section>
  );
}
export function NotificationInbox() {
  const [settings, setSettings] = useState(false);
  return (
    <div className="weddings">
      <header className="wedding-heading">
        <h1>Notifications</h1>
        <button className="wedding-secondary" onClick={() => setSettings(!settings)}>
          {settings ? "Back to inbox" : "Preferences"}
        </button>
      </header>
      {settings ? <Preferences /> : <Messages />}
    </div>
  );
}
