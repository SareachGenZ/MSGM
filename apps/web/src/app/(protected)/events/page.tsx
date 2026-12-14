import Link from "next/link";
import { requireServerSession } from "@/lib/auth/bff-session";
import { directory } from "@/lib/events/directory";
import { labels, statuses } from "@/lib/events/model";
import { WeddingTable } from "@/components/events/directory";

export const dynamic = "force-dynamic";
export default async function EventsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const session = await requireServerSession("/events");
  const params = await searchParams;
  const { items, q, status, next } = await directory(session.accessToken, params);
  const canCreate = session.platformPermissions.includes("events.create");
  const filtered = !!(q || status || params.after);
  return (
    <>
      <div className="wedding-heading">
        <div>
          <Link href="/dashboard">Dashboard</Link>
          <h1>Wedding events</h1>
        </div>
        {canCreate && (
          <Link className="wedding-primary" href="/events/new" prefetch={false}>
            ＋ New wedding
          </Link>
        )}
      </div>
      <section className="wedding-panel">
        <form className="wedding-filters" action="/events" key={JSON.stringify(params)}>
          <input
            type="search"
            name="q"
            maxLength={120}
            aria-label="Search wedding titles"
            placeholder="Search wedding titles"
            defaultValue={q}
          />
          <select name="status" defaultValue={status || ""} aria-label="Filter by status">
            <option value="">All statuses</option>
            {statuses.map((s) => (
              <option value={s} key={s}>
                {labels[s]}
              </option>
            ))}
          </select>
          <button className="wedding-secondary">Search</button>
          {filtered && <Link href="/events">Reset</Link>}
        </form>
        {items.length ? (
          <WeddingTable items={items} />
        ) : (
          <div className="wedding-empty">
            <svg
              viewBox="0 0 128 88"
              width="128"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              aria-hidden="true"
            >
              <circle cx="50" cy="52" r="27" />
              <circle cx="78" cy="52" r="27" />
              <path d="M50 24 39 12 44 6H56L61 12Z M39 12H61 M46 12 50 24 54 12 M97 6V20 M90 13H104 M112 22V30 M108 26H116" />
            </svg>
            <h2>{filtered ? "No matches on this page" : "No weddings yet"}</h2>
            <p>
              {filtered
                ? "Try a different title or status."
                : canCreate
                  ? "Create your first wedding to start planning."
                  : "Weddings will appear here when you’re assigned to them."}
            </p>
          </div>
        )}
        {next && (
          <div className="wedding-footer">
            <Link href={next}>Next page →</Link>
          </div>
        )}
      </section>
    </>
  );
}
