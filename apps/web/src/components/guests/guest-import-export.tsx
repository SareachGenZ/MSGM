"use client";

import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useId, useState, type ChangeEvent } from "react";
import { useEventContext } from "@/components/events/query-boundary";
import { previewGuestImportAction, submitGuestImportAction } from "@/lib/guests/actions";
import {
  GUEST_IMPORT_POLICIES,
  MAX_CSV_CLIENT_BYTES,
  type GuestCsvPreviewData,
  type GuestFilterState,
  type GuestImportJobItem,
  type GuestImportPolicy,
} from "@/lib/guests/model";
import {
  fetchGuestCsvExport,
  guestImportErrorsQuery,
  guestImportsQuery,
} from "@/lib/guests/queries";

export interface GuestImportExportProps {
  readonly eventId: string;
  readonly locked: boolean;
  readonly canImport: boolean;
  readonly canExport: boolean;
  readonly filters: GuestFilterState;
  readonly showImportPanel: boolean;
}

/**
 * Accessible CSV import workflow (preview, row errors, D10 policy, safe Idempotency-Key retries)
 * and authorized filter-scoped CSV export trigger.
 */
export function GuestImportExport({
  eventId,
  locked,
  canImport,
  canExport,
  filters,
  showImportPanel,
}: GuestImportExportProps) {
  const { scope } = useEventContext();
  const queryClient = useQueryClient();
  const csvFieldId = useId();
  const fileInputId = useId();

  const [csvContent, setCsvContent] = useState("");
  const [fileName, setFileName] = useState<string | undefined>(undefined);
  const [policy, setPolicy] = useState<GuestImportPolicy>("PARTIAL_SUCCESS");
  const [idemKey, setIdemKey] = useState<string | null>(null);
  const [preview, setPreview] = useState<GuestCsvPreviewData | null>(null);
  const [committedJob, setCommittedJob] = useState<GuestImportJobItem | null>(null);
  const [selectedJobId, setSelectedJobId] = useState<string | null>(null);
  const [errorCursor, setErrorCursor] = useState<string | undefined>(undefined);
  const [busy, setBusy] = useState<"preview" | "import" | "export" | null>(null);
  const [panelError, setPanelError] = useState<string | null>(null);
  const [exportMessage, setExportMessage] = useState<string | null>(null);

  const importsEnabled = showImportPanel && canImport;
  const recentImports = useQuery(guestImportsQuery(scope, importsEnabled));
  const activeErrorJobId = selectedJobId ?? committedJob?.id ?? null;
  const importErrors = useQuery(
    guestImportErrorsQuery(
      scope,
      activeErrorJobId,
      errorCursor,
      importsEnabled && !!activeErrorJobId,
    ),
  );

  function updateCsvDraft(nextContent: string, nextFileName?: string) {
    setCsvContent(nextContent);
    if (nextFileName !== undefined) setFileName(nextFileName);
    // Rotate Idempotency-Key whenever payload changes (Design §10.4)
    setIdemKey(null);
    setPreview(null);
    setPanelError(null);
  }

  async function onPickFile(event: ChangeEvent<HTMLInputElement>) {
    setPanelError(null);
    const file = event.target.files?.[0];
    if (!file) return;
    if (file.size > MAX_CSV_CLIENT_BYTES) {
      setPanelError("Selected CSV file exceeds the 1 MiB limit.");
      return;
    }
    try {
      const text = await file.text();
      updateCsvDraft(text, file.name);
    } catch {
      setPanelError("Unable to read selected file.");
    }
  }

  async function handlePreview() {
    setPanelError(null);
    setCommittedJob(null);
    if (!csvContent.trim()) {
      setPanelError("Select a CSV file or paste CSV rows to preview.");
      return;
    }
    setBusy("preview");
    const res = await previewGuestImportAction({
      eventId,
      csvContent,
      originalFileName: fileName,
    });
    setBusy(null);
    if ("error" in res) {
      setPanelError(res.error);
      return;
    }
    setPreview(res.preview);
  }

  async function handleImport() {
    setPanelError(null);
    if (!csvContent.trim()) {
      setPanelError("Select a CSV file or paste CSV rows before importing.");
      return;
    }
    const key = idemKey ?? crypto.randomUUID();
    setIdemKey(key);
    setBusy("import");

    const res = await submitGuestImportAction({
      eventId,
      idempotencyKey: key,
      policy,
      csvContent,
      originalFileName: fileName,
    });
    setBusy(null);
    if ("error" in res) {
      setPanelError(res.error);
      return;
    }

    setCommittedJob(res.job);
    setSelectedJobId(res.job.id);
    setErrorCursor(undefined);
    // Clear committed draft after acknowledgement; retain result summary
    setCsvContent("");
    setFileName(undefined);
    setPreview(null);
    setIdemKey(null);
    await queryClient.invalidateQueries({ queryKey: ["weddings", scope.partition, scope.eventId] });
  }

  async function handleExport() {
    if (!canExport) return;
    setPanelError(null);
    setExportMessage(null);
    setBusy("export");
    try {
      const { blob, filename } = await fetchGuestCsvExport(scope, filters);
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = filename;
      anchor.rel = "noopener";
      document.body.append(anchor);
      anchor.click();
      anchor.remove();
      URL.revokeObjectURL(url);
      setExportMessage(`Exported ${filename} with active filters.`);
    } catch {
      setPanelError("Unable to export guest CSV right now. Check your permissions and try again.");
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="space-y-4">
      {canExport && (
        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            className="wedding-secondary"
            disabled={busy !== null}
            onClick={() => void handleExport()}
          >
            {busy === "export" ? "Preparing CSV…" : "Export filtered CSV"}
          </button>
          {exportMessage && <small role="status">{exportMessage}</small>}
        </div>
      )}

      {showImportPanel && canImport && (
        <section className="wedding-panel wedding-section space-y-4" aria-label="Guest CSV import">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2>Import guests from CSV</h2>
              <p>
                Required column: <code>name</code>. Optional: <code>phone</code>, <code>email</code>
                , <code>category</code>, <code>companionCount</code>,{" "}
                <code>expectedAttendance</code>, <code>actualAttendance</code>,{" "}
                <code>relationship</code>, <code>address</code>, <code>notes</code>.
              </p>
            </div>
            {locked && <span className="wedding-status">Read-only event</span>}
          </div>

          {panelError && <p role="alert">{panelError}</p>}

          {!locked && (
            <>
              <div className="grid gap-3 md:grid-cols-2">
                <label htmlFor={fileInputId} className="block">
                  <span>CSV file (max 1 MiB, up to 5,000 rows)</span>
                  <input
                    id={fileInputId}
                    type="file"
                    accept=".csv,text/csv"
                    onChange={(e) => void onPickFile(e)}
                    disabled={busy !== null}
                  />
                </label>

                <label>
                  <span>Import policy (D10)</span>
                  <select
                    value={policy}
                    onChange={(e) => {
                      setPolicy(e.target.value as GuestImportPolicy);
                      setIdemKey(null);
                    }}
                    disabled={busy !== null}
                  >
                    {GUEST_IMPORT_POLICIES.map((p) => (
                      <option key={p} value={p}>
                        {p === "PARTIAL_SUCCESS"
                          ? "Partial success (import valid rows, report invalid rows)"
                          : "All or nothing (cancel all inserts if any row fails)"}
                      </option>
                    ))}
                  </select>
                </label>
              </div>

              <label htmlFor={csvFieldId} className="block">
                <span>CSV content</span>
                <textarea
                  id={csvFieldId}
                  rows={5}
                  placeholder={
                    "name,phone,email,category,companionCount,expectedAttendance\nSokha Chanthou,+855 12 111 222,sokha@example.test,Family,1,ACCEPTED"
                  }
                  value={csvContent}
                  onChange={(e) => updateCsvDraft(e.target.value)}
                  disabled={busy !== null}
                />
              </label>

              <div className="wedding-actions">
                <button
                  type="button"
                  className="wedding-secondary"
                  disabled={busy !== null}
                  onClick={() => void handlePreview()}
                >
                  {busy === "preview" ? "Validating CSV…" : "Preview & validate rows"}
                </button>
                <button
                  type="button"
                  className="wedding-primary"
                  disabled={busy !== null || !csvContent.trim()}
                  onClick={() => void handleImport()}
                >
                  {busy === "import"
                    ? "Importing…"
                    : idemKey
                      ? "Retry import (safe key retained)"
                      : "Start guest import"}
                </button>
              </div>
            </>
          )}

          {preview && (
            <div className="space-y-3 rounded-xl border border-[var(--border-subtle)] p-4">
              <div className="flex flex-wrap items-center gap-3">
                <h3>Preview summary</h3>
                <span className="wedding-status">Total: {preview.rowCounts.total}</span>
                <span className="wedding-status" data-status="ACTIVE">
                  Valid: {preview.rowCounts.valid}
                </span>
                <span
                  className="wedding-status"
                  data-status={preview.rowCounts.invalid > 0 ? "CANCELLED" : "COMPLETED"}
                >
                  Invalid: {preview.rowCounts.invalid}
                </span>
                {preview.duplicateHintCount > 0 && (
                  <span className="wedding-status" data-status="UPCOMING">
                    Duplicate hints: {preview.duplicateHintCount}
                  </span>
                )}
              </div>

              <div className="overflow-x-auto">
                <table className="min-w-full text-left text-sm">
                  <thead>
                    <tr>
                      <th scope="col">Row #</th>
                      <th scope="col">Status</th>
                      <th scope="col">Guest</th>
                      <th scope="col">Validation / Duplicate hints</th>
                    </tr>
                  </thead>
                  <tbody>
                    {preview.rows.map((row) => (
                      <tr key={row.rowNumber}>
                        <td>Row {row.rowNumber}</td>
                        <td>
                          <span
                            className="wedding-status"
                            data-status={row.valid ? "ACTIVE" : "CANCELLED"}
                          >
                            {row.valid ? "Valid" : (row.errorCode ?? "Invalid")}
                          </span>
                        </td>
                        <td>
                          {row.guest ? (
                            <>
                              <div>{row.guest.name}</div>
                              <small>
                                {[row.guest.phone, row.guest.email, row.guest.categoryName]
                                  .filter(Boolean)
                                  .join(" · ") || "No contact details"}
                              </small>
                            </>
                          ) : (
                            <em>Row validation failed</em>
                          )}
                        </td>
                        <td>
                          {!row.valid && (
                            <div role="alert" className="text-sm">
                              <strong>{row.errorMessage}</strong>
                              {row.fieldErrors.length > 0 && (
                                <ul className="mt-1 list-disc pl-4">
                                  {row.fieldErrors.map((fe, idx) => (
                                    <li key={`${fe.field}-${idx}`}>
                                      <code>{fe.field}</code>: {fe.message}
                                    </li>
                                  ))}
                                </ul>
                              )}
                            </div>
                          )}
                          {row.valid && row.duplicateHints.length > 0 && (
                            <small>
                              Advisory match:{" "}
                              {row.duplicateHints
                                .map((h) => `${h.name} (${h.matchReasons.join("/")})`)
                                .join("; ")}
                            </small>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {preview.rowsTruncated && (
                <small>Showing first 1,000 preview rows; all rows are validated on import.</small>
              )}
            </div>
          )}

          {committedJob && (
            <div
              role="status"
              aria-live="polite"
              className="rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-muted)] p-4"
            >
              <strong>
                Import {committedJob.status.replaceAll("_", " ")} ({committedJob.policy})
              </strong>
              <p>
                Imported {committedJob.rowCounts.imported} of {committedJob.rowCounts.total} rows
                {committedJob.rowCounts.invalid > 0
                  ? ` · ${committedJob.rowCounts.invalid} invalid`
                  : ""}
                {committedJob.rowCounts.skipped > 0
                  ? ` · ${committedJob.rowCounts.skipped} skipped`
                  : ""}
                .
              </p>
            </div>
          )}

          {recentImports.data && recentImports.data.length > 0 && (
            <div className="space-y-2">
              <h3>Recent import jobs</h3>
              <ul className="space-y-2">
                {recentImports.data.map((job) => (
                  <li
                    key={job.id}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[var(--border-subtle)] p-3 text-sm"
                  >
                    <div>
                      <strong>{job.originalFileName || "CSV import"}</strong> ·{" "}
                      <span
                        className="wedding-status"
                        data-status={
                          job.status === "COMPLETED"
                            ? "ACTIVE"
                            : job.status === "FAILED"
                              ? "CANCELLED"
                              : "UPCOMING"
                        }
                      >
                        {job.status}
                      </span>{" "}
                      <small>
                        {job.rowCounts.imported} imported / {job.rowCounts.invalid} invalid /{" "}
                        {job.rowCounts.skipped} skipped ({job.policy})
                      </small>
                    </div>
                    {(job.rowCounts.invalid > 0 || job.rowCounts.skipped > 0) && (
                      <button
                        type="button"
                        className="wedding-secondary"
                        onClick={() => {
                          setSelectedJobId(job.id);
                          setErrorCursor(undefined);
                        }}
                      >
                        Inspect error rows
                      </button>
                    )}
                  </li>
                ))}
              </ul>
            </div>
          )}

          {activeErrorJobId && importErrors.data && importErrors.data.data.length > 0 && (
            <div className="space-y-2 rounded-xl border border-[var(--border-subtle)] p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3>Import row errors</h3>
                <button
                  type="button"
                  className="wedding-secondary"
                  onClick={() => setSelectedJobId(null)}
                >
                  Close error list
                </button>
              </div>
              <div className="overflow-x-auto">
                <table className="min-w-full text-left text-sm">
                  <thead>
                    <tr>
                      <th scope="col">Row #</th>
                      <th scope="col">Outcome</th>
                      <th scope="col">Code</th>
                      <th scope="col">Details</th>
                    </tr>
                  </thead>
                  <tbody>
                    {importErrors.data.data.map((err) => (
                      <tr key={err.id}>
                        <td>Row {err.rowNumber}</td>
                        <td>{err.outcome}</td>
                        <td>
                          <code>{err.errorCode ?? "-"}</code>
                        </td>
                        <td>{err.errorMessage ?? "-"}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {importErrors.data.meta.hasMore && importErrors.data.meta.nextCursor && (
                <button
                  type="button"
                  className="wedding-secondary"
                  onClick={() => setErrorCursor(importErrors.data?.meta.nextCursor ?? undefined)}
                >
                  Load more error rows
                </button>
              )}
            </div>
          )}
        </section>
      )}
    </div>
  );
}
