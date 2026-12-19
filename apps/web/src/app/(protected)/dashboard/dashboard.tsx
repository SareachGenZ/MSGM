"use client";
import Link from "next/link";
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useEventContext } from "@/components/events/query-boundary";
import { read, eventKey, ReadError } from "@/lib/events/queries";
import { labels } from "@/lib/events/model";
import {
  series,
  type Metrics,
  type Unit,
  type Gifts,
  type WeddingChoice,
} from "@/lib/events/dashboard";

function Failure({ error, retry }: { error: unknown; retry: () => void }) {
  const denied = error instanceof ReadError && [403, 404].includes(error.status);
  return (
    <p className="dash-panel" role="alert">
      {denied
        ? "You don’t have dashboard access for this wedding."
        : "Dashboard data is unavailable."}{" "}
      <button onClick={retry}>Retry</button>
    </p>
  );
}
export function Dashboard() {
  const { scope } = useEventContext();
  const [selected, select] = useState("");
  const weddings = useQuery({
    queryKey: eventKey(scope, "overview"),
    gcTime: 0,
    queryFn: ({ signal }) => read<WeddingChoice[]>(scope.partition, "overview", signal),
  });
  const items = weddings.data ?? [];
  const current = selected ? items.find((w) => w.id === selected) : items[0];
  return (
    <div className="dash">
      <header>
        <div>
          <h1>Dashboard</h1>
          {weddings.isSuccess && (
            <p>
              <Link href="/events">
                {items.length} wedding{items.length === 1 ? "" : "s"}
              </Link>{" "}
              ·{" "}
              <Link href="/events?status=UPCOMING">
                {items.filter((w) => w.status === "UPCOMING").length} upcoming
              </Link>
            </p>
          )}
        </div>
        {weddings.isSuccess && items.length > 0 && (
          <label>
            Wedding overview
            <select value={current?.id ?? ""} onChange={(e) => select(e.target.value)}>
              {!current && (
                <option value="" disabled>
                  Choose a wedding
                </option>
              )}
              {items.map((w) => (
                <option key={w.id} value={w.id}>
                  {w.title} · {labels[w.status]}
                </option>
              ))}
            </select>
          </label>
        )}
      </header>
      {weddings.isPending ? (
        <p role="status">Loading weddings…</p>
      ) : weddings.isError ? (
        <Failure error={weddings.error} retry={() => weddings.refetch()} />
      ) : current ? (
        <Overview key={current.id} id={current.id} />
      ) : (
        <p role="status">
          {items.length ? "Choose another wedding." : "No weddings available."}{" "}
          <Link href="/events">View events</Link>
        </p>
      )}
    </div>
  );
}

function Overview({ id }: { id: string }) {
  const { scope } = useEventContext();
  const query = useQuery({
    queryKey: eventKey({ ...scope, eventId: id }, "dashboard"),
    gcTime: 0,
    queryFn: ({ signal }) => read<Metrics>(scope.partition, id + "?view=dashboard", signal),
  });
  if (query.isError) return <Failure error={query.error} retry={() => query.refetch()} />;
  if (query.isPending || query.isFetching) return <p role="status">Loading wedding overview…</p>;
  const { guests, gifts, timezone, checkedAt } = query.data;
  const formatter = new Intl.DateTimeFormat("en-GB", {
    timeZone: timezone,
    dateStyle: "medium",
    timeStyle: "short",
  });
  const time = (iso: string) => formatter.format(new Date(iso));
  return (
    <>
      <header>
        <p>
          Checked {time(checkedAt)} · {timezone.replaceAll("_", " ")}
        </p>
        <button onClick={() => query.refetch()}>Refresh</button>
      </header>
      {!guests && !gifts && <p>No dashboard metrics are available for your role.</p>}
      {gifts && (
        <>
          <dl className="dash-stats">
            {gifts.verifiedCash && (
              <>
                <Stat name="Verified USD" value={gifts.verifiedCash.USD} />
                <Stat name="Verified KHR" value={gifts.verifiedCash.KHR} />
              </>
            )}
            <Stat name="Awaiting verification" value={gifts.awaitingVerification} />
            <Stat name="All gifts" value={gifts.records} />
          </dl>
          <p className="dash-note">
            Gift data may be delayed.{" "}
            {gifts.freshness.lastGiftAppliedAt
              ? "Last update " + time(gifts.freshness.lastGiftAppliedAt) + "."
              : "No gift updates yet."}{" "}
            {gifts.verifiedCash && (
              <Link href={"/events/" + id + "/reports"}>Check report totals</Link>
            )}
          </p>
        </>
      )}
      <div className="dash-grid">
        {gifts && <Trend gifts={gifts} />}
        <div className="dash-stack">
          {guests && (
            <section className="dash-panel">
              <h2>Guests</h2>
              <dl>
                <Stat name="Registered" value={guests.registered} />
                <Stat name="Confirmed" value={guests.confirmed} />
                <Stat name="Pending RSVP" value={guests.pendingRsvps} />
              </dl>
              <p>Based on expected attendance in the guest register.</p>
            </section>
          )}
          {gifts && (
            <section className="dash-panel">
              <h2>Gift records</h2>
              <dl>
                <Stat name="Cash" value={gifts.cash} />
                <Stat name="Physical" value={gifts.physical} />
                <Stat name="Other" value={gifts.records - gifts.cash - gifts.physical} />
                <Stat name="Verified across all types" value={gifts.verified} />
              </dl>
            </section>
          )}
        </div>
      </div>
      {gifts && (
        <div className="dash-lists">
          <section className="dash-panel">
            <h2>Recent collections</h2>
            {!gifts.recentCollections.length && <p>No collections yet.</p>}
            <ul>
              {gifts.recentCollections.map((g) => (
                <li key={g.giftId}>
                  <span>
                    {title(g.type)} · {title(g.status)}
                  </span>
                  <time dateTime={g.collectedAt}>{time(g.collectedAt)}</time>
                </li>
              ))}
            </ul>
          </section>
          <section className="dash-panel">
            <h2>Recent activity</h2>
            {!gifts.recentActivity.length && <p>No updates yet.</p>}
            <ul>
              {gifts.recentActivity.map((g) => (
                <li key={g.giftId}>
                  <span>
                    Gift {g.giftId.slice(0, 8)} · {title(g.status)}
                  </span>
                  <time dateTime={g.appliedAt}>{time(g.appliedAt)}</time>
                </li>
              ))}
            </ul>
          </section>
        </div>
      )}
    </>
  );
}
function title(text: string) {
  return text[0] + text.slice(1).toLowerCase().replaceAll("_", " ");
}
function Stat({ name, value }: { name: string; value: string | number }) {
  return (
    <div>
      <dt>{name}</dt>
      <dd>{value}</dd>
    </div>
  );
}
function Trend({ gifts }: { gifts: Gifts }) {
  const [unit, setUnit] = useState<Unit>("records");
  const rows = series(gifts, unit);
  const label = unit === "records" ? "Gift count" : "Verified " + unit;
  return (
    <section className="dash-panel">
      <header>
        <h2>Collection trend</h2>
        {gifts.verifiedCash && (
          <select
            aria-label="Trend metric"
            value={unit}
            onChange={(e) => setUnit(e.target.value as Unit)}
          >
            <option value="records">Gift count</option>
            <option value="USD">Verified USD</option>
            <option value="KHR">Verified KHR</option>
          </select>
        )}
      </header>
      {!rows.length ? (
        <p>No gifts recorded yet.</p>
      ) : (
        <div className="dash-chart" tabIndex={0} role="region" aria-label="Daily collections">
          <table>
            <caption>{label} by collection day · Newest first</caption>
            <tbody>
              {rows.reverse().map((r) => (
                <tr key={r.date}>
                  <th scope="row">{r.date}</th>
                  <td>
                    <span aria-hidden="true">
                      <i style={{ width: r.width + "%" }} />
                    </span>
                    <strong>{r.value}</strong>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
