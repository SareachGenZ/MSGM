"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { useForm } from "react-hook-form";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { GIFT_DECISIONS, type GiftDecisionAction, type GiftStatus } from "@wgms/contracts";
import { giftDecisionRequestSchema } from "@wgms/validation";
import { useCurrentForm, useEventContext } from "@/components/events/query-boundary";
import { EventSubnav } from "@/components/guests/event-subnav";
import { detailsQuery, eventKey, ReadError } from "@/lib/events/queries";
import { giftValue, type Gift } from "@/lib/gifts/model";
import { guestDetailQuery } from "@/lib/guests/queries";
import {
  DECISION_LABELS,
  GIFT_STATUS_LABELS,
  type DecisionAttempt,
} from "@/lib/verification/model";
import { reviewQueueQuery, submitGiftDecision } from "@/lib/verification/queries";

function formatDate(iso: string, zone: string) {
  return new Intl.DateTimeFormat("en-GB", {
    timeZone: zone,
    dateStyle: "medium",
    timeStyle: "short",
  }).format(new Date(iso));
}

function typeLabel(value: Gift["type"]) {
  if (value === "CASH") return "Cash";
  if (value === "PHYSICAL") return "Physical";
  return "Other";
}

function Notice({ title, body, retry }: { title: string; body: string; retry?: () => void }) {
  return (
    <section className="wedding-panel wedding-section" role={retry ? "alert" : "status"}>
      <h2>{title}</h2>
      <p>{body}</p>
      {retry && (
        <button type="button" className="wedding-secondary mt-4" onClick={retry}>
          Try again
        </button>
      )}
    </section>
  );
}

type ReviewFields = {
  reason: string;
};

function ReviewDetail({
  eventId,
  gift,
  zone,
  onCommitted,
  onConflict,
  onRefresh,
  onLockChange,
}: {
  eventId: string;
  gift: Gift;
  zone: string;
  onCommitted: (result: { reference: string; status: GiftStatus; version: number }) => void;
  onConflict: () => void;
  onRefresh: () => Promise<void>;
  onLockChange: (locked: boolean) => void;
}) {
  const { scope } = useEventContext();
  const current = useCurrentForm();
  const guest = useQuery(guestDetailQuery(scope, gift.guestId));
  const [decision, setDecision] = useState<GiftDecisionAction>("VERIFY");
  const [error, setError] = useState("");
  const [conflict, setConflict] = useState(false);
  const [pending, setPending] = useState<DecisionAttempt>();
  const [busy, setBusy] = useState(false);
  const inFlight = useRef(false);

  const { register, handleSubmit, reset } = useForm<ReviewFields>({
    defaultValues: { reason: "" },
  });

  useEffect(() => {
    onLockChange(!!pending);
    if (!pending) return;
    const warn = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = true;
    };
    window.addEventListener("beforeunload", warn);
    return () => {
      window.removeEventListener("beforeunload", warn);
      onLockChange(false);
    };
  }, [pending, onLockChange]);

  async function send(attempt: DecisionAttempt) {
    if (inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    setPending(attempt);
    setError("");
    setConflict(false);
    const result = await submitGiftDecision(scope, attempt);
    inFlight.current = false;
    if (!current()) return;
    setBusy(false);

    if (result.state === "decided") {
      setPending(undefined);
      reset({ reason: "" });
      onCommitted({
        reference: gift.reference,
        status: result.data.status,
        version: result.data.version,
      });
      return;
    }

    if (result.state === "unknown") {
      setError(
        "Decision could not be confirmed. Retry the same decision or refresh the queue to check whether it already committed.",
      );
      return;
    }

    setPending(undefined);
    if (result.status === 409) {
      setConflict(true);
      setError(
        "This gift was updated or already decided by another action. Refresh the queue before taking action.",
      );
      onConflict();
      return;
    }
    if (result.status === 403) {
      setError(
        "Access denied. Reviewers require active verification permission and cannot verify their own submissions.",
      );
      return;
    }
    if (result.status === 404) {
      setConflict(true);
      setError("Gift not found in this wedding. Refresh the queue.");
      return;
    }
    if (result.status === 422) {
      setError(
        "Check your decision and reason. Rejecting or requesting correction requires a reason.",
      );
      return;
    }
    if (result.status === 429) {
      setError("Too many review requests. Wait a moment and try again.");
      return;
    }
    setError("Decision could not be saved. Refresh the queue and try again.");
  }

  const onSubmit = handleSubmit((fields) => {
    if (pending || inFlight.current) return;
    const trimmed = fields.reason.trim();
    const parsed = giftDecisionRequestSchema.safeParse({
      expectedVersion: gift.version,
      decision,
      reason: decision === "VERIFY" && trimmed.length === 0 ? null : trimmed,
    });
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message ?? "Check your decision details.");
      return;
    }
    void send({
      key: crypto.randomUUID(),
      giftId: gift.id,
      body: parsed.data,
    });
  });

  const actionLabel =
    decision === "VERIFY"
      ? "Confirm verification"
      : decision === "REQUEST_CORRECTION"
        ? "Send correction request"
        : "Confirm rejection";

  return (
    <section className="wedding-panel wedding-section space-y-5">
      <div className="wedding-heading">
        <div>
          <small>{gift.reference}</small>
          <h2>
            {typeLabel(gift.type)} · {giftValue(gift)}
          </h2>
        </div>
        <span className="verify-badge">Pending · v{gift.version}</span>
      </div>

      <dl className="verify-grid">
        <div>
          <dt>Guest</dt>
          <dd>
            {guest.isError ? (
              "Guest unavailable"
            ) : guest.data ? (
              <Link href={"/events/" + eventId + "/guests/" + gift.guestId}>{guest.data.name}</Link>
            ) : (
              "Loading…"
            )}
          </dd>
        </div>
        <div>
          <dt>Category</dt>
          <dd>{gift.categoryName ?? "Uncategorized"}</dd>
        </div>
        <div>
          <dt>Collected · {zone}</dt>
          <dd>{formatDate(gift.collectedAt, zone)}</dd>
        </div>
        <div>
          <dt>Submitted · {zone}</dt>
          <dd>{formatDate(gift.createdAt, zone)}</dd>
        </div>
        {gift.description && (
          <div>
            <dt>Description</dt>
            <dd>{gift.description}</dd>
          </div>
        )}
      </dl>

      <div>
        <Link href={"/events/" + eventId + "/gifts/" + gift.id}>View full gift record →</Link>
      </div>

      <form className="space-y-4 border-t border-[var(--rule)] pt-4" onSubmit={onSubmit}>
        <fieldset disabled={busy || !!pending} aria-busy={busy} className="space-y-4 min-w-0">
          <legend>Review decision</legend>
          <div className="verify-choices" role="group" aria-label="Review decision">
            {GIFT_DECISIONS.map((option) => (
              <button
                key={option}
                type="button"
                aria-pressed={decision === option}
                className={decision === option ? "wedding-primary" : "wedding-secondary"}
                onClick={() => {
                  setDecision(option);
                  setError("");
                  setConflict(false);
                }}
              >
                {DECISION_LABELS[option]}
              </button>
            ))}
          </div>

          <div className="space-y-1">
            <label htmlFor="review-reason" className="block font-semibold text-sm">
              {decision === "VERIFY" ? "Verification note (optional)" : "Reason (required)"}
            </label>
            <textarea
              id="review-reason"
              {...register("reason")}
              rows={3}
              maxLength={500}
              placeholder={
                decision === "VERIFY"
                  ? "Optional reviewer note"
                  : "Explain what needs correction or why this gift is rejected"
              }
            />
          </div>
        </fieldset>

        {error && (
          <div role="alert" className="space-y-3 rounded-lg">
            <p>{error}</p>
            {(conflict || pending) && (
              <button
                type="button"
                className="wedding-secondary"
                disabled={busy}
                onClick={() => {
                  setPending(undefined);
                  setConflict(false);
                  setError("");
                  void onRefresh();
                }}
              >
                Refresh queue
              </button>
            )}
          </div>
        )}

        <div className="verify-actions">
          {pending ? (
            <button
              type="button"
              className="wedding-primary"
              disabled={busy}
              onClick={() => void send(pending)}
            >
              {busy ? "Retrying…" : "Retry same decision"}
            </button>
          ) : (
            <button type="submit" className="wedding-primary" disabled={busy}>
              {busy ? "Saving decision…" : actionLabel}
            </button>
          )}
        </div>
      </form>
    </section>
  );
}

export function Verification({ id, giftId }: { id: string; giftId?: string }) {
  const { scope } = useEventContext();
  const queryClient = useQueryClient();
  const wedding = useQuery(detailsQuery(scope));
  const [search, setSearch] = useState("");
  const [q, setQ] = useState("");
  const [pages, setPages] = useState([""]);
  const [selectedId, setSelectedId] = useState(giftId ?? "");
  const [lockedRetry, setLockedRetry] = useState(false);
  const [committedBanner, setCommittedBanner] = useState<{
    reference: string;
    status: GiftStatus;
    version: number;
  } | null>(null);

  const cursor = pages.at(-1) ?? "";
  const event = wedding.data?.data;
  const eventReadOnly = event?.status === "ARCHIVED" || event?.status === "CANCELLED";

  const queue = useQuery(
    reviewQueueQuery(
      scope,
      { q, cursor },
      scope.eventId === id && wedding.isSuccess && !eventReadOnly,
    ),
  );

  const refreshAll = async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: eventKey(scope, "verification").slice(0, 4) }),
      queryClient.invalidateQueries({ queryKey: eventKey(scope, "gifts").slice(0, 4) }),
      queryClient.invalidateQueries({ queryKey: eventKey(scope, "collection").slice(0, 4) }),
      wedding.refetch(),
    ]);
  };

  if (scope.eventId !== id) {
    return <Notice title="Loading verification" body="Preparing event review queue…" />;
  }
  if (wedding.isError) {
    return (
      <Notice
        title="Verification unavailable"
        body="Check your connection and access to this wedding."
        retry={() => void wedding.refetch()}
      />
    );
  }
  if (!event) {
    return <Notice title="Loading verification" body="Loading wedding details…" />;
  }

  const rows = queue.data?.data ?? [];
  const selectedGift = rows.find((g) => g.id === selectedId) ?? rows[0];

  return (
    <div className="verify-view space-y-5">
      <EventSubnav active="verification" eventId={id} />

      <div className="wedding-heading">
        <div>
          <small>{event.title}</small>
          <h1>Gift verification</h1>
        </div>
        {!eventReadOnly && (
          <button
            type="button"
            className="wedding-secondary"
            disabled={lockedRetry}
            onClick={() => {
              setCommittedBanner(null);
              void refreshAll();
            }}
          >
            Refresh queue
          </button>
        )}
      </div>

      {committedBanner && (
        <div className="wedding-panel wedding-section" role="status">
          <strong>
            Decision committed · {committedBanner.reference} is now{" "}
            {GIFT_STATUS_LABELS[committedBanner.status]} (v{committedBanner.version})
          </strong>
        </div>
      )}

      {eventReadOnly ? (
        <Notice
          title="Verification unavailable"
          body={
            "This wedding is " +
            event.status.toLowerCase() +
            " and read-only. Reopen the wedding before reviewing pending gifts."
          }
        />
      ) : queue.isError ? (
        queue.error instanceof ReadError && queue.error.status === 403 ? (
          <Notice
            title="Verification access denied"
            body="You do not have permission to review or verify gifts for this wedding."
          />
        ) : (
          <Notice
            title="Review queue unavailable"
            body="Check your connection and try refreshing the queue."
            retry={() => void queue.refetch()}
          />
        )
      ) : !queue.data ? (
        <Notice title="Loading queue" body="Fetching pending gifts awaiting review…" />
      ) : (
        <>
          <form
            className="verify-search"
            onSubmit={(e) => {
              e.preventDefault();
              if (lockedRetry) return;
              setCommittedBanner(null);
              setQ(search.trim());
              setPages([""]);
            }}
          >
            <input
              type="search"
              aria-label="Gift reference"
              placeholder="Search pending queue by gift reference"
              value={search}
              maxLength={80}
              disabled={lockedRetry}
              onChange={(e) => setSearch(e.target.value)}
            />
            <button className="wedding-secondary" disabled={lockedRetry}>
              Search
            </button>
          </form>

          {!rows.length ? (
            <section className="wedding-panel wedding-empty">
              <h2>{q ? "No matching pending gifts" : "Review queue is clear"}</h2>
              <p>
                {q
                  ? "Try a different gift reference or clear the search filter."
                  : "No pending gifts from other collectors are currently awaiting your review."}
              </p>
            </section>
          ) : (
            <div className="verify-layout">
              <aside className="wedding-panel wedding-section space-y-3">
                <h2>Pending queue ({rows.length})</h2>
                {rows.map((g) => (
                  <button
                    key={g.id}
                    type="button"
                    className="verify-item"
                    disabled={lockedRetry && g.id !== selectedGift?.id}
                    aria-pressed={g.id === selectedGift?.id}
                    onClick={() => {
                      setSelectedId(g.id);
                      setCommittedBanner(null);
                    }}
                  >
                    <div className="verify-item-head">
                      <strong>
                        {typeLabel(g.type)} · {giftValue(g)}
                      </strong>
                      <span className="verify-badge">v{g.version}</span>
                    </div>
                    <div className="verify-meta">
                      <span>{g.reference}</span>
                      <span>{formatDate(g.collectedAt, event.timezone)}</span>
                    </div>
                  </button>
                ))}

                {(cursor || queue.data.meta.nextCursor) && (
                  <div className="wedding-footer pt-2">
                    <button
                      type="button"
                      className="wedding-secondary"
                      disabled={!cursor || lockedRetry}
                      onClick={() => setPages(pages.slice(0, -1))}
                    >
                      Previous
                    </button>
                    <span>Page {pages.length}</span>
                    <button
                      type="button"
                      className="wedding-secondary"
                      disabled={!queue.data.meta.nextCursor || lockedRetry}
                      onClick={() => {
                        if (queue.data.meta.nextCursor) {
                          setPages([...pages, queue.data.meta.nextCursor]);
                        }
                      }}
                    >
                      Next
                    </button>
                  </div>
                )}
              </aside>

              {selectedGift && (
                <ReviewDetail
                  key={selectedGift.id + ":" + selectedGift.version}
                  eventId={id}
                  gift={selectedGift}
                  zone={event.timezone}
                  onCommitted={(result) => {
                    setCommittedBanner(result);
                    setSelectedId("");
                    void refreshAll();
                  }}
                  onConflict={() => {
                    setCommittedBanner(null);
                  }}
                  onRefresh={refreshAll}
                  onLockChange={setLockedRetry}
                />
              )}
            </div>
          )}
        </>
      )}
    </div>
  );
}
