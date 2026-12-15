import { useState, type FormEvent } from "react";
import type { CurrencyCode, GiftHistoryRevision } from "@wgms/contracts";
import { validateCurrencyAmount } from "@wgms/validation";
import type { Gift } from "@/lib/gifts/model";
import type { HistoryPage } from "@/lib/gifts/history";

type Meta = HistoryPage["meta"];
type Values = Pick<
  Gift,
  "amount" | "currency" | "estimateAmount" | "estimateCurrency" | "description" | "categoryId"
>;
export function RevisionValue({ value, meta }: { value: Values; meta: Meta }) {
  const category = meta.categories.find((c) => c.id === value.categoryId);
  return (
    <div>
      <strong>{value.amount ? value.amount + " " + value.currency : value.description}</strong>
      {!value.amount && (
        <p>
          {value.estimateAmount
            ? value.estimateAmount + " " + value.estimateCurrency + " estimate"
            : "No estimate"}
        </p>
      )}
      <p>{category?.name ?? value.categoryId ?? "Uncategorized"}</p>
    </div>
  );
}

type Attempt = { key: string; body: string };
export function CorrectionForm({
  gift,
  meta,
  pending,
  path,
  partition,
  refresh,
}: {
  gift: Gift;
  meta: Meta;
  pending?: GiftHistoryRevision;
  path: string;
  partition: string;
  refresh: () => Promise<void>;
}) {
  const cash = gift.type === "CASH";
  const [open, setOpen] = useState(false);
  const [amount, setAmount] = useState(gift.amount ?? gift.estimateAmount ?? "");
  const [currency, setCurrency] = useState<CurrencyCode>(
    gift.currency ?? gift.estimateCurrency ?? meta.allowedCurrencies[0] ?? "USD",
  );
  const [description, setDescription] = useState(gift.description ?? "");
  const [category, setCategory] = useState(gift.categoryId ?? "");
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [retry, setRetry] = useState<Attempt>();
  const [error, setError] = useState("");
  const [stale, setStale] = useState(false);
  if (!pending && !meta.canRequest) return null;
  if (!pending && !open)
    return (
      <button className="wedding-secondary" onClick={() => setOpen(true)}>
        Request correction
      </button>
    );
  const proposed: Values = {
    categoryId: category || null,
    description: cash ? null : description.trim(),
    amount: cash ? amount : null,
    currency: cash ? currency : null,
    estimateAmount: cash ? null : amount || null,
    estimateCurrency: !cash && amount ? currency : null,
  };
  const review = pending?.correction;
  async function send(attempt: Attempt) {
    setBusy(true);
    setError("");
    let status = 0;
    try {
      const response = await fetch(path + (review ? "/" + review.id + "/decision" : ""), {
        method: "POST",
        cache: "no-store",
        redirect: "error",
        signal: AbortSignal.timeout(15000),
        headers: {
          "x-wgms-partition": partition,
          "idempotency-key": attempt.key,
          "content-type": "application/json",
        },
        body: attempt.body,
      });
      status = response.status;
    } catch {
      /* The server may already have committed this attempt. */
    }
    if (status === 200 || [401, 403, 404].includes(status)) {
      setRetry(undefined);
      await refresh();
      if (status !== 200) setError("This action is no longer available.");
    } else if (status === 409) {
      setRetry(undefined);
      setStale(true);
      setError(
        "The gift or wedding changed. Refresh and check the current values before continuing.",
      );
    } else if ([400, 422].includes(status)) {
      setRetry(undefined);
      setError("Check the proposed changes, currency and reason.");
    } else {
      setRetry(attempt);
      setError("Result unconfirmed. Retry the same action to check whether it was saved.");
    }
    setBusy(false);
  }
  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (busy || stale || retry) return;
    const button = (e.nativeEvent as SubmitEvent).submitter;
    const decision = button?.getAttribute("value");
    const common = { expectedVersion: gift.version, reason: reason.trim() || null };
    if (!common.reason && decision !== "APPROVE") return setError("Enter a reason.");
    const start = (body: object) => send({ key: crypto.randomUUID(), body: JSON.stringify(body) });
    if (review) {
      if (decision === "APPROVE" || decision === "REJECT") void start({ ...common, decision });
      return;
    }
    const money = cash || amount ? validateCurrencyAmount(amount, currency) : null;
    if (money && !money.ok) return setError(money.message);
    if (!cash && !proposed.description) return setError("Enter a description.");
    const value = money?.canonical ?? null;
    if (
      value === (gift.amount ?? gift.estimateAmount) &&
      (value ? currency : null) === (gift.currency ?? gift.estimateCurrency) &&
      proposed.description === gift.description &&
      proposed.categoryId === gift.categoryId
    )
      return setError("Change at least one value.");
    void start({
      ...common,
      categoryId: proposed.categoryId,
      ...(cash
        ? { amount: value, currency }
        : {
            description: proposed.description,
            estimateAmount: value,
            estimateCurrency: proposed.estimateCurrency,
          }),
    });
  }
  return (
    <form className="space-y-4" onSubmit={submit}>
      <h2>{review ? "Pending correction" : "Request correction"}</h2>
      <div className="gift-grid">
        <div>
          <h3>Original · verified</h3>
          <RevisionValue value={gift} meta={meta} />
        </div>
        <div>
          <h3>Proposed</h3>
          <RevisionValue value={pending ?? proposed} meta={meta} />
        </div>
      </div>
      {review && <p>Request reason · {review.reason}</p>}
      {review && !meta.canReview ? (
        <p>An independent, authorized reviewer must decide this request.</p>
      ) : (
        <fieldset className="min-w-0 space-y-4" disabled={busy || !!retry || stale}>
          {!review && (
            <div className="gift-grid">
              {!cash && (
                <label>
                  Description
                  <textarea
                    required
                    maxLength={500}
                    value={description}
                    onChange={(e) => setDescription(e.target.value)}
                  />
                </label>
              )}
              <label>
                Category
                <select value={category} onChange={(e) => setCategory(e.target.value)}>
                  <option value="">Uncategorized</option>
                  {meta.categories.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                {cash ? "Amount" : "Estimate (optional)"}
                <input
                  name="amount"
                  required={cash}
                  inputMode={currency === "KHR" ? "numeric" : "decimal"}
                  value={amount}
                  onChange={(e) => setAmount(e.target.value)}
                />
              </label>
              <label>
                Currency
                <select
                  value={currency}
                  onChange={(e) => setCurrency(e.target.value as CurrencyCode)}
                >
                  {meta.allowedCurrencies.map((c) => (
                    <option key={c}>{c}</option>
                  ))}
                </select>
              </label>
            </div>
          )}
          <label>
            {review ? "Review reason (required to reject)" : "Reason for correction"}
            <textarea
              name="reason"
              required={!review}
              maxLength={500}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
            />
          </label>
          <p>Verified values stay in effect until approval.</p>
          <div className="wedding-actions">
            {review ? (
              <>
                <button className="wedding-primary" type="submit" value="APPROVE">
                  Approve correction
                </button>
                <button className="wedding-secondary" type="submit" value="REJECT">
                  Reject correction
                </button>
              </>
            ) : (
              <>
                <button type="submit" className="wedding-primary">
                  Submit request
                </button>
                <button
                  type="button"
                  className="wedding-secondary"
                  onClick={() => {
                    setOpen(false);
                    setError("");
                  }}
                >
                  Close
                </button>
              </>
            )}
          </div>
        </fieldset>
      )}
      {busy && <p role="status">Checking correction…</p>}
      {error && <p role="alert">{error}</p>}
      {retry && (
        <button
          type="button"
          className="wedding-secondary"
          disabled={busy}
          onClick={() => send(retry)}
        >
          Retry same action
        </button>
      )}
      {stale && (
        <button
          type="button"
          className="wedding-secondary"
          onClick={async () => {
            await refresh();
            setStale(false);
            setError("");
          }}
        >
          Refresh gift
        </button>
      )}
    </form>
  );
}
