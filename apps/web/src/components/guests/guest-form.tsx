"use client";

import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { useForm } from "react-hook-form";
import { useCurrentForm, useEventContext } from "@/components/events/query-boundary";
import { saveGuestAction } from "@/lib/guests/actions";
import {
  ACTUAL_ATTENDANCE_VALUES,
  EXPECTED_ATTENDANCE_VALUES,
  actualAttendanceLabels,
  expectedAttendanceLabels,
  guestFormSchema,
  type DuplicateGuestHint,
  type GuestCategoryItem,
  type GuestFormValues,
  type GuestItem,
} from "@/lib/guests/model";
import { guestDuplicatesQuery } from "@/lib/guests/queries";

export interface GuestFormProps {
  readonly eventId: string;
  readonly guest?: GuestItem;
  readonly categories: readonly GuestCategoryItem[];
  readonly onCancel: () => void;
  readonly onSaved: (guest: GuestItem, hints: DuplicateGuestHint[]) => void;
}

function defaultFormValues(guest?: GuestItem): GuestFormValues {
  return {
    name: guest?.name ?? "",
    phone: guest?.phone ?? "",
    email: guest?.email ?? "",
    address: guest?.address ?? "",
    relationship: guest?.relationship ?? "",
    categoryId: guest?.categoryId ?? "",
    companionCount: guest?.companionCount ?? 0,
    expectedAttendanceStatus: guest?.expectedAttendanceStatus ?? "PENDING",
    actualAttendanceStatus: guest?.actualAttendanceStatus ?? "UNKNOWN",
    actualAttendanceCount:
      guest?.actualAttendanceCount !== null && guest?.actualAttendanceCount !== undefined
        ? String(guest.actualAttendanceCount)
        : "",
    notes: guest?.notes ?? "",
  };
}

/**
 * Event-scoped create/edit guest form with advisory non-blocking duplicate hints.
 */
export function GuestForm({ eventId, guest, categories, onCancel, onSaved }: GuestFormProps) {
  const { scope } = useEventContext();
  const queryClient = useQueryClient();
  const isCurrent = useCurrentForm();
  const [serverError, setServerError] = useState<string | null>(null);
  const [dupProbe, setDupProbe] = useState<{ name: string; phone: string; email: string } | null>(
    null,
  );

  const form = useForm<GuestFormValues>({
    defaultValues: defaultFormValues(guest),
  });
  const errors = form.formState.errors;
  const submitting = form.formState.isSubmitting;

  const dupQuery = useQuery({
    ...guestDuplicatesQuery(scope, {
      name: dupProbe?.name ?? "",
      phone: dupProbe?.phone ?? "",
      email: dupProbe?.email ?? "",
      excludeGuestId: guest?.id,
    }),
    enabled:
      !!dupProbe &&
      (dupProbe.name.trim().length > 0 ||
        dupProbe.phone.trim().length > 0 ||
        dupProbe.email.trim().length > 0),
  });

  function checkDuplicates() {
    const { name, phone, email } = form.getValues();
    if (!name.trim() && !phone.trim() && !email.trim()) {
      setDupProbe(null);
      return;
    }
    setDupProbe({ name: name.trim(), phone: phone.trim(), email: email.trim() });
  }

  async function onSubmit(raw: GuestFormValues) {
    setServerError(null);
    const parsed = guestFormSchema.safeParse({
      ...raw,
      companionCount: Number(raw.companionCount),
    });
    if (!parsed.success) {
      for (const issue of parsed.error.issues) {
        const field = issue.path[0];
        if (typeof field === "string") {
          form.setError(field as keyof GuestFormValues, { message: issue.message });
        }
      }
      return;
    }

    const res = await saveGuestAction(
      guest
        ? {
            mode: "edit",
            eventId,
            guestId: guest.id,
            expectedVersion: guest.version,
            values: parsed.data,
          }
        : {
            mode: "create",
            eventId,
            values: parsed.data,
          },
    );
    if (!isCurrent()) return;
    if ("error" in res) {
      setServerError(res.error);
      return;
    }

    await queryClient.invalidateQueries({ queryKey: ["weddings", scope.partition, scope.eventId] });
    onSaved(res.guest, res.duplicateHints);
  }

  const activeCategories = categories.filter((c) => !c.archivedAt || c.id === guest?.categoryId);

  return (
    <form
      className="wedding-panel wedding-editor"
      onSubmit={(e) => void form.handleSubmit(onSubmit)(e)}
      noValidate
    >
      <fieldset>
        <legend>{guest ? `Edit guest: ${guest.name}` : "Add guest"}</legend>
        {serverError && (
          <p role="alert" className="wide">
            {serverError}
          </p>
        )}

        <label className="wide">
          <span>Full name *</span>
          <input
            type="text"
            maxLength={160}
            aria-invalid={!!errors.name}
            {...form.register("name")}
          />
          {errors.name && <small role="alert">{errors.name.message}</small>}
        </label>

        <label>
          <span>Phone</span>
          <input
            type="tel"
            maxLength={40}
            placeholder="+855 12 345 678"
            aria-invalid={!!errors.phone}
            {...form.register("phone")}
          />
          {errors.phone && <small role="alert">{errors.phone.message}</small>}
        </label>

        <label>
          <span>Email</span>
          <input
            type="email"
            maxLength={254}
            aria-invalid={!!errors.email}
            {...form.register("email")}
          />
          {errors.email && <small role="alert">{errors.email.message}</small>}
        </label>

        <div className="wide flex flex-wrap items-center gap-3">
          <button type="button" className="wedding-secondary" onClick={checkDuplicates}>
            Check possible duplicates
          </button>
          <small>Advisory only: legitimate guests with identical names are still allowed.</small>
        </div>

        {dupQuery.isFetching && (
          <p role="status" className="wide">
            Checking possible duplicate guests…
          </p>
        )}
        {dupQuery.data && dupQuery.data.data.length > 0 && (
          <div
            role="status"
            aria-live="polite"
            className="wide rounded-lg border border-amber-400/60 bg-amber-50/70 p-3 dark:bg-amber-950/30"
          >
            <strong>Possible duplicate guests in this wedding:</strong>
            <ul className="mt-1 list-disc pl-5 text-sm">
              {dupQuery.data.data.map((hint) => (
                <li key={hint.id}>
                  {hint.name} ({hint.matchReasons.join(", ")}){hint.phone ? ` · ${hint.phone}` : ""}
                  {hint.email ? ` · ${hint.email}` : ""}
                </li>
              ))}
            </ul>
          </div>
        )}
        {dupProbe && dupQuery.data && dupQuery.data.data.length === 0 && !dupQuery.isFetching && (
          <p role="status" className="wide">
            No matching duplicate candidates found.
          </p>
        )}

        <label>
          <span>Relationship to couple</span>
          <input type="text" maxLength={120} {...form.register("relationship")} />
          {errors.relationship && <small role="alert">{errors.relationship.message}</small>}
        </label>

        <label>
          <span>Category</span>
          <select
            {...form.register("categoryId")}
            disabled={activeCategories.length === 0 && !guest?.categoryId}
          >
            <option value="">Uncategorized</option>
            {activeCategories.map((cat) => (
              <option key={cat.id} value={cat.id}>
                {cat.name}
                {cat.archivedAt ? " (Archived)" : ""}
              </option>
            ))}
          </select>
        </label>

        <label className="wide">
          <span>Address</span>
          <input type="text" maxLength={300} {...form.register("address")} />
          {errors.address && <small role="alert">{errors.address.message}</small>}
        </label>

        <label>
          <span>Expected RSVP status (D16)</span>
          <select {...form.register("expectedAttendanceStatus")}>
            {EXPECTED_ATTENDANCE_VALUES.map((val) => (
              <option key={val} value={val}>
                {expectedAttendanceLabels[val]}
              </option>
            ))}
          </select>
        </label>

        <label>
          <span>Accompanying guests</span>
          <input
            type="number"
            min={0}
            max={50}
            aria-invalid={!!errors.companionCount}
            {...form.register("companionCount")}
          />
          {errors.companionCount && <small role="alert">{errors.companionCount.message}</small>}
        </label>

        <label>
          <span>Actual attendance status (D16)</span>
          <select {...form.register("actualAttendanceStatus")}>
            {ACTUAL_ATTENDANCE_VALUES.map((val) => (
              <option key={val} value={val}>
                {actualAttendanceLabels[val]}
              </option>
            ))}
          </select>
        </label>

        <label>
          <span>Actual headcount (optional)</span>
          <input
            type="text"
            inputMode="numeric"
            placeholder="Blank if unknown"
            aria-invalid={!!errors.actualAttendanceCount}
            {...form.register("actualAttendanceCount")}
          />
          {errors.actualAttendanceCount && (
            <small role="alert">{errors.actualAttendanceCount.message}</small>
          )}
        </label>

        <label className="wide">
          <span>Notes</span>
          <textarea rows={3} maxLength={1000} {...form.register("notes")} />
          {errors.notes && <small role="alert">{errors.notes.message}</small>}
        </label>
      </fieldset>

      <div className="wedding-section wedding-actions">
        <button type="submit" className="wedding-primary" disabled={submitting}>
          {submitting ? "Saving…" : guest ? "Save changes" : "Create guest"}
        </button>
        <button
          type="button"
          className="wedding-secondary"
          onClick={onCancel}
          disabled={submitting}
        >
          Cancel
        </button>
      </div>
    </form>
  );
}
