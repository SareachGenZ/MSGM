"use client";

import Link from "next/link";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState, type FormEvent } from "react";
import { ReadError } from "@/lib/events/queries";
import { useEventContext } from "@/components/events/query-boundary";
import {
  saveCategoryAction,
  saveGroupAction,
  updateGroupMembershipAction,
} from "@/lib/guests/actions";
import {
  defaultGuestFilterState,
  type GuestCategoryItem,
  type GuestGroupItem,
} from "@/lib/guests/model";
import {
  guestAccessQuery,
  guestCategoriesQuery,
  guestGroupMembersQuery,
  guestGroupsQuery,
  guestListQuery,
} from "@/lib/guests/queries";
import { EventSubnav } from "./event-subnav";

/**
 * Event-scoped guest categories, groups, and same-event membership management view.
 */
export function GuestGroupsView({ id }: { readonly id: string }) {
  const { scope } = useEventContext();
  const queryClient = useQueryClient();
  const normalizedId = id.toLowerCase();
  const active = scope.eventId === normalizedId && !!scope.eventId;

  const [newCatName, setNewCatName] = useState("");
  const [newGroupName, setNewGroupName] = useState("");
  const [newGroupDesc, setNewGroupDesc] = useState("");
  const [selectedGroupId, setSelectedGroupId] = useState<string | null>(null);
  const [selectedGuestId, setSelectedGuestId] = useState("");
  const [actionError, setActionError] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const accessQuery = useQuery({ ...guestAccessQuery(scope), enabled: active });
  const perms = accessQuery.data?.permissions;
  const canManageGroups = !!perms?.canManageGroups;
  const canReadGuests = !!perms?.canRead;

  const categoriesQuery = useQuery(guestCategoriesQuery(scope, true, active && canManageGroups));
  const groupsQuery = useQuery(guestGroupsQuery(scope, {}, active && canManageGroups));
  const membersQuery = useQuery(
    guestGroupMembersQuery(scope, selectedGroupId, active && canManageGroups && !!selectedGroupId),
  );
  const eventGuestsQuery = useQuery({
    ...guestListQuery(scope, { ...defaultGuestFilterState, sort: "name_asc" }),
    enabled: active && canManageGroups && canReadGuests && !!selectedGroupId,
  });

  const back = <Link href={`/events/${normalizedId}`}>← Back to wedding</Link>;

  if (!active) {
    return (
      <div className="space-y-4">
        {back}
        <p role="alert">Wedding context unavailable.</p>
      </div>
    );
  }
  if (accessQuery.isPending) return <p role="status">Loading group permissions…</p>;
  if (accessQuery.isError || !accessQuery.data) {
    return (
      <div className="space-y-4">
        {back}
        <p role="alert">Unable to load wedding group access.</p>
      </div>
    );
  }
  if (!canManageGroups) {
    return (
      <div className="space-y-4">
        <div className="wedding-heading">
          <div>
            {back}
            <h1>Groups & Categories</h1>
          </div>
          <EventSubnav eventId={normalizedId} active="groups" />
        </div>
        <p role="alert">
          You need <code>groups.manage</code> permission in this wedding to view or edit categories
          and groups.
        </p>
      </div>
    );
  }

  const access = accessQuery.data;
  const locked = access.locked;
  const categories = categoriesQuery.data ?? [];
  const groups = groupsQuery.data?.data ?? [];
  const members = membersQuery.data ?? [];
  const memberGuestIds = new Set(members.map((m) => m.guestId));
  const availableGuests = (eventGuestsQuery.data?.data ?? []).filter(
    (g) => !g.archivedAt && !memberGuestIds.has(g.id),
  );
  const selectedGroup = groups.find((g) => g.id === selectedGroupId) ?? null;

  async function refreshAll() {
    await queryClient.invalidateQueries({ queryKey: ["weddings", scope.partition, scope.eventId] });
  }

  async function handleCreateCategory(e: FormEvent) {
    e.preventDefault();
    setActionError(null);
    setStatusMessage(null);
    setBusy(true);
    const res = await saveCategoryAction({
      mode: "create",
      eventId: normalizedId,
      values: { name: newCatName },
    });
    setBusy(false);
    if ("error" in res) {
      setActionError(res.error);
      return;
    }
    setNewCatName("");
    setStatusMessage(`Created category "${res.category?.name ?? ""}".`);
    await refreshAll();
  }

  async function handleToggleCategoryArchive(cat: GuestCategoryItem) {
    setActionError(null);
    setBusy(true);
    const res = await saveCategoryAction({
      mode: "update",
      eventId: normalizedId,
      categoryId: cat.id,
      expectedVersion: cat.version,
      archived: !cat.archivedAt,
    });
    setBusy(false);
    if ("error" in res) {
      setActionError(res.error);
      return;
    }
    await refreshAll();
  }

  async function handleDeleteCategory(cat: GuestCategoryItem) {
    setActionError(null);
    setBusy(true);
    const res = await saveCategoryAction({
      mode: "delete",
      eventId: normalizedId,
      categoryId: cat.id,
      expectedVersion: cat.version,
    });
    setBusy(false);
    if ("error" in res) {
      setActionError(res.error);
      return;
    }
    setStatusMessage(`Deleted unreferenced category "${cat.name}".`);
    await refreshAll();
  }

  async function handleCreateGroup(e: FormEvent) {
    e.preventDefault();
    setActionError(null);
    setStatusMessage(null);
    setBusy(true);
    const res = await saveGroupAction({
      mode: "create",
      eventId: normalizedId,
      values: { name: newGroupName, description: newGroupDesc },
    });
    setBusy(false);
    if ("error" in res) {
      setActionError(res.error);
      return;
    }
    setNewGroupName("");
    setNewGroupDesc("");
    if (res.group) setSelectedGroupId(res.group.id);
    setStatusMessage(`Created group "${res.group?.name ?? ""}".`);
    await refreshAll();
  }

  async function handleDeleteGroup(grp: GuestGroupItem) {
    setActionError(null);
    setBusy(true);
    const res = await saveGroupAction({
      mode: "delete",
      eventId: normalizedId,
      groupId: grp.id,
      expectedVersion: grp.version,
    });
    setBusy(false);
    if ("error" in res) {
      setActionError(res.error);
      return;
    }
    if (selectedGroupId === grp.id) setSelectedGroupId(null);
    setStatusMessage(`Deleted group "${grp.name}".`);
    await refreshAll();
  }

  async function handleAddMember(e: FormEvent) {
    e.preventDefault();
    if (!selectedGroupId || !selectedGuestId) return;
    setActionError(null);
    setBusy(true);
    const res = await updateGroupMembershipAction({
      mode: "add",
      eventId: normalizedId,
      groupId: selectedGroupId,
      guestId: selectedGuestId,
    });
    setBusy(false);
    if ("error" in res) {
      setActionError(res.error);
      return;
    }
    setSelectedGuestId("");
    await refreshAll();
  }

  async function handleRemoveMember(guestId: string) {
    if (!selectedGroupId) return;
    setActionError(null);
    setBusy(true);
    const res = await updateGroupMembershipAction({
      mode: "remove",
      eventId: normalizedId,
      groupId: selectedGroupId,
      guestId,
    });
    setBusy(false);
    if ("error" in res) {
      setActionError(res.error);
      return;
    }
    await refreshAll();
  }

  return (
    <div className="space-y-5">
      <div className="wedding-heading">
        <div>
          {back}
          <h1>Groups & Categories</h1>
          <p>{access.title}</p>
        </div>
        <EventSubnav eventId={normalizedId} active="groups" />
      </div>

      {locked && (
        <p role="status">This wedding is read-only; category and group edits are locked.</p>
      )}
      {statusMessage && (
        <p role="status" aria-live="polite">
          {statusMessage}
        </p>
      )}
      {actionError && <p role="alert">{actionError}</p>}

      <div className="grid gap-5 lg:grid-cols-2">
        <section className="wedding-panel wedding-section space-y-4">
          <h2>Guest categories</h2>
          {!locked && (
            <form className="flex flex-wrap gap-2" onSubmit={(e) => void handleCreateCategory(e)}>
              <label className="sr-only" htmlFor="new-category-name">
                New category name
              </label>
              <input
                id="new-category-name"
                type="text"
                maxLength={120}
                placeholder="e.g. Bride Family"
                value={newCatName}
                onChange={(e) => setNewCatName(e.target.value)}
                disabled={busy}
                className="flex-1"
              />
              <button
                type="submit"
                className="wedding-primary"
                disabled={busy || !newCatName.trim()}
              >
                Add category
              </button>
            </form>
          )}

          {categoriesQuery.isPending ? (
            <p role="status">Loading categories…</p>
          ) : categoriesQuery.isError ? (
            <p role="alert">
              {categoriesQuery.error instanceof ReadError ? "Unable to load categories." : "Error"}
            </p>
          ) : categories.length === 0 ? (
            <p>No categories created yet.</p>
          ) : (
            <ul className="space-y-2">
              {categories.map((cat) => (
                <li
                  key={cat.id}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[var(--border-subtle)] p-3"
                >
                  <div>
                    <strong>{cat.name}</strong>
                    {cat.archivedAt && <small>Archived</small>}
                  </div>
                  {!locked && (
                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        className="wedding-secondary"
                        disabled={busy}
                        onClick={() => void handleToggleCategoryArchive(cat)}
                      >
                        {cat.archivedAt ? "Restore" : "Archive"}
                      </button>
                      <button
                        type="button"
                        className="wedding-secondary"
                        disabled={busy}
                        onClick={() => void handleDeleteCategory(cat)}
                      >
                        Delete
                      </button>
                    </div>
                  )}
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className="wedding-panel wedding-section space-y-4">
          <h2>Guest groups</h2>
          {!locked && (
            <form className="grid gap-2" onSubmit={(e) => void handleCreateGroup(e)}>
              <input
                type="text"
                maxLength={120}
                aria-label="New group name"
                placeholder="Group name (e.g. VIP Table)"
                value={newGroupName}
                onChange={(e) => setNewGroupName(e.target.value)}
                disabled={busy}
              />
              <input
                type="text"
                maxLength={500}
                aria-label="Group description"
                placeholder="Optional description"
                value={newGroupDesc}
                onChange={(e) => setNewGroupDesc(e.target.value)}
                disabled={busy}
              />
              <button
                type="submit"
                className="wedding-primary justify-self-start"
                disabled={busy || !newGroupName.trim()}
              >
                Create group
              </button>
            </form>
          )}

          {groupsQuery.isPending ? (
            <p role="status">Loading groups…</p>
          ) : groups.length === 0 ? (
            <p>No groups created yet.</p>
          ) : (
            <ul className="space-y-2">
              {groups.map((grp) => (
                <li
                  key={grp.id}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[var(--border-subtle)] p-3"
                >
                  <div>
                    <strong>{grp.name}</strong>
                    <small>
                      {grp.memberCount} member(s){grp.description ? ` · ${grp.description}` : ""}
                    </small>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      className={
                        selectedGroupId === grp.id ? "wedding-primary" : "wedding-secondary"
                      }
                      onClick={() => {
                        setSelectedGroupId(grp.id);
                        setSelectedGuestId("");
                      }}
                    >
                      Members
                    </button>
                    {!locked && (
                      <button
                        type="button"
                        className="wedding-secondary"
                        disabled={busy}
                        onClick={() => void handleDeleteGroup(grp)}
                      >
                        Delete
                      </button>
                    )}
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>

      {selectedGroup && (
        <section className="wedding-panel wedding-section space-y-4" aria-label="Group members">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2>Members of {selectedGroup.name}</h2>
              <p>Same-event active guests only.</p>
            </div>
            <button
              type="button"
              className="wedding-secondary"
              onClick={() => setSelectedGroupId(null)}
            >
              Close members
            </button>
          </div>

          {!locked && canReadGuests && (
            <form className="flex flex-wrap gap-2" onSubmit={(e) => void handleAddMember(e)}>
              <label className="sr-only" htmlFor="add-member-select">
                Choose active guest to add
              </label>
              <select
                id="add-member-select"
                value={selectedGuestId}
                onChange={(e) => setSelectedGuestId(e.target.value)}
                disabled={busy || availableGuests.length === 0}
                className="min-w-60 flex-1"
              >
                <option value="">
                  {availableGuests.length === 0
                    ? "No unassigned active guests in this list"
                    : "Select a guest to add…"}
                </option>
                {availableGuests.map((g) => (
                  <option key={g.id} value={g.id}>
                    {g.name}
                    {g.phone ? ` (${g.phone})` : ""}
                  </option>
                ))}
              </select>
              <button type="submit" className="wedding-primary" disabled={busy || !selectedGuestId}>
                Add to group
              </button>
            </form>
          )}

          {membersQuery.isPending ? (
            <p role="status">Loading members…</p>
          ) : members.length === 0 ? (
            <p>No guests in this group yet.</p>
          ) : (
            <ul className="space-y-2">
              {members.map((m) => (
                <li
                  key={m.id}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[var(--border-subtle)] p-3"
                >
                  <div>
                    <Link href={`/events/${normalizedId}/guests/${m.guestId}`}>
                      <strong>{m.name}</strong>
                    </Link>
                    <small>
                      {m.phone || m.email || "No contact"}
                      {m.archivedAt ? " · Archived" : ""}
                    </small>
                  </div>
                  {!locked && (
                    <button
                      type="button"
                      className="wedding-secondary"
                      disabled={busy}
                      onClick={() => void handleRemoveMember(m.guestId)}
                    >
                      Remove
                    </button>
                  )}
                </li>
              ))}
            </ul>
          )}
        </section>
      )}
    </div>
  );
}
