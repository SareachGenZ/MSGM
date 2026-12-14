"use client";
import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import { labels } from "@/lib/events/model";
import { detailsQuery, ReadError } from "@/lib/events/queries";
import { WeddingEditor } from "./editor";
import { Lifecycle } from "./lifecycle";
import { useEventContext } from "./query-boundary";
import { EventSubnav } from "@/components/guests/event-subnav";

export function WeddingDetails({ id, edit }: { id: string; edit: boolean }) {
  const { scope } = useEventContext();
  const active = scope.eventId === id.toLowerCase() && !!scope.eventId;
  const query = useQuery({ ...detailsQuery(scope), enabled: active });
  const back = <Link href="/events">← Wedding events</Link>;
  const unavailable = (
    <>
      {back}
      <p role="alert">Wedding unavailable. Check your access or choose another wedding.</p>
    </>
  );

  if (!active) return unavailable;
  if (query.isPending) return <p role="status">Loading wedding...</p>;
  if (query.isError) {
    if (query.error instanceof ReadError && [403, 404].includes(query.error.status))
      return unavailable;
    return (
      <>
        {back}
        <p role="alert">
          Unable to load this wedding. <button onClick={() => void query.refetch()}>Retry</button>
        </p>
      </>
    );
  }
  const result = query.data;
  const { data: w, meta } = result;
  if (w.id !== id.toLowerCase()) return unavailable;
  const locked = w.status === "ARCHIVED" || w.status === "CANCELLED";
  const editable = meta.canEdit && !locked;
  if (edit && editable) return <WeddingEditor event={w} key={w.id + w.version} />;
  const date = new Intl.DateTimeFormat("en-GB", {
    dateStyle: "full",
    timeStyle: "short",
    timeZone: w.timezone,
  }).format(new Date(w.startsAt));
  return (
    <>
      {back}
      <div className="wedding-heading">
        <div>
          <h1>{w.title}</h1>
          <p>{w.coupleNames.join(" & ")}</p>
        </div>
        <div className="wedding-actions">
          <EventSubnav eventId={id.toLowerCase()} active="overview" />
          {editable && (
            <Link className="wedding-primary" href={"/events/" + id + "?edit=1"}>
              Edit wedding
            </Link>
          )}
        </div>
      </div>
      <section className="wedding-panel wedding-section">
        <div className="flex flex-wrap items-center gap-3">
          <h2>Wedding details</h2>
          <span className="wedding-status" data-status={w.status}>
            {labels[w.status]}
          </span>
        </div>
        {locked && <p role="status">This wedding is read-only.</p>}
        <dl>
          {[
            ["Date and time", date],
            ["Time zone", w.timezone.replaceAll("_", " ")],
            ["Venue", w.venue],
            ["Location", w.location],
            ["Contact", w.contact],
            ["Description", w.description],
          ].map(([name, value]) => (
            <div key={name}>
              <dt>{name}</dt>
              <dd>{value || "Not provided"}</dd>
            </div>
          ))}
        </dl>
      </section>
      {meta.canTransition && (
        <Lifecycle
          key={w.id + w.version}
          id={id}
          status={w.status}
          version={w.version}
          archiveReady={meta.archiveReady}
        />
      )}
    </>
  );
}
