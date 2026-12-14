"use client";

import Link from "next/link";

export interface EventSubnavProps {
  readonly eventId: string;
  readonly active: "overview" | "guests" | "groups" | "gifts";
}

/**
 * Accessible event-scoped navigation tabs across overview, guests, and categories/groups.
 */
export function EventSubnav({ eventId, active }: EventSubnavProps) {
  const base = `/events/${encodeURIComponent(eventId)}`;
  const tabs: ReadonlyArray<{
    readonly id: EventSubnavProps["active"];
    readonly label: string;
    readonly href: string;
  }> = [
    { id: "overview", label: "Overview", href: base },
    { id: "guests", label: "Guests", href: `${base}/guests` },
    { id: "groups", label: "Groups & Categories", href: `${base}/groups` },
    { id: "gifts", label: "Gifts", href: `${base}/gifts` },
  ];

  return (
    <nav aria-label="Wedding sections" className="flex flex-wrap gap-2">
      {tabs.map((tab) => {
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
