import { useInfiniteQuery, useQueryClient } from "@tanstack/react-query";
import { useEventContext } from "@/components/events/query-boundary";
import { eventKey, ReadError } from "@/lib/events/queries";
import type { HistoryPage } from "@/lib/gifts/history";
import type { Gift } from "@/lib/gifts/model";
import { CorrectionForm, RevisionValue } from "./correction-form";

export function GiftHistory({ gift, zone }: { gift: Gift; zone: string }) {
  const { scope } = useEventContext();
  const client = useQueryClient();
  const path = "/api/bff/corrections/" + gift.eventId + "/" + gift.id;
  const refresh = () =>
    client.invalidateQueries({ queryKey: ["weddings", scope.partition, scope.eventId] });
  const history = useInfiniteQuery({
    queryKey: eventKey(scope, "history", { gift: gift.id }),
    gcTime: 0,
    initialPageParam: "",
    queryFn: async ({ signal, pageParam }): Promise<HistoryPage> => {
      const response = await fetch(path + (pageParam ? "?cursor=" + pageParam : ""), {
        signal,
        cache: "no-store",
        redirect: "error",
        headers: { "x-wgms-partition": scope.partition },
      });
      if (!response.ok) throw new ReadError(response.status);
      return response.json();
    },
    getNextPageParam: (last) => last.meta.nextCursor,
  });
  if (history.error instanceof ReadError && [401, 403, 404].includes(history.error.status))
    return null;
  const first = history.data?.pages[0];
  if (history.isError || history.data?.pages.some((p) => p.data.version !== gift.version))
    return (
      <div role="alert">
        Gift history needs to be refreshed.{" "}
        <button className="wedding-secondary" onClick={refresh}>
          Refresh gift
        </button>
      </div>
    );
  if (!history.data || !first) return <p role="status">Checking history access…</p>;
  const { data, meta } = first;
  const pending = data.revisions.find((r) => r.correction?.status === "PENDING");
  const format = new Intl.DateTimeFormat("en-GB", {
    timeZone: zone,
    dateStyle: "medium",
    timeStyle: "short",
  });
  const time = (iso: string) => format.format(new Date(iso));
  return (
    <section className="wedding-panel wedding-section space-y-5 [overflow-wrap:anywhere]">
      <CorrectionForm
        key={gift.version}
        gift={gift}
        pending={pending}
        meta={meta}
        path={path}
        partition={scope.partition}
        refresh={refresh}
      />
      <div className="wedding-heading">
        <h2>Transaction history</h2>
        <span className="wedding-status">Private · {zone}</span>
      </div>
      <p>
        Collected by {data.collectorId} · {time(data.collectedAt)}
      </p>
      {!data.revisions.length && <p>No revisions recorded.</p>}
      <ol className="divide-y divide-[var(--rule)]">
        {history.data.pages
          .flatMap((page) => page.data.revisions)
          .map((r) => (
            <li key={r.id} className="space-y-2 py-4">
              <div className="wedding-heading">
                <h3>
                  Revision {r.revisionNo}
                  {r.id === data.effectiveRevisionId ? " · In effect" : ""}
                </h3>
                {r.correction && <span className="wedding-status">{r.correction.status}</span>}
              </div>
              <RevisionValue meta={meta} value={r} />
              <p>
                {r.correction ? "Requested by" : "Recorded by"}{" "}
                {r.correction?.requestedBy ?? r.authorId} ·{" "}
                {time(r.correction?.createdAt ?? r.createdAt)}
              </p>
              {r.correction && <p>Reason · {r.correction.reason}</p>}
              {r.decisions.map((d) => (
                <div key={d.id} className="border-l-2 border-[var(--rule)] pl-3">
                  <p>
                    {d.decision === "VERIFY"
                      ? r.correction
                        ? "Approved"
                        : "Verified"
                      : d.decision === "REJECT"
                        ? "Rejected"
                        : "Correction requested"}{" "}
                    by {d.reviewerId} · {time(d.decidedAt)}
                  </p>
                  {d.reason && <p>Reason · {d.reason}</p>}
                </div>
              ))}
            </li>
          ))}
      </ol>
      {history.hasNextPage && (
        <button
          className="wedding-secondary"
          disabled={history.isFetching}
          onClick={() => history.fetchNextPage()}
        >
          Load older revisions
        </button>
      )}
    </section>
  );
}
