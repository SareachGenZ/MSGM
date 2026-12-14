"use client";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { useForm } from "react-hook-form";
import { useQuery } from "@tanstack/react-query";
import type { GiftFormOptions } from "@wgms/contracts";
import { giftRequestForCurrencies } from "@wgms/validation";
import { useCurrentForm, useEventContext } from "@/components/events/query-boundary";
import { defaultGuestFilterState } from "@/lib/guests/model";
import { guestListQuery } from "@/lib/guests/queries";
import { sendGift } from "@/lib/gifts/queries";
import { giftValue, type Attempt, type Gift } from "@/lib/gifts/model";

type Fields = {
  sessionId: string;
  categoryId: string;
  description: string;
  value: string;
  currency: string;
  notes: string;
};
export function GiftForm({ options, base }: { options: GiftFormOptions; base: string }) {
  const { scope } = useEventContext();
  const current = useCurrentForm();
  const [kind, setKind] = useState<"CASH" | "PHYSICAL">("CASH");
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState(defaultGuestFilterState);
  const [guest, setGuest] = useState<{ id: string; name: string }>();
  const guests = useQuery(guestListQuery(scope, filter));
  const [receipt, setReceipt] = useState<Gift>();
  const [error, setError] = useState("");
  const [pending, setPending] = useState<Attempt>();
  const [busy, setBusy] = useState(false);
  const inFlight = useRef(false);
  const { register, handleSubmit, watch, resetField, reset } = useForm<Fields>({
    defaultValues: {
      sessionId: options.sessions[0]?.id,
      categoryId: "",
      value: "",
      currency: options.allowedCurrencies[0],
      description: "",
      notes: "",
    },
  });
  const currency = watch("currency");
  const cash = kind === "CASH";
  useEffect(() => {
    if (!pending) return;
    const warn = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = true;
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [pending]);
  async function send(attempt: Attempt) {
    if (inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    setPending(attempt);
    setError("");
    const result = await sendGift(scope, attempt);
    inFlight.current = false;
    if (!current()) return;
    setBusy(false);
    if (result.state === "saved") {
      setReceipt(result.data);
      setPending(undefined);
      reset({
        sessionId: attempt.body.sessionId,
        currency,
        value: "",
        categoryId: "",
        description: "",
        notes: "",
      });
      return;
    }
    if (result.state === "unknown" || pending) {
      setError(
        "Save not confirmed. Stay on this page and retry the same gift. Check the gift list before recording it again.",
      );
      return;
    }
    setPending(undefined);
    if (result.status === 409)
      setError("This submission key was already used. Check the gift list before continuing.");
    else if (result.status === 401 || result.status === 403)
      setError("Access changed. Check your sign-in, guest and collection session.");
    else setError("Gift not saved. Check the details and try again.");
  }
  const submit = handleSubmit((fields) => {
    if (pending || inFlight.current) return;
    if (!guest) return setError("Choose a guest first.");
    const value = fields.value;
    const parsed = giftRequestForCurrencies(options.allowedCurrencies).safeParse({
      type: kind,
      sessionId: fields.sessionId,
      guestId: guest.id,
      categoryId: fields.categoryId || null,
      collectedAt: new Date().toISOString(),
      notes: fields.notes,
      ...(cash
        ? { amount: value, currency: fields.currency }
        : {
            description: fields.description,
            ...(value ? { estimateAmount: value, estimateCurrency: fields.currency } : {}),
          }),
    });
    if (!parsed.success)
      return setError(parsed.error.issues[0]?.message ?? "Check the gift details.");
    return send({ key: crypto.randomUUID(), body: parsed.data });
  });
  if (receipt)
    return (
      <section className="wedding-panel wedding-section" role="status">
        <h2>Gift saved · Pending verification</h2>
        <p>
          {guest?.name} · {giftValue(receipt)}
        </p>
        <p>{receipt.reference}</p>
        <div className="wedding-actions">
          <button
            className="wedding-primary"
            onClick={() => {
              setGuest(undefined);
              setReceipt(undefined);
            }}
          >
            Record another gift
          </button>
          <Link className="wedding-secondary" href={base + "/" + receipt.id}>
            View gift
          </Link>
        </div>
      </section>
    );
  return (
    <form className="wedding-panel" onSubmit={submit}>
      <fieldset disabled={!!pending} className="wedding-section space-y-5 min-w-0">
        <div className="gift-grid">
          <div>
            <h2>Guest</h2>
            {guest ? (
              <div className="wedding-actions">
                <strong>{guest.name}</strong>
                <button
                  type="button"
                  className="wedding-secondary"
                  onClick={() => setGuest(undefined)}
                >
                  Change guest
                </button>
              </div>
            ) : (
              <>
                <div className="gift-search mt-3">
                  <input
                    type="search"
                    placeholder="Guest name or phone"
                    aria-label="Find guest"
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") {
                        e.preventDefault();
                        setFilter({ ...defaultGuestFilterState, q: search.trim() });
                      }
                    }}
                  />
                  <button
                    type="button"
                    className="wedding-secondary"
                    onClick={() => setFilter({ ...defaultGuestFilterState, q: search.trim() })}
                  >
                    Search
                  </button>
                </div>
                {guests.isError ? (
                  <p role="alert">Guests unavailable.</p>
                ) : !guests.data ? (
                  <p>Loading guests…</p>
                ) : (
                  <div className="gift-guests">
                    {!guests.data.data.length && <p>No guests found.</p>}
                    {guests.data.data.map((g) => (
                      <button
                        type="button"
                        key={g.id}
                        onClick={() => setGuest({ id: g.id, name: g.name })}
                      >
                        {g.name} <small>{g.phone}</small>
                      </button>
                    ))}
                    {filter.cursor && (
                      <button
                        type="button"
                        onClick={() => setFilter({ ...filter, cursor: undefined })}
                      >
                        First page
                      </button>
                    )}
                    {guests.data.meta.nextCursor && (
                      <button
                        type="button"
                        onClick={() =>
                          setFilter({ ...filter, cursor: guests.data.meta.nextCursor ?? undefined })
                        }
                      >
                        Next guests →
                      </button>
                    )}
                  </div>
                )}
              </>
            )}
          </div>
          <label>
            Collection session
            <select {...register("sessionId")} required>
              {options.sessions.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
          </label>
        </div>
        <div className="gift-kind" role="group" aria-label="Gift type">
          {(["CASH", "PHYSICAL"] as const).map((type) => (
            <button
              type="button"
              aria-pressed={kind === type}
              className={kind === type ? "wedding-primary" : "wedding-secondary"}
              key={type}
              onClick={() => {
                if (type === kind) return;
                setKind(type);
                resetField("value");
                resetField("categoryId");
                setError("");
              }}
            >
              {type === "CASH" ? "Cash" : "Physical gift"}
            </button>
          ))}
        </div>
        <div className="gift-grid">
          {!cash && (
            <label>
              Description
              <input
                {...register("description")}
                required
                maxLength={500}
                placeholder="What was given?"
              />
            </label>
          )}
          <label>
            Category (optional)
            <select {...register("categoryId")}>
              <option value="">Uncategorized</option>
              {options.categories
                .filter((c) => c.type === kind)
                .map((c) => (
                  <option value={c.id} key={c.id}>
                    {c.name}
                  </option>
                ))}
            </select>
          </label>
          <label>
            Currency
            <select {...register("currency")}>
              {options.allowedCurrencies.map((c) => (
                <option key={c}>{c}</option>
              ))}
            </select>
          </label>
          <label>
            {cash ? "Amount" : "Estimated value (optional)"}
            <input
              {...register("value")}
              inputMode={currency === "KHR" ? "numeric" : "decimal"}
              required={cash}
              placeholder={currency === "KHR" ? "Whole riel" : "0.00"}
              autoComplete="off"
            />
            <small>
              {currency === "KHR"
                ? "Whole riel up to 400,000,000"
                : "Up to 100,000.00 USD · 2 decimal places"}
            </small>
          </label>
          <label>
            Notes (optional)
            <textarea {...register("notes")} rows={2} maxLength={1000} />
          </label>
        </div>
      </fieldset>
      <div className="gift-submit">
        {error && <div role="alert">{error}</div>}
        {pending ? (
          <button
            type="button"
            disabled={busy}
            className="wedding-primary"
            onClick={() => send(pending)}
          >
            {busy ? "Saving…" : "Retry same gift"}
          </button>
        ) : (
          <button className="wedding-primary" type="submit">
            Save gift
          </button>
        )}
      </div>
    </form>
  );
}
