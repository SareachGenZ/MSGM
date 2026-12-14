"use client";
import Link from "next/link";
import { useState } from "react";
import { useForm } from "react-hook-form";
import { fields, localDateTime, toInstant, type Wedding, type Fields } from "@/lib/events/model";
import { useCurrentForm } from "./query-boundary";
import { saveEvent } from "@/lib/events/actions";

export function WeddingEditor({ event, requestKey }: { event?: Wedding; requestKey?: string }) {
  const current = useCurrentForm();
  const [error, setError] = useState("");
  const {
    register,
    handleSubmit,
    formState: { isSubmitting },
  } = useForm<Fields>({
    defaultValues: {
      title: event?.title ?? "",
      coupleNames: event?.coupleNames ?? ["", ""],
      local: event ? localDateTime(event.startsAt, event.timezone) : "",
      timezone: event?.timezone ?? "Asia/Phnom_Penh",
      venue: event?.venue ?? "",
      contact: event?.contact ?? "",
      location: event?.location ?? "",
      description: event?.description ?? "",
    },
  });
  const back = event ? "/events/" + event.id : "/events";
  async function submit(values: Fields) {
    setError("");
    const validated = fields.safeParse(values);
    if (!validated.success) {
      setError("Enter the wedding title, names, date and time zone.");
      return;
    }
    if (!toInstant(values.local, values.timezone)) {
      setError("Check the time zone and date. Choose a time that occurs exactly once.");
      return;
    }
    try {
      const result = await saveEvent(
        event
          ? { kind: "edit", id: event.id, version: event.version, values }
          : { kind: "create", key: requestKey, values },
      );
      if (!current()) return;
      if ("error" in result) {
        setError(result.error);
        return;
      }
      window.location.assign("/events/" + result.id);
    } catch {
      setError("Check your connection and retry with the same details.");
    }
  }
  return (
    <>
      <Link href={back}>← {event ? "Wedding details" : "Wedding events"}</Link>
      <h1>{event ? "Edit wedding" : "New wedding"}</h1>
      <form className="wedding-panel wedding-editor" onSubmit={handleSubmit(submit)}>
        <fieldset disabled={isSubmitting}>
          <legend>Wedding details</legend>
          <label className="wide">
            Wedding title
            <input {...register("title")} required placeholder="Wedding celebration" />
          </label>
          {(event?.coupleNames ?? ["", ""]).map((_, i) => (
            <label key={i}>
              Partner {i + 1} name
              <input {...register(`coupleNames.${i}`)} required />
            </label>
          ))}
          <label>
            Local date and time
            <input type="datetime-local" step="1" required {...register("local")} />
          </label>
          <label>
            Time zone
            <input list="wedding-zones" required {...register("timezone")} />
            <datalist id="wedding-zones">
              {["Asia/Phnom_Penh", "Asia/Bangkok", "Asia/Singapore", "Asia/Ho_Chi_Minh", "UTC"].map(
                (zone) => (
                  <option key={zone} value={zone} />
                ),
              )}
            </datalist>
          </label>
        </fieldset>
        <fieldset disabled={isSubmitting}>
          <legend>
            Venue and contact <small>Optional</small>
          </legend>
          <label>
            Venue
            <input {...register("venue")} />
          </label>
          <label>
            Location
            <input {...register("location")} />
          </label>
          <label className="wide">
            Contact information
            <input {...register("contact")} />
          </label>
          <label className="wide">
            Description
            <textarea rows={3} {...register("description")} />
          </label>
        </fieldset>
        {error && <p role="alert">{error}</p>}
        <div className="wedding-footer">
          <Link href={back}>Cancel</Link>
          <button disabled={isSubmitting} className="wedding-primary">
            {isSubmitting ? "Saving…" : event ? "Save changes" : "Create wedding"}
          </button>
        </div>
      </form>
    </>
  );
}
