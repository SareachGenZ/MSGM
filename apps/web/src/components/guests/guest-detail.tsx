"use client";

import Link from "next/link";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { ReadError } from "@/lib/events/queries";
import { useCurrentForm, useEventContext } from "@/components/events/query-boundary";
import { archiveGuestAction } from "@/lib/guests/actions";
import {
  actualAttendanceLabels,
  expectedAttendanceLabels,
  type DuplicateGuestHint,
} from "@/lib/guests/model";
import { guestAccessQuery, guestCategoriesQuery, guestDetailQuery } from "@/lib/guests/queries";
import { EventSubnav } from "./event-subnav";
import { GuestForm } from "./guest-form";

/**
 * Event-scoped guest detail, edit form, and archive control.
 */
export function GuestDetailView({
  eventId,
  guestId,
}: {
  readonly eventId: string;
  readonly guestId: string;
}) {
  const { scope } = useEventContext();
  const queryClient = useQueryClient();
  const isCurrent = useCurrentForm();
  const normalizedEventId = eventId.toLowerCase();
  const normalizedGuestId = guestId.toLowerCase();
  const active = scope.eventId === normalizedEventId && !!scope.eventId;

  const [editing, setEditing] = useState(false);
  const [archiving, setArchiving] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [savedHints, setSavedHints] = useState<DuplicateGuestHint[] | null>(null);

  const accessQuery = useQuery({ ...guestAccessQuery(scope), enabled: active });
  const perms = accessQuery.data?.permissions;
  const canRead = !!perms?.canRead;

  const detailQuery = useQuery({
    ...guestDetailQuery(scope, normalizedGuestId),
    enabled: active && canRead,
  });
  const categoriesQuery = useQuery(
    guestCategoriesQuery(scope, true, active && !!perms?.canManageGroups),
  );

  const backLink = <Link href={`/events/${normalizedEventId}/guests`}>← Back to guests</Link>;
  const unavailable = (
    <div className="space-y-4">
      {backLink}
      <p role="alert">
        Guest unavailable for this wedding. Check your access or choose another record.
      </p>
    </div>
  );

  if (!active) return unavailable;
  if (accessQuery.isPending || (canRead && detailQuery.isPending)) {
    return <p role="status">Loading guest profile…</p>;
  }
  if (accessQuery.isError || detailQuery.isError) {
    const err = accessQuery.error ?? detailQuery.error;
    if (err instanceof ReadError && [403, 404].includes(err.status)) return unavailable;
    return (
      <div className="space-y-4">
        {backLink}
        <p role="alert">
          Unable to load guest profile.{" "}
          <button
            type="button"
            onClick={() => {
              void accessQuery.refetch();
              void detailQuery.refetch();
            }}
          >
            Retry
          </button>
        </p>
      </div>
    );
  }

  const access = accessQuery.data;
  const guest = detailQuery.data;
  if (!access || !canRead || !guest || guest.eventId !== normalizedEventId) {
    return unavailable;
  }

  const canModify = !!perms?.canWrite && !access.locked && !guest.archivedAt;
  const canArchive = !!perms?.canArchive && !access.locked && !guest.archivedAt;

  async function handleArchive() {
    if (!guest) return;
    setActionError(null);
    setArchiving(true);
    const res = await archiveGuestAction({
      eventId: normalizedEventId,
      guestId: guest.id,
      expectedVersion: guest.version,
    });
    if (!isCurrent()) return;
    setArchiving(false);
    if ("error" in res) {
      setActionError(res.error);
      return;
    }
    await queryClient.invalidateQueries({ queryKey: ["weddings", scope.partition, scope.eventId] });
  }

  if (editing && canModify) {
    return (
      <div className="space-y-4">
        {backLink}
        <GuestForm
          eventId={normalizedEventId}
          guest={guest}
          categories={categoriesQuery.data ?? []}
          onCancel={() => setEditing(false)}
          onSaved={(_updated, hints) => {
            setEditing(false);
            setSavedHints(hints);
          }}
        />
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <div className="wedding-heading">
        <div>
          {backLink}
          <h1>{guest.name}</h1>
          <p>{guest.relationship || "Wedding guest"}</p>
        </div>
        <div className="wedding-actions">
          <EventSubnav eventId={normalizedEventId} active="guests" />
          {canModify && (
            <button type="button" className="wedding-primary" onClick={() => setEditing(true)}>
              Edit guest
            </button>
          )}
        </div>
      </div>

      {savedHints && savedHints.length > 0 && (
        <p role="status" aria-live="polite">
          Saved. Advisory duplicate candidates: {savedHints.map((h) => h.name).join(", ")}.
        </p>
      )}
      {actionError && <p role="alert">{actionError}</p>}

      <section className="wedding-panel wedding-section">
        <div className="flex flex-wrap items-center gap-3">
          <h2>Guest profile</h2>
          <span className="wedding-status">v{guest.version}</span>
          {guest.archivedAt && (
            <span className="wedding-status" data-status="CANCELLED">
              Archived
            </span>
          )}
        </div>

        <dl>
          {[
            ["Phone", guest.phone],
            ["Email", guest.email],
            ["Address", guest.address],
            ["Category", guest.categoryName || "Uncategorized"],
            ["Groups", guest.groups.map((g) => g.name).join(", ") || "None assigned"],
            ["Relationship", guest.relationship],
            [
              "Expected RSVP (D16)",
              `${expectedAttendanceLabels[guest.expectedAttendanceStatus]} (${guest.companionCount} companions)`,
            ],
            [
              "Actual attendance (D16)",
              `${actualAttendanceLabels[guest.actualAttendanceStatus]}${guest.actualAttendanceCount !== null ? ` (${guest.actualAttendanceCount})` : ""}`,
            ],
            ["Notes", guest.notes],
          ].map(([label, val]) => (
            <div key={label}>
              <dt>{label}</dt>
              <dd>{val || "Not provided"}</dd>
            </div>
          ))}
        </dl>
      </section>

      {canArchive && (
        <section className="wedding-panel wedding-section flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2>Archive guest record</h2>
            <p>Archived guests remain preserved for audit and historical gift integrity.</p>
          </div>
          <button
            type="button"
            className="wedding-danger border border-[var(--border-subtle)] bg-[var(--surface-muted)]"
            disabled={archiving}
            onClick={() => void handleArchive()}
          >
            {archiving ? "Archiving…" : "Archive guest"}
          </button>
        </section>
      )}
    </div>
  );
}
