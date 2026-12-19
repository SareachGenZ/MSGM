"use client";

import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import { useEventContext } from "@/components/events/query-boundary";
import { reportAccess } from "@/lib/reports/queries";
import { invitationAccess } from "@/lib/communications/queries";

export interface EventSubnavProps {
  readonly eventId: string;
  readonly active:
    | "overview"
    | "guests"
    | "groups"
    | "invitations"
    | "gifts"
    | "collection"
    | "verification"
    | "reports";
}

/**
 * Accessible event-scoped navigation tabs across overview, guests, and categories/groups.
 */
export function EventSubnav({ eventId, active }: EventSubnavProps) {
  const base = `/events/${encodeURIComponent(eventId)}`;
  const { scope } = useEventContext();
  const access = useQuery(reportAccess(scope));
  const invites = useQuery(invitationAccess(scope));
  const tabs: ReadonlyArray<{
    readonly id: EventSubnavProps["active"];
    readonly label: string;
    readonly href: string;
  }> = [
    { id: "overview", label: "Overview", href: base },
    { id: "guests", label: "Guests", href: `${base}/guests` },
    { id: "invitations", label: "Invitations & RSVP", href: `${base}/invitations` },
    { id: "groups", label: "Groups & Categories", href: `${base}/groups` },
    { id: "collection", label: "Collection", href: `${base}/collection` },
    { id: "gifts", label: "Gifts", href: `${base}/gifts` },
    { id: "verification", label: "Verification", href: `${base}/verification` },
    { id: "reports", label: "Reports", href: `${base}/reports` },
  ];

  return (
    <nav aria-label="Wedding sections" className="flex flex-wrap gap-2">
      {tabs.map((tab) => {
        if (
          tab.id === "invitations" &&
          (scope.eventId !== eventId || !invites.isSuccess || !invites.data.data.manage)
        )
          return null;
        if (
          tab.id === "reports" &&
          (scope.eventId !== eventId || !access.isSuccess || !access.data.read)
        )
          return null;
        const isCurrent = tab.id === active;
        return (
          <Link
            key={tab.id}
            href={tab.href}
            aria-current={isCurrent ? "page" : undefined}
            className={isCurrent ? "wedding-primary" : "wedding-secondary"}
          >
            {tab.label}
          </Link>
        );
      })}
    </nav>
  );
}
