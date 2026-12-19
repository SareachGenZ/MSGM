"use client";
import { useState, type FormEvent } from "react";
import { useQuery } from "@tanstack/react-query";
import { GIFT_STATUSES, GIFT_TYPES, CURRENCY_CODES } from "@wgms/contracts";
import { useEventContext } from "@/components/events/query-boundary";
import { EventSubnav } from "@/components/guests/event-subnav";
import { detailsQuery, ReadError } from "@/lib/events/queries";
import { amount, filters, groups, type Filters, type Report } from "@/lib/reports/model";
import { reportAccess, reportQuery } from "@/lib/reports/queries";
import { ExportPanel } from "./export-panel";

const size = 12;
const labels: Record<string, string> = {
  groupBy: "Group by",
  currency: "Currency",
  type: "Gift type",
  status: "Status",
  from: "From",
  to: "Through",
  q: "Gift category",
  categoryId: "Gift category ID",
  guestCategoryId: "Guest category ID",
  guestId: "Guest ID",
  collectorId: "Collector ID",
};
const drill: Record<string, string> = {
  category: "categoryId",
  guestCategory: "guestCategoryId",
  guest: "guestId",
  collector: "collectorId",
};
const label = (v: string) => v.charAt(0) + v.slice(1).toLowerCase().replaceAll("_", " ");
const groupName = (key: string) => groups[key as keyof typeof groups];

function FilterForm({ applied, apply }: { applied: Filters; apply: (next: Filters) => void }) {
  const [error, setError] = useState("");
  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const values: Filters = {};
    for (const [key, value] of new FormData(e.currentTarget)) {
      if (typeof value === "string" && value.trim()) values[key] = value.trim();
    }
    if (values.from && values.to && values.from > values.to)
      return setError("Choose an end date on or after the start date.");
    if (!filters.safeParse(values).success)
      return setError("Check the dates and use complete IDs from the report.");
    setError("");
    apply(values);
  }
  return (
    <form className="wedding-panel report-filters screen-only" onSubmit={submit}>
      <div className="report-fields">
        <label>
          Group by
          <select name="groupBy" defaultValue={applied.groupBy ?? "event"}>
            {Object.entries(groups).map(([key, value]) => (
              <option key={key} value={key}>
                {value}
              </option>
            ))}
          </select>
        </label>
        {Object.entries({ status: GIFT_STATUSES, type: GIFT_TYPES, currency: CURRENCY_CODES }).map(
          ([name, choices]) => (
            <label key={name}>
              {labels[name]}
              <select name={name} defaultValue={applied[name] ?? ""}>
                <option value="">All</option>
                {choices.map((v) => (
                  <option key={v} value={v}>
                    {name === "currency" ? v : label(v)}
                  </option>
                ))}
              </select>
            </label>
          ),
        )}
        {["from", "to"].map((k) => (
          <label key={k}>
            {labels[k]}
            <input name={k} type="date" defaultValue={applied[k]} />
          </label>
        ))}
      </div>
      <details open={Object.values(drill).some((k) => !!applied[k]) || !!applied.q}>
        <summary>Category, guest and collector</summary>
        <div className="report-fields">
          {["q", ...Object.values(drill)].map((k) => (
            <label key={k}>
              {labels[k]}
              <input
                name={k}
                defaultValue={applied[k]}
                placeholder={k === "q" ? "Search by name" : "Optional ID"}
                maxLength={k === "q" ? 100 : 36}
              />
            </label>
          ))}
        </div>
      </details>
      {error && <p role="alert">{error}</p>}
      <div className="report-actions">
        <button className="wedding-primary">Apply filters</button>
        <button
          type="reset"
          className="wedding-secondary"
          onClick={() => {
            setError("");
            apply({});
          }}
        >
          Reset
        </button>
      </div>
    </form>
  );
}

function Breakdown({
  report,
  applied,
  offset,
  move,
  apply,
}: {
  report: Report;
  applied: Filters;
  offset: number;
  move: (n: number) => void;
  apply: (next: Filters) => void;
}) {
  const group = applied.groupBy ?? "event";
  const field = drill[group];
  const visible = Object.entries(applied).filter(([key]) => key !== "groupBy");
  const page = 1 + offset / size;
  return (
    <>
      <div className="report-totals">
        {(["USD", "KHR"] as const).map((unit) => (
          <div key={unit} className="wedding-panel">
            <span>Verified cash · {unit}</span>
            <strong>{amount(report.verifiedCash[unit])}</strong>
          </div>
        ))}
        <div className="wedding-panel">
          <span>Verified gifts</span>
          <strong>{report.verifiedCount.toLocaleString("en-US")}</strong>
        </div>
      </div>
      <section className="wedding-panel report-breakdown">
        <div className="report-caption">
          <h2>Breakdown by {groupName(group).toLowerCase()}</h2>
          <p>
            {visible.length
              ? visible
                  .map(
                    ([k, v]) => labels[k] + " · " + (k === "status" || k === "type" ? label(v) : v),
                  )
                  .join("  /  ")
              : "All records"}{" "}
            · Page {page}
          </p>
          <p>Totals include all matching pages. Estimates are separate from verified cash.</p>
        </div>
        {!report.rows.length ? (
          <p className="report-caption">No gifts match these filters.</p>
        ) : (
          <div
            className="report-scroll"
            role="region"
            aria-label="Gift totals by status"
            tabIndex={0}
          >
            <table>
              <thead>
                <tr>
                  {[
                    groupName(group),
                    "Status",
                    "Type",
                    "Currency",
                    "Gifts",
                    "Verified cash",
                    "Estimates",
                    "Unpriced",
                  ].map((h) => (
                    <th key={h} scope="col">
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {report.rows.map((row, i) => {
                  const value = row.dimension;
                  return (
                    <tr key={i}>
                      <th scope="row">
                        {group === "event" ? (
                          "Wedding total"
                        ) : value && field ? (
                          <button
                            title="Filter to this group"
                            onClick={() => apply({ ...applied, [field]: value })}
                          >
                            {value}
                          </button>
                        ) : (
                          (value ?? "Unassigned")
                        )}
                      </th>
                      <td>
                        <span className="report-badge" data-status={row.status}>
                          {label(row.status)}
                        </span>
                      </td>
                      <td>{label(row.type)}</td>
                      <td>{row.currency ?? "—"}</td>
                      <td>{row.count}</td>
                      <td>{row.verifiedAmount ? amount(row.verifiedAmount) : "—"}</td>
                      <td>{row.estimateAmount ? amount(row.estimateAmount) : "—"}</td>
                      <td>{row.unknownEstimates || "—"}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
        <div className="report-pagination screen-only">
          <button
            className="wedding-secondary"
            disabled={!offset}
            onClick={() => move(Math.max(0, offset - size))}
          >
            Previous
          </button>
          <span aria-live="polite">Page {page}</span>
          <button
            className="wedding-secondary"
            disabled={report.nextOffset === null}
            onClick={() => move(report.nextOffset ?? offset)}
          >
            Next
          </button>
        </div>
      </section>
    </>
  );
}

export function Reports({ id }: { id: string }) {
  const { scope } = useEventContext();
  const access = useQuery(reportAccess(scope));
  const wedding = useQuery(detailsQuery(scope));
  const [applied, setApplied] = useState<Filters>({});
  const [offset, move] = useState(0);
  const [denied, deny] = useState(false);
  const allowed = scope.eventId === id && access.isSuccess && access.data.read && !denied;
  const path =
    "summary?" + new URLSearchParams({ ...applied, limit: String(size), offset: String(offset) });
  const report = useQuery({ ...reportQuery<Report>(scope, path, allowed), refetchInterval: 60000 });
  const apply = (next: Filters) => {
    setApplied(next);
    move(0);
  };
  const blocked =
    denied ||
    (access.isSuccess && !access.data.read) ||
    (report.error instanceof ReadError && [401, 403, 404].includes(report.error.status));
  const data = allowed && report.isSuccess ? report.data : null;
  const stale = data?.freshness.status === "STALE";
  const stamp = (iso: string) =>
    new Date(iso).toLocaleString("en-GB", { timeZone: data?.timezone });
  const selection = JSON.stringify(applied);
  return (
    <div className="report-view">
      <EventSubnav eventId={id} active="reports" />
      <div className="wedding-heading">
        <div>
          <span className="report-kicker">
            {wedding.isSuccess ? wedding.data.data.title : "Wedding · " + id}
          </span>
          <h1>Gift report</h1>
        </div>
        {data && (
          <div className="report-actions screen-only">
            <button
              className="wedding-secondary"
              disabled={report.isFetching}
              onClick={() => void report.refetch()}
            >
              {report.isFetching ? "Refreshing…" : "Refresh"}
            </button>
            <button className="wedding-secondary" onClick={() => window.print()}>
              Print page
            </button>
          </div>
        )}
      </div>
      {blocked ? (
        <p role="alert">
          You no longer have access to this report. Reload the wedding to check your permissions.
        </p>
      ) : access.isError ? (
        <p role="alert">
          Could not check permissions.{" "}
          <button onClick={() => void access.refetch()}>Try again</button>
        </p>
      ) : !allowed ? (
        <p role="status">Checking report access…</p>
      ) : (
        <>
          <FilterForm key={selection} applied={applied} apply={apply} />
          {report.isError ? (
            <p role="alert">
              Report unavailable.{" "}
              <button className="wedding-secondary" onClick={() => void report.refetch()}>
                Try again
              </button>
            </p>
          ) : !data ? (
            <p role="status">Loading report…</p>
          ) : (
            <>
              <div className="report-fresh" data-stale={stale} role={stale ? "alert" : "status"}>
                <strong>
                  {stale
                    ? "Verified cash differs from the gift ledger. Exports are paused."
                    : "Wedding cash totals match the ledger. Other records may still be updating."}
                </strong>
                <span>
                  Checked {stamp(data.freshness.checkedAt)} · {data.timezone} ·{" "}
                  {data.freshness.lastGiftAppliedAt
                    ? "Last gift update " + stamp(data.freshness.lastGiftAppliedAt)
                    : "No gift updates received"}
                </span>
              </div>
              <Breakdown
                report={data}
                applied={applied}
                offset={offset}
                move={move}
                apply={apply}
              />
            </>
          )}
          {access.data.export && (
            <div hidden={!data}>
              <ExportPanel
                key={selection}
                filters={applied}
                timezone={data?.timezone ?? wedding.data?.data.timezone ?? "UTC"}
                stale={!data || stale}
                onDenied={() => deny(true)}
              />
            </div>
          )}
        </>
      )}
    </div>
  );
}
