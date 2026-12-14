"use client";
import { QueryClientProvider } from "@tanstack/react-query";
import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { usePathname } from "next/navigation";
import { z } from "zod";
import { clearEventQueries, makeEventClient, type EventScope } from "@/lib/events/queries";

const Context = createContext<{ scope: EventScope; leave: () => void } | null>(null);
export function useEventContext() {
  const context = useContext(Context);
  if (!context) throw new Error("Missing wedding query boundary");
  return context;
}

// A submitted command may already have committed. Ignore its UI effects after navigation.
export function useCurrentForm() {
  const active = useRef(true);
  useEffect(() => {
    active.current = true;
    return () => {
      active.current = false;
    };
  }, []);
  return () => active.current;
}

export function EventQueryBoundary({
  partition,
  children,
}: {
  partition: string;
  children: ReactNode;
}) {
  const path = usePathname();
  const id = path.match(/^\/events\/([^/]+)/)?.[1];
  const eventId = z.uuid().safeParse(id).data?.toLowerCase() ?? null;
  // A new client exists before the new route renders, including on back/forward.
  return (
    <ScopedQueries key={partition + ":" + path} scope={{ partition, eventId }}>
      {children}
    </ScopedQueries>
  );
}
function ScopedQueries({ scope, children }: { scope: EventScope; children: ReactNode }) {
  const [changed, setChanged] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const [client] = useState(() => makeEventClient(() => setChanged(true)));
  useEffect(() => {
    const clear = () => clearEventQueries(client);
    const restore = (event: PageTransitionEvent) => {
      if (event.persisted) window.location.reload();
    };
    window.addEventListener("pagehide", clear);
    window.addEventListener("pageshow", restore);
    return () => {
      window.removeEventListener("pagehide", clear);
      window.removeEventListener("pageshow", restore);
      clear();
    };
  }, [client]);
  useEffect(() => {
    if (changed) clearEventQueries(client);
  }, [client, changed]);
  function leave() {
    setLeaving(true);
    clearEventQueries(client);
  }
  if (changed)
    return (
      <p role="alert">
        Your access changed. <a href="/events">Reload weddings</a>
      </p>
    );
  if (leaving) return <p role="status">Loading…</p>;
  return (
    <QueryClientProvider client={client}>
      <Context.Provider value={{ scope, leave }}>{children}</Context.Provider>
    </QueryClientProvider>
  );
}
