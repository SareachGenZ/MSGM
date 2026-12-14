import type { ReactNode } from "react";
import { EventQueryBoundary } from "@/components/events/query-boundary";
import { AppShell } from "@/components/shell/app-shell";
import { filterVisibleNavItems } from "@/components/shell/nav-config";
import { requireProtectedSession } from "@/lib/auth/bff-session";

export const dynamic = "force-dynamic";

export default async function ProtectedLayout({ children }: Readonly<{ children: ReactNode }>) {
  const { user, platformPermissions, cachePartition } = await requireProtectedSession();
  const navItems = filterVisibleNavItems(platformPermissions);

  return (
    <div data-theme={user.theme}>
      <EventQueryBoundary partition={cachePartition}>
        <AppShell user={{ id: user.id, displayName: user.displayName }} navItems={navItems}>
          {children}
        </AppShell>
      </EventQueryBoundary>
    </div>
  );
}
