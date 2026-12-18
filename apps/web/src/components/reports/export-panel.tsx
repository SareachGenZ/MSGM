"use client";
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useCurrentForm, useEventContext } from "@/components/events/query-boundary";
import { ReadError } from "@/lib/events/queries";
import { formats, type Job, type Filters } from "@/lib/reports/model";
import { reportQuery, request } from "@/lib/reports/queries";

const errors: Record<string, string> = {
  STALE_REPORT: "Gift records have changed. Refresh the report before trying again.",
  ACCESS_REVOKED: "You no longer have permission to export this report.",
  TIMEZONE_CHANGED: "The wedding timezone changed. Refresh the report.",
};
export function ExportPanel({
  filters,
  timezone,
  stale,
  onDenied,
}: {
  filters: Filters;
  timezone: string;
  stale: boolean;
  onDenied: () => void;
}) {
  const { scope } = useEventContext();
  const current = useCurrentForm();
  const [format, choose] = useState("CSV");
  const [jobId, track] = useState("");
  const [busy, setBusy] = useState(false);
  const [retryKey, retry] = useState("");
  const [message, announce] = useState("");
  const status = useQuery({
    ...reportQuery<Job>(scope, "exports/" + jobId, !!jobId),
    refetchInterval: (query) =>
      query.state.error || !["QUEUED", "RUNNING"].includes(query.state.data?.status ?? "")
        ? false
        : 1500,
  });
  const job = status.isSuccess ? status.data : null;
  const pending =
    job?.status === "QUEUED" || job?.status === "RUNNING" || (!!jobId && status.isPending);
  async function start() {
    const key = retryKey || crypto.randomUUID();
    setBusy(true);
    announce("");
    track("");
    try {
      const res = await request(scope, "exports", AbortSignal.timeout(15000), {
        key,
        body: { reportType: "SUMMARY", format, filters, timezone },
      });
      const { data } = await res.json();
      if (current()) {
        track(data.jobId);
        retry("");
      }
    } catch (e) {
      if (!current()) return;
      if (e instanceof ReadError && [401, 403, 409].includes(e.status)) return onDenied();
      retry(key);
      announce("Could not confirm the export. Retry to check the same request.");
    } finally {
      if (current()) setBusy(false);
    }
  }
  async function download() {
    if (!job) return;
    setBusy(true);
    announce("");
    try {
      const res = await request(
        scope,
        "exports/" + job.jobId + "/download",
        AbortSignal.timeout(30000),
        {},
      );
      const blob = await res.blob();
      if (!current()) return;
      const link = document.createElement("a");
      link.href = URL.createObjectURL(blob);
      link.download = "gift-summary-" + job.jobId + "." + job.format.toLowerCase();
      link.click();
      setTimeout(() => URL.revokeObjectURL(link.href), 30000);
      announce("Download started.");
    } catch (e) {
      if (!current()) return;
      if (e instanceof ReadError && [401, 403, 409].includes(e.status)) return onDenied();
      announce("Download unavailable. Check the file expiry or try again.");
      void status.refetch();
    } finally {
      if (current()) setBusy(false);
    }
  }
  return (
    <section className="wedding-panel report-export screen-only" aria-label="Export report">
      <div>
        <h2>Export report</h2>
        <p>All matching rows across all pages. Files expire after seven days.</p>
      </div>
      <div className="report-actions">
        <select
          aria-label="File format"
          value={format}
          disabled={busy || pending}
          onChange={(e) => {
            choose(e.target.value);
            retry("");
            track("");
            announce("");
          }}
        >
          {formats.map((f) => (
            <option key={f} value={f}>
              {f === "XLSX" ? "Excel (.xlsx)" : f}
            </option>
          ))}
        </select>
        <button className="wedding-primary" disabled={busy || pending || stale} onClick={start}>
          {retryKey ? "Retry request" : pending ? "Preparing…" : "Create export"}
        </button>
      </div>
      <div className="export-status" aria-live="polite">
        {pending && (
          <span>
            {job?.status === "RUNNING" ? "Generating your file…" : "Waiting for the export worker…"}
          </span>
        )}
        {status.isError && (
          <span>
            Cannot access this job.{" "}
            <button className="wedding-secondary" onClick={() => void status.refetch()}>
              Check again
            </button>
          </span>
        )}
        {job?.status === "FAILED" && (
          <span>
            {errors[job.errorCode ?? ""] ?? "Generation failed. Create a new export to retry."}
          </span>
        )}
        {job?.status === "EXPIRED" && <span>This file expired. Create a new export.</span>}
        {job?.status === "SUCCEEDED" && job.expiresAt && (
          <>
            <span>
              Ready · Expires{" "}
              {new Date(job.expiresAt).toLocaleString("en-GB", { timeZone: timezone })} ({timezone})
            </span>
            <button className="wedding-secondary" onClick={download} disabled={busy}>
              Download {job.format}
            </button>
          </>
        )}
        {message && <span>{message}</span>}
      </div>
    </section>
  );
}
