"use client";

import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import { flexRender, getCoreRowModel, useReactTable, type ColumnDef } from "@tanstack/react-table";
import { useMemo, useState, type FormEvent } from "react";
import { ReadError } from "@/lib/events/queries";
import { useEventContext } from "@/components/events/query-boundary";
import {
  ACTUAL_ATTENDANCE_VALUES,
  EXPECTED_ATTENDANCE_VALUES,
  actualAttendanceLabels,
  defaultGuestFilterState,
  expectedAttendanceLabels,
  type ActualAttendance,
  type DuplicateGuestHint,
  type ExpectedAttendance,
  type GuestFilterState,
  type GuestItem,
  type GuestSort,
} from "@/lib/guests/model";
import {
  guestAccessQuery,
  guestCategoriesQuery,
  guestGroupsQuery,
  guestListQuery,
} from "@/lib/guests/queries";
import { EventSubnav } from "./event-subnav";
import { GuestForm } from "./guest-form";
import { GuestImportExport } from "./guest-import-export";

function buildGuestColumns(eventId: string): ColumnDef<GuestItem>[] {
  return [
    {
      header: "Guest",
      accessorKey: "name",
      cell: ({ row: { original: g } }) => (
        <Link href={`/events/${eventId}/guests/${g.id}`} prefetch={false}>
          <strong>{g.name}</strong>
          <small>
            {g.phone || g.email || "No phone/email"}
            {g.archivedAt ? " · Archived" : ""}
          </small>
        </Link>
      ),
    },
    {
      header: "Category & groups",
      id: "taxonomy",
      cell: ({ row: { original: g } }) => (
        <div>
          <div>{g.categoryName || "Uncategorized"}</div>
          {g.groups.length > 0 && <small>{g.groups.map((grp) => grp.name).join(", ")}</small>}
        </div>
      ),
    },
    {
      header: "Expected RSVP",
      accessorKey: "expectedAttendanceStatus",
      cell: ({ row: { original: g } }) => (
        <span
          className="wedding-status"
          data-status={
            g.expectedAttendanceStatus === "ACCEPTED"
              ? "ACTIVE"
              : g.expectedAttendanceStatus === "DECLINED"
                ? "CANCELLED"
                : g.expectedAttendanceStatus === "MAYBE"
                  ? "UPCOMING"
                  : undefined
          }
        >
          {expectedAttendanceLabels[g.expectedAttendanceStatus]}
          {g.companionCount > 0 ? ` (+${g.companionCount})` : ""}
        </span>
      ),
    },
    {
      header: "Actual",
      accessorKey: "actualAttendanceStatus",
      cell: ({ row: { original: g } }) => (
        <span>
          {actualAttendanceLabels[g.actualAttendanceStatus]}
          {g.actualAttendanceCount !== null ? ` (${g.actualAttendanceCount})` : ""}
        </span>
      ),
    },
  ];
}

/**
 * Mobile-first, event-scoped guest directory with search, filters, pagination,
 * inline create form, and CSV import/export workflows.
 */
export function GuestDirectory({ id }: { readonly id: string }) {
  const { scope } = useEventContext();
  const normalizedId = id.toLowerCase();
  const active = scope.eventId === normalizedId && !!scope.eventId;

  const [draftQ, setDraftQ] = useState("");
  const [filters, setFilters] = useState<GuestFilterState>(defaultGuestFilterState);
  const [showCreate, setShowCreate] = useState(false);
  const [showImport, setShowImport] = useState(false);
  const [banner, setBanner] = useState<{
    readonly text: string;
    readonly hints: readonly DuplicateGuestHint[];
  } | null>(null);

  const accessQuery = useQuery({ ...guestAccessQuery(scope), enabled: active });
  const perms = accessQuery.data?.permissions;
  const canReadGuests = !!perms?.canRead;
  const canManageGroups = !!perms?.canManageGroups;

  const listQuery = useQuery({
    ...guestListQuery(scope, filters),
    enabled: active && canReadGuests,
  });
  const categoriesQuery = useQuery(guestCategoriesQuery(scope, false, active && canManageGroups));
  const groupsQuery = useQuery(guestGroupsQuery(scope, {}, active && canManageGroups));

  const items = useMemo(() => listQuery.data?.data ?? [], [listQuery.data]);
  const nextCursor = listQuery.data?.meta.nextCursor ?? null;
  const columns = useMemo(() => buildGuestColumns(normalizedId), [normalizedId]);

  const table = useReactTable({
    data: items,
    columns,
    getRowId: (row) => row.id,
    getCoreRowModel: getCoreRowModel(),
    manualPagination: true,
    manualFiltering: true,
  });

  const unavailable = (
    <div className="space-y-4">
      <Link href="/events">← Wedding events</Link>
      <p role="alert">
        Guests are unavailable for this wedding. Check your access or choose another event.
      </p>
    </div>
  );

  if (!active) return unavailable;
  if (accessQuery.isPending) return <p role="status">Loading wedding guest access…</p>;
  if (accessQuery.isError) {
    if (accessQuery.error instanceof ReadError && [403, 404].includes(accessQuery.error.status)) {
      return unavailable;
    }
    return (
      <p role="alert">
        Unable to load guest access.{" "}
        <button type="button" onClick={() => void accessQuery.refetch()}>
          Retry
        </button>
      </p>
    );
  }
  if (!accessQuery.data || !canReadGuests) return unavailable;

  const access = accessQuery.data;

  function applyFilters(patch: Partial<GuestFilterState>) {
    setFilters((prev) => ({ ...prev, ...patch, cursor: undefined }));
  }

  function submitSearch(e: FormEvent) {
    e.preventDefault();
    applyFilters({ q: draftQ.trim() });
  }

  return (
    <div className="space-y-5">
      <div className="wedding-heading">
        <div>
          <Link href={`/events/${normalizedId}`}>← {access.title}</Link>
          <h1>Guests</h1>
          <p>Search, filter, organize, import, and export event guests.</p>
        </div>
        <EventSubnav eventId={normalizedId} active="guests" />
      </div>

      {access.locked && (
        <p role="status">
          This wedding is read-only ({access.status.toLowerCase()}). Guest edits and imports are
          locked.
        </p>
      )}

      {banner && (
        <div role="status" aria-live="polite" className="wedding-panel wedding-section space-y-1">
          <strong>{banner.text}</strong>
          {banner.hints.length > 0 && (
            <p>
              Advisory duplicate candidates:{" "}
              {banner.hints.map((h) => `${h.name} (${h.matchReasons.join("/")})`).join("; ")}
            </p>
          )}
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="wedding-actions">
          {perms?.canWrite && !access.locked && (
            <button
              type="button"
              className="wedding-primary"
              aria-expanded={showCreate}
              onClick={() => {
                setShowCreate((v) => !v);
                setShowImport(false);
              }}
            >
              {showCreate ? "Hide add form" : "+ Add guest"}
            </button>
          )}
          {perms?.canImport && !access.locked && (
            <button
              type="button"
              className="wedding-secondary"
              aria-expanded={showImport}
              onClick={() => {
                setShowImport((v) => !v);
                setShowCreate(false);
              }}
            >
              {showImport ? "Hide CSV import" : "Import CSV"}
            </button>
          )}
        </div>
        <GuestImportExport
          eventId={normalizedId}
          locked={access.locked}
          canImport={!!perms?.canImport}
          canExport={!!perms?.canExport}
          filters={filters}
          showImportPanel={showImport}
        />
      </div>

      {showCreate && perms?.canWrite && !access.locked && (
        <GuestForm
          eventId={normalizedId}
          categories={categoriesQuery.data ?? []}
          onCancel={() => setShowCreate(false)}
          onSaved={(guest, hints) => {
            setShowCreate(false);
            setBanner({
              text: `Saved guest "${guest.name}".`,
              hints,
            });
          }}
        />
      )}

      <section
        className="wedding-panel wedding-section space-y-4"
        aria-label="Search and filter guests"
      >
        <form className="wedding-filters" onSubmit={submitSearch}>
          <label className="sr-only" htmlFor="guest-search-input">
            Search guests by name, phone, or email
          </label>
          <input
            id="guest-search-input"
            type="search"
            placeholder="Search name, phone, or email…"
            value={draftQ}
            onChange={(e) => setDraftQ(e.target.value)}
          />
          <button type="submit" className="wedding-primary">
            Search
          </button>
          {(filters.q ||
            filters.categoryId ||
            filters.groupId ||
            filters.expectedAttendanceStatus ||
            filters.actualAttendanceStatus ||
            filters.includeArchived ||
            filters.cursor) && (
            <button
              type="button"
              className="wedding-secondary"
              onClick={() => {
                setDraftQ("");
                setFilters(defaultGuestFilterState);
              }}
            >
              Clear filters
            </button>
          )}
        </form>

        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
          {canManageGroups && (
            <>
              <label>
                <span>Category</span>
                <select
                  value={filters.categoryId}
                  onChange={(e) => applyFilters({ categoryId: e.target.value })}
                >
                  <option value="">All categories</option>
                  {(categoriesQuery.data ?? []).map((cat) => (
                    <option key={cat.id} value={cat.id}>
                      {cat.name}
                    </option>
                  ))}
                </select>
              </label>

              <label>
                <span>Group</span>
                <select
                  value={filters.groupId}
                  onChange={(e) => applyFilters({ groupId: e.target.value })}
                >
                  <option value="">All groups</option>
                  {(groupsQuery.data?.data ?? []).map((grp) => (
                    <option key={grp.id} value={grp.id}>
                      {grp.name}
                    </option>
                  ))}
                </select>
              </label>
            </>
          )}

          <label>
            <span>Expected RSVP</span>
            <select
              value={filters.expectedAttendanceStatus}
              onChange={(e) =>
                applyFilters({
                  expectedAttendanceStatus: e.target.value as ExpectedAttendance | "",
                })
              }
            >
              <option value="">All RSVP states</option>
              {EXPECTED_ATTENDANCE_VALUES.map((val) => (
                <option key={val} value={val}>
                  {expectedAttendanceLabels[val]}
                </option>
              ))}
            </select>
          </label>

          <label>
            <span>Actual attendance</span>
            <select
              value={filters.actualAttendanceStatus}
              onChange={(e) =>
                applyFilters({
                  actualAttendanceStatus: e.target.value as ActualAttendance | "",
                })
              }
            >
              <option value="">All attendance</option>
              {ACTUAL_ATTENDANCE_VALUES.map((val) => (
                <option key={val} value={val}>
                  {actualAttendanceLabels[val]}
                </option>
              ))}
            </select>
          </label>

          <label>
            <span>Sort order</span>
            <select
              value={filters.sort}
              onChange={(e) => applyFilters({ sort: e.target.value as GuestSort })}
            >
              <option value="createdAt_desc">Newest added</option>
              <option value="name_asc">Name (A-Z)</option>
            </select>
          </label>
        </div>

        <label className="inline-flex min-h-11 cursor-pointer items-center gap-2 text-sm">
          <input
            type="checkbox"
            checked={filters.includeArchived}
            onChange={(e) => applyFilters({ includeArchived: e.target.checked })}
          />
          <span>Include archived guests</span>
        </label>
      </section>

      {listQuery.isPending ? (
        <p role="status">Loading guests…</p>
      ) : listQuery.isError ? (
        <p role="alert">
          Unable to load guests.{" "}
          <button type="button" onClick={() => void listQuery.refetch()}>
            Retry
          </button>
        </p>
      ) : items.length === 0 ? (
        <section className="wedding-panel wedding-empty">
          <h2>No matching guests</h2>
          <p>Adjust your search filters or add your first guest to this wedding.</p>
        </section>
      ) : (
        <>
          <section className="wedding-panel hidden md:block">
            <table aria-label="Wedding guests">
              <thead>
                {table.getHeaderGroups().map((group) => (
                  <tr key={group.id}>
                    {group.headers.map((header) => (
                      <th scope="col" key={header.id}>
                        {flexRender(header.column.columnDef.header, header.getContext())}
                      </th>
                    ))}
                  </tr>
                ))}
              </thead>
              <tbody>
                {table.getRowModel().rows.map((row) => (
                  <tr key={row.id}>
                    {row.getVisibleCells().map((cell) => (
                      <td key={cell.id}>
                        {flexRender(cell.column.columnDef.cell, cell.getContext())}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </section>

          <ul className="grid gap-3 md:hidden" aria-label="Wedding guests mobile cards">
            {items.map((g) => (
              <li key={g.id} className="wedding-panel wedding-section space-y-2">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <Link href={`/events/${normalizedId}/guests/${g.id}`} prefetch={false}>
                      <strong>{g.name}</strong>
                    </Link>
                    <small>{g.phone || g.email || "No contact info"}</small>
                  </div>
                  <span className="wedding-status">
                    {expectedAttendanceLabels[g.expectedAttendanceStatus]}
                  </span>
                </div>
                <div className="flex flex-wrap gap-2 text-xs text-[var(--text-muted)]">
                  <span>{g.categoryName || "Uncategorized"}</span>
                  {g.groups.length > 0 && (
                    <span>· {g.groups.map((grp) => grp.name).join(", ")}</span>
                  )}
                  <span>· {actualAttendanceLabels[g.actualAttendanceStatus]}</span>
                  {g.archivedAt && <span>· Archived</span>}
                </div>
              </li>
            ))}
          </ul>

          {(filters.cursor || nextCursor) && (
            <div className="wedding-footer">
              {filters.cursor && (
                <button
                  type="button"
                  className="wedding-secondary"
                  onClick={() => setFilters((prev) => ({ ...prev, cursor: undefined }))}
                >
                  Back to first page
                </button>
              )}
              {nextCursor && (
                <button
                  type="button"
                  className="wedding-primary"
                  onClick={() => setFilters((prev) => ({ ...prev, cursor: nextCursor }))}
                >
                  Next page
                </button>
              )}
            </div>
          )}
        </>
      )}
    </div>
  );
}
