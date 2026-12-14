"use client";

import { useEventContext } from "@/components/events/query-boundary";
import { EventSelector } from "@/components/events/selector";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useState, type ReactNode } from "react";
import { Button } from "@wgms/ui";
import type { ShellNavItem } from "@/components/shell/nav-config";

export interface AppShellUser {
  readonly id: string;
  readonly displayName: string;
}

export interface AppShellProps {
  readonly user: AppShellUser;
  readonly navItems: readonly ShellNavItem[];
  readonly children: ReactNode;
}

const SECTION_TITLES: Readonly<Record<ShellNavItem["section"], string>> = {
  workspace: "Main",
  admin: "Administration",
  account: "Account",
};

function BrandLogoMark() {
  return (
    <span
      aria-hidden="true"
      className="inline-flex size-9 shrink-0 items-center justify-center rounded-[10px] bg-gradient-to-br from-[#e15cf3] to-[#37437d] text-xs font-extrabold tracking-tight text-white shadow-xs"
    >
      W
    </span>
  );
}

function NavIcon({ id }: { readonly id: string }) {
  const cls = "size-4 shrink-0";
  switch (id) {
    case "dashboard":
      return (
        <svg
          className={cls}
          viewBox="0 0 20 20"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.75"
          aria-hidden="true"
        >
          <rect x="2.5" y="2.5" width="6" height="6" rx="1.5" />
          <rect x="11.5" y="2.5" width="6" height="6" rx="1.5" />
          <rect x="2.5" y="11.5" width="6" height="6" rx="1.5" />
          <rect x="11.5" y="11.5" width="6" height="6" rx="1.5" />
        </svg>
      );
    case "events":
      return (
        <svg
          className={cls}
          viewBox="0 0 20 20"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.75"
          aria-hidden="true"
        >
          <rect x="2.5" y="4" width="15" height="13" rx="2.5" />
          <path d="M6.5 2.5v3M13.5 2.5v3M2.5 8h15" strokeLinecap="round" />
        </svg>
      );
    case "notifications":
      return (
        <svg
          className={cls}
          viewBox="0 0 20 20"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.75"
          aria-hidden="true"
        >
          <path
            d="M10 3a4.5 4.5 0 0 0-4.5 4.5v3l-1.5 2.5h12L14.5 10.5v-3A4.5 4.5 0 0 0 10 3Z"
            strokeLinejoin="round"
          />
          <path d="M8.5 15.5a1.5 1.5 0 0 0 3 0" strokeLinecap="round" />
        </svg>
      );
    case "admin-users":
      return (
        <svg
          className={cls}
          viewBox="0 0 20 20"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.75"
          aria-hidden="true"
        >
          <circle cx="8" cy="7" r="2.75" />
          <path d="M3 16c0-2.5 2.2-4 5-4s5 1.5 5 4" strokeLinecap="round" />
          <path
            d="M14.5 6.5a2.25 2.25 0 0 1 0 4.5M17 16c0-1.9-1.2-3.2-3-3.7"
            strokeLinecap="round"
          />
        </svg>
      );
    case "admin-roles":
      return (
        <svg
          className={cls}
          viewBox="0 0 20 20"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.75"
          aria-hidden="true"
        >
          <path
            d="M10 2.5 16 5v4.8c0 3.7-2.5 6.6-6 7.7-3.5-1.1-6-4-6-7.7V5l6-2.5Z"
            strokeLinejoin="round"
          />
          <path d="m7.5 10 1.7 1.7 3.3-3.4" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      );
    default:
      return (
        <svg
          className={cls}
          viewBox="0 0 20 20"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.75"
          aria-hidden="true"
        >
          <circle cx="10" cy="10" r="2.5" />
          <path
            d="M10 3v1.8M10 15.2V17M3 10h1.8M15.2 10H17M5 5l1.3 1.3M13.7 13.7 15 15M15 5l-1.3 1.3M6.3 13.7 5 15"
            strokeLinecap="round"
          />
        </svg>
      );
  }
}

function getInitials(displayName: string): string {
  const parts = displayName.trim().split(/\s+/).filter(Boolean);
  const first = parts.at(0);
  const last = parts.at(-1);
  if (!first) return "WG";
  if (parts.length === 1 || !last) return first.slice(0, 2).toUpperCase();
  return `${first.charAt(0)}${last.charAt(0)}`.toUpperCase();
}

export function AppShell({ user, navItems, children }: AppShellProps) {
  const pathname = usePathname();
  const router = useRouter();
  const { leave } = useEventContext();
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [signingOut, setSigningOut] = useState(false);

  useEffect(() => {
    setDrawerOpen(false);
  }, [pathname]);

  useEffect(() => {
    if (!drawerOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setDrawerOpen(false);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [drawerOpen]);

  async function handleSignOut() {
    if (signingOut) return;
    setSigningOut(true);
    leave();
    try {
      await fetch("/api/bff/logout", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({}),
      });
    } finally {
      router.replace("/login");
      router.refresh();
    }
  }

  const sections = (["workspace", "admin", "account"] as const)
    .map((section) => ({
      section,
      title: SECTION_TITLES[section],
      items: navItems.filter((item) => item.section === section),
    }))
    .filter((group) => group.items.length > 0);

  const renderNavLinks = () => (
    <nav aria-label="Primary navigation" className="flex flex-col gap-5">
      {sections.map((group) => (
        <div key={group.section} className="flex flex-col gap-1">
          <p className="px-4 pb-1 text-[11px] font-bold tracking-wider text-[var(--text-muted)] uppercase">
            {group.title}
          </p>
          {group.items.map((item) => {
            const active = pathname === item.href || pathname.startsWith(`${item.href}/`);
            return (
              <Link
                key={item.id}
                href={item.href}
                aria-current={active ? "page" : undefined}
                className={`relative flex min-h-10 items-center gap-3 rounded-[10px] px-4 py-2 text-sm font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--focus-ring)] ${
                  active
                    ? "bg-[var(--surface)] font-semibold text-[var(--wgms-primary)] shadow-[0_1px_4px_rgba(55,67,125,0.06)]"
                    : "text-[var(--foreground)] hover:bg-[var(--surface)]/65"
                }`}
              >
                {active ? (
                  <span
                    aria-hidden="true"
                    className="absolute left-0 h-5 w-1 rounded-r-full bg-[#e15cf3]"
                  />
                ) : null}
                <NavIcon id={item.id} />
                <span>{item.label}</span>
              </Link>
            );
          })}
        </div>
      ))}
    </nav>
  );

  const initials = getInitials(user.displayName);

  return (
    <div className="min-h-screen bg-[var(--background)] text-[var(--foreground)]">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-50 focus:rounded-full focus:bg-[var(--wgms-primary)] focus:px-4 focus:py-2 focus:text-sm focus:font-semibold focus:text-white"
      >
        Skip to content
      </a>

      <div className="flex min-h-screen w-full gap-0 bg-[var(--background)] md:gap-4 md:p-3">
        {/* Ventixe Lavender Sidebar */}
        <aside
          aria-label="Workspace sidebar"
          className="hidden w-64 shrink-0 flex-col rounded-[20px] bg-[var(--wgms-sidebar)] px-3 py-5 md:flex"
        >
          <div className="mb-6 flex items-center gap-3 px-2">
            <BrandLogoMark />
            <div className="min-w-0">
              <p className="truncate text-lg font-extrabold tracking-tight text-[var(--wgms-navy)] dark:text-[var(--foreground)]">
                WGMS
              </p>
              <p className="truncate text-[11px] font-medium text-[var(--text-muted)]">
                Event Gift Platform
              </p>
            </div>
          </div>

          <div className="flex-1 overflow-y-auto">{renderNavLinks()}</div>

          <div className="mt-5 flex flex-col gap-3">
            <div className="rounded-[16px] bg-[var(--surface)] p-4 text-center shadow-[0_2px_10px_rgba(55,67,125,0.04)]">
              <div className="mx-auto mb-2.5 flex size-10 items-center justify-center rounded-full bg-[var(--wgms-orchid-soft)] text-[var(--wgms-primary)]">
                <NavIcon id="admin-roles" />
              </div>
              <p className="text-xs font-bold text-[var(--foreground)]">Zero-Trust Event Guard</p>
              <p className="mt-1 text-[11px] leading-relaxed text-[var(--text-muted)]">
                Every session &amp; ledger total stays isolated per server assignment.
              </p>
            </div>

            <button
              type="button"
              disabled={signingOut}
              onClick={handleSignOut}
              aria-label="Sign out"
              className="flex min-h-10 w-full cursor-pointer items-center justify-center gap-2 rounded-[12px] border border-[var(--border-subtle)] bg-[var(--surface)]/80 px-4 py-2 text-sm font-semibold text-[var(--foreground)] transition-colors hover:bg-[var(--surface)] focus-visible:outline-2 focus-visible:outline-[var(--focus-ring)] disabled:opacity-60"
            >
              <svg
                aria-hidden="true"
                className="size-4"
                viewBox="0 0 20 20"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.75"
              >
                <path
                  d="M8 16H4.5A1.5 1.5 0 0 1 3 14.5v-9A1.5 1.5 0 0 1 4.5 4H8"
                  strokeLinecap="round"
                />
                <path
                  d="M13 13.5 16.5 10 13 6.5M16.5 10H8"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </svg>
              <span>{signingOut ? "Signing out..." : "Sign Out"}</span>
            </button>
          </div>
        </aside>

        {/* Mobile Drawer */}
        {drawerOpen ? (
          <div
            className="fixed inset-0 z-40 flex md:hidden"
            role="dialog"
            aria-modal="true"
            aria-label="Mobile navigation"
          >
            <div
              className="fixed inset-0 bg-black/45"
              aria-hidden="true"
              onClick={() => setDrawerOpen(false)}
            />
            <div className="relative z-10 flex w-72 max-w-[82vw] flex-col bg-[var(--wgms-sidebar)] px-4 py-5 shadow-xl">
              <div className="mb-5 flex items-center justify-between pb-3">
                <div className="flex items-center gap-2.5">
                  <BrandLogoMark />
                  <span className="text-base font-extrabold text-[var(--wgms-navy)] dark:text-[var(--foreground)]">
                    WGMS
                  </span>
                </div>
                <Button
                  variant="outline"
                  onClick={() => setDrawerOpen(false)}
                  aria-label="Close navigation menu"
                >
                  Close
                </Button>
              </div>
              <div className="flex-1 overflow-y-auto">{renderNavLinks()}</div>
              <Button
                variant="outline"
                loading={signingOut}
                onClick={handleSignOut}
                className="mt-4 w-full"
              >
                Sign out
              </Button>
            </div>
          </div>
        ) : null}

        {/* Ventixe Main Workspace Container */}
        <div className="flex min-w-0 flex-1 flex-col md:gap-4">
          <div className="flex flex-1 flex-col rounded-none bg-[var(--wgms-canvas)] p-4 sm:p-6 md:rounded-[20px]">
            <header className="mb-6 flex flex-wrap items-center justify-between gap-3 rounded-[16px] bg-[var(--surface)] px-4 py-3 shadow-[0_2px_10px_rgba(55,67,125,0.04)] sm:px-5">
              <div className="flex items-center gap-3">
                <Button
                  variant="outline"
                  className="md:hidden"
                  aria-expanded={drawerOpen}
                  aria-label="Open navigation menu"
                  onClick={() => setDrawerOpen(true)}
                >
                  Menu
                </Button>
                <EventSelector />
              </div>

              <div className="flex items-center gap-2.5 sm:gap-3">
                <Link
                  href="/notifications"
                  aria-label="Notifications"
                  className="inline-flex size-9 items-center justify-center rounded-full bg-[#37437d] text-white transition-colors hover:bg-[#a220b3] focus-visible:outline-2 focus-visible:outline-[var(--focus-ring)]"
                >
                  <NavIcon id="notifications" />
                </Link>
                <Link
                  href="/settings"
                  aria-label="Settings"
                  className="hidden size-9 items-center justify-center rounded-full bg-[#37437d] text-white transition-colors hover:bg-[#a220b3] focus-visible:outline-2 focus-visible:outline-[var(--focus-ring)] sm:inline-flex"
                >
                  <NavIcon id="settings" />
                </Link>

                <div className="flex items-center gap-2.5 pl-1">
                  <span
                    aria-hidden="true"
                    className="inline-flex size-9 items-center justify-center rounded-full bg-gradient-to-br from-[#37437d] to-[#a220b3] text-xs font-bold text-white"
                  >
                    {initials}
                  </span>
                  <div className="flex flex-col leading-tight">
                    <span
                      className="max-w-36 truncate text-sm font-bold text-[var(--foreground)]"
                      data-testid="shell-user-name"
                    >
                      {user.displayName}
                    </span>
                    <span className="text-[11px] font-medium text-[var(--text-muted)]">
                      Authorized User
                    </span>
                  </div>
                </div>
              </div>
            </header>

            <main id="main-content" className="w-full flex-1">
              {children}
            </main>
          </div>

          <footer className="rounded-none bg-[var(--wgms-canvas)] px-5 py-3 text-xs text-[var(--text-muted)] md:rounded-[14px]">
            <div className="flex w-full flex-wrap items-center justify-between gap-2">
              <span>WGMS · Wedding Gift Management System</span>
              <span>Private BFF Auth · Native USD &amp; KHR Ledger</span>
            </div>
          </footer>
        </div>
      </div>
    </div>
  );
}
