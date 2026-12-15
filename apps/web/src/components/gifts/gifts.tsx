"use client";
import { useSearchParams } from "next/navigation";
import Link from "next/link";
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import type { GiftFormOptions } from "@wgms/contracts";
import { EventSubnav } from "@/components/guests/event-subnav";
import { useEventContext } from "@/components/events/query-boundary";
import { detailsQuery } from "@/lib/events/queries";
import { guestDetailQuery } from "@/lib/guests/queries";
import { giftQuery } from "@/lib/gifts/queries";
import { giftValue, type Gift, type GiftPage } from "@/lib/gifts/model";
import { GiftForm } from "./gift-form";
import { GiftHistory } from "./gift-history";

function Notice({ retry }: { retry?: () => void }) {
  return (
    <div className="wedding-panel wedding-section" role={retry ? "alert" : "status"}>
      {retry ? (
        <>
          <h2>Gifts unavailable</h2>
          <p>Check your connection and access to this wedding.</p>
          <button className="wedding-secondary mt-4" onClick={retry}>
            Try again
          </button>
        </>
      ) : (
        "Loading gifts…"
      )}
    </div>
  );
}
function date(iso: string, zone: string) {
  return new Intl.DateTimeFormat("en-GB", {
    timeZone: zone,
    dateStyle: "medium",
    timeStyle: "short",
  }).format(new Date(iso));
}
function label(value: string) {
  return value[0] + value.slice(1).toLowerCase().replaceAll("_", " ");
}
export function Gifts({ id, view }: { id: string; view?: string }) {
  const { scope } = useEventContext();
  const wedding = useQuery(detailsQuery(scope));
  if (scope.eventId !== id || wedding.isError) return <Notice retry={wedding.refetch} />;
  if (!wedding.data) return <Notice />;
  const { title, timezone } = wedding.data.data;
  const base = "/events/" + id + "/gifts";
  return (
    <div className="gift-view space-y-5">
      <EventSubnav active="gifts" eventId={id} />
      {view && <Link href={base}>← All gifts</Link>}
      <div className="wedding-heading">
        <div>
          <small>{title}</small>
          <h1>{!view ? "Gifts" : view === "new" ? "Record a gift" : "Gift details"}</h1>
        </div>
      </div>
      {!view ? (
        <Directory base={base} zone={timezone} />
      ) : view === "new" ? (
        <NewGift base={base} />
      ) : (
        <Detail id={view} zone={timezone} />
      )}
    </div>
  );
}

function Directory({ base, zone }: { base: string; zone: string }) {
  const { scope } = useEventContext();
  const [search, setSearch] = useState("");
  const [q, setQ] = useState("");
  const [pages, setPages] = useState([""]);
  const cursor = pages.at(-1) ?? "";
  const result = useQuery(
    giftQuery<GiftPage>(
      scope,
      "list?" + new URLSearchParams({ ...(q ? { q } : {}), ...(cursor ? { cursor } : {}) }),
    ),
  );
  return (
    <>
      <div className="wedding-heading">
        <form
          className="gift-search"
          onSubmit={(e) => {
            e.preventDefault();
            setQ(search.trim());
            setPages([""]);
          }}
        >
          <input
            type="search"
            aria-label="Gift reference"
            placeholder="Search by gift reference"
            value={search}
            maxLength={80}
            onChange={(e) => setSearch(e.target.value)}
          />
          <button className="wedding-secondary">Search</button>
        </form>
        {!result.isError && result.data?.meta.canSubmit && (
          <Link className="wedding-primary" href={base + "/new"}>
            + Record gift
          </Link>
        )}
      </div>
      {result.isError ? (
        <Notice retry={result.refetch} />
      ) : !result.data ? (
        <Notice />
      ) : (
        <section className="wedding-panel">
          {!result.data.data.length ? (
            <div className="wedding-empty">
              <h2>{q ? "No matching gifts" : "No gifts yet"}</h2>
              <p>
                {q
                  ? "Try a different reference."
                  : "Gifts recorded for this wedding will appear here."}
              </p>
            </div>
          ) : (
            <>
              <div className="gift-row gift-head" aria-hidden="true">
                <span>Gift reference</span>
                <span>Collected · {zone}</span>
                <span>Value</span>
                <span>Status</span>
              </div>
              {result.data.data.map((g) => (
                <Link className="gift-row" href={base + "/" + g.id} key={g.id}>
                  <div>
                    <strong>{label(g.type)}</strong>
                    <small className="block">{g.reference}</small>
                    {result.data?.meta.pendingCorrectionGiftIds?.includes(g.id) && (
                      <small className="block font-semibold">Correction pending</small>
                    )}
                  </div>
                  <span>{date(g.collectedAt, zone)}</span>
                  <strong>{giftValue(g)}</strong>
                  <span className="wedding-status">{label(g.status)}</span>
                </Link>
              ))}
            </>
          )}
          {(cursor || result.data.meta.nextCursor) && (
            <div className="wedding-footer p-4">
              <button
                className="wedding-secondary"
                disabled={!cursor}
                onClick={() => setPages(pages.slice(0, -1))}
              >
                Previous
              </button>
              <span>Page {pages.length}</span>
              <button
                className="wedding-secondary"
                disabled={!result.data.meta.nextCursor}
                onClick={() => {
                  if (result.data.meta.nextCursor)
                    setPages([...pages, result.data.meta.nextCursor]);
                }}
              >
                Next
              </button>
            </div>
          )}
        </section>
      )}
    </>
  );
}
function NewGift({ base }: { base: string }) {
  const requested = useSearchParams().get("sessionId");
  const { scope } = useEventContext();
  const result = useQuery(giftQuery<{ data: GiftFormOptions }>(scope, "options"));
  if (!result.data) return <Notice retry={result.isError ? result.refetch : undefined} />;
  const available = result.data.data;
  const options =
    requested === null
      ? available
      : { ...available, sessions: available.sessions.filter((s) => s.id === requested) };
  if (requested !== null && !options.sessions.length)
    return (
      <p role="alert">
        This session is closed or unavailable. Return to Collection to choose a session.
      </p>
    );
  if (!options.active || !options.sessions.length)
    return (
      <section className="wedding-panel wedding-section">
        <h2>{options.active ? "No open collection session" : "This wedding is not active"}</h2>
        <p>Recording gifts requires an active wedding and an open session assigned to you.</p>
        <button className="wedding-secondary mt-4" onClick={() => result.refetch()}>
          Check again
        </button>
      </section>
    );
  return <GiftForm key={requested} base={base} options={options} />;
}
function Detail({ id, zone }: { id: string; zone: string }) {
  const { scope } = useEventContext();
  const result = useQuery(giftQuery<{ data: Gift }>(scope, id));
  const g = result.data?.data;
  const guest = useQuery(guestDetailQuery(scope, g?.guestId ?? ""));
  if (result.isError) return <Notice retry={result.refetch} />;
  if (!g) return <Notice />;
  return (
    <>
      <section className="wedding-panel wedding-section space-y-5">
        <div className="wedding-heading">
          <h2>
            {label(g.type)} · {giftValue(g)}
          </h2>
          <span className="wedding-status">{label(g.status)}</span>
        </div>
        <dl className="gift-grid">
          <div>
            <dt>Reference</dt>
            <dd>{g.reference}</dd>
          </div>
          <div>
            <dt>Guest</dt>
            <dd>
              {guest.isError ? (
                "Guest unavailable"
              ) : guest.data ? (
                <Link href={"/events/" + scope.eventId + "/guests/" + g.guestId}>
                  {guest.data.name}
                </Link>
              ) : (
                "Loading…"
              )}
            </dd>
          </div>
          <div>
            <dt>Collected · {zone}</dt>
            <dd>{date(g.collectedAt, zone)}</dd>
          </div>
          <div>
            <dt>Category</dt>
            <dd>{g.categoryName ?? "Uncategorized"}</dd>
          </div>
          {g.description && (
            <div>
              <dt>Description</dt>
              <dd>{g.description}</dd>
            </div>
          )}
        </dl>
      </section>
      <GiftHistory key={scope.partition + g.eventId + g.id} gift={g} zone={zone} />
    </>
  );
}
