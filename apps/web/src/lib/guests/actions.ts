"use server";

import { randomUUID } from "node:crypto";
import { headers } from "next/headers";
import { WgmsApiError } from "@wgms/api-client";
import { z } from "zod";
import { accountGateway } from "@/lib/account/gateway";
import { getVerifiedBffSession } from "@/lib/auth/bff-session";
import { assertSameOriginMutation, CsrfOriginError } from "@/lib/auth/security";
import { parseWebServerEnv } from "@/lib/env";
import {
  GUEST_IMPORT_POLICIES,
  MAX_CSV_CLIENT_BYTES,
  categoryNameSchema,
  guestFormSchema,
  groupFormSchema,
  type DuplicateGuestHint,
  type GuestCategoryItem,
  type GuestCsvPreviewData,
  type GuestGroupItem,
  type GuestImportJobItem,
  type GuestItem,
} from "./model";

async function requireAuthenticatedGateway() {
  assertSameOriginMutation(
    { method: "POST", headers: new Headers(await headers()) },
    parseWebServerEnv(),
  );
  const session = await getVerifiedBffSession();
  if (session.status !== "authenticated") {
    throw new Error(
      session.status === "unavailable"
        ? "Session verification unavailable. Try again."
        : "Sign in again to continue.",
    );
  }
  return accountGateway(session.accessToken);
}

function mapActionError(error: unknown, fallback: string): { error: string } {
  if (error instanceof CsrfOriginError) {
    return { error: "Reload the page to verify this form." };
  }
  if (error instanceof z.ZodError) {
    return { error: error.issues[0]?.message ?? "Check your input and try again." };
  }
  if (error instanceof WgmsApiError) {
    if (error.status === 403 || error.status === 404) {
      return { error: "This wedding or action is unavailable for your account." };
    }
    if (error.status === 409) {
      return {
        error: error.message || "Record conflict detected. Reload and review before retrying.",
      };
    }
    if (error.status === 400 || error.status === 422) {
      return { error: error.message || "Check the submitted values and try again." };
    }
  }
  if (error instanceof Error && error.message) {
    return { error: error.message };
  }
  return { error: fallback };
}

const saveGuestCommandSchema = z.discriminatedUnion("mode", [
  z.strictObject({
    mode: z.literal("create"),
    eventId: z.uuid(),
    values: guestFormSchema,
  }),
  z.strictObject({
    mode: z.literal("edit"),
    eventId: z.uuid(),
    guestId: z.uuid(),
    expectedVersion: z.int().positive(),
    values: guestFormSchema,
  }),
]);

export async function saveGuestAction(
  input: unknown,
): Promise<{ guest: GuestItem; duplicateHints: DuplicateGuestHint[] } | { error: string }> {
  try {
    const gateway = await requireAuthenticatedGateway();
    const cmd = saveGuestCommandSchema.parse(input);
    const v = cmd.values;
    const isCreate = cmd.mode === "create";
    const empty = isCreate ? undefined : null;

    const payload = {
      ...(cmd.mode === "edit" ? { expectedVersion: cmd.expectedVersion } : {}),
      name: v.name,
      phone: v.phone || empty,
      email: v.email || empty,
      address: v.address || empty,
      relationship: v.relationship || empty,
      categoryId: v.categoryId || empty,
      companionCount: v.companionCount,
      expectedAttendanceStatus: v.expectedAttendanceStatus,
      actualAttendanceStatus: v.actualAttendanceStatus,
      actualAttendanceCount:
        v.actualAttendanceCount === "" ? empty : Number(v.actualAttendanceCount),
      notes: v.notes || empty,
    };

    const endpoint =
      cmd.mode === "edit"
        ? `/api/v1/events/${cmd.eventId}/guests/${cmd.guestId}`
        : `/api/v1/events/${cmd.eventId}/guests`;
    const res = await gateway.request<{
      data: GuestItem;
      meta?: { duplicateHints?: DuplicateGuestHint[] };
    }>(endpoint, {
      method: cmd.mode === "edit" ? "PATCH" : "POST",
      correlationId: randomUUID(),
      body: JSON.stringify(payload),
    });

    return { guest: res.data, duplicateHints: res.meta?.duplicateHints ?? [] };
  } catch (error) {
    return mapActionError(error, "Unable to save guest details.");
  }
}

const archiveGuestSchema = z.strictObject({
  eventId: z.uuid(),
  guestId: z.uuid(),
  expectedVersion: z.int().positive(),
});

export async function archiveGuestAction(
  input: unknown,
): Promise<{ guest: GuestItem } | { error: string }> {
  try {
    const gateway = await requireAuthenticatedGateway();
    const cmd = archiveGuestSchema.parse(input);
    const res = await gateway.request<{ data: GuestItem }>(
      `/api/v1/events/${cmd.eventId}/guests/${cmd.guestId}/archive`,
      {
        method: "POST",
        correlationId: randomUUID(),
        body: JSON.stringify({ expectedVersion: cmd.expectedVersion }),
      },
    );
    return { guest: res.data };
  } catch (error) {
    return mapActionError(error, "Unable to archive guest.");
  }
}

const categoryCommandSchema = z.discriminatedUnion("mode", [
  z.strictObject({ mode: z.literal("create"), eventId: z.uuid(), values: categoryNameSchema }),
  z.strictObject({
    mode: z.literal("update"),
    eventId: z.uuid(),
    categoryId: z.uuid(),
    expectedVersion: z.int().positive(),
    name: categoryNameSchema.shape.name.optional(),
    archived: z.boolean().optional(),
  }),
  z.strictObject({
    mode: z.literal("delete"),
    eventId: z.uuid(),
    categoryId: z.uuid(),
    expectedVersion: z.int().positive(),
  }),
]);

export async function saveCategoryAction(
  input: unknown,
): Promise<{ category?: GuestCategoryItem; deleted?: boolean } | { error: string }> {
  try {
    const gateway = await requireAuthenticatedGateway();
    const cmd = categoryCommandSchema.parse(input);
    const correlationId = randomUUID();

    if (cmd.mode === "create") {
      const res = await gateway.request<{ data: GuestCategoryItem }>(
        `/api/v1/events/${cmd.eventId}/guest-categories`,
        {
          method: "POST",
          correlationId,
          body: JSON.stringify(cmd.values),
        },
      );
      return { category: res.data };
    }

    if (cmd.mode === "delete") {
      await gateway.request(`/api/v1/events/${cmd.eventId}/guest-categories/${cmd.categoryId}`, {
        method: "DELETE",
        correlationId,
        body: JSON.stringify({ expectedVersion: cmd.expectedVersion }),
      });
      return { deleted: true };
    }

    const res = await gateway.request<{ data: GuestCategoryItem }>(
      `/api/v1/events/${cmd.eventId}/guest-categories/${cmd.categoryId}`,
      {
        method: "PATCH",
        correlationId,
        body: JSON.stringify({
          expectedVersion: cmd.expectedVersion,
          ...(cmd.name !== undefined ? { name: cmd.name } : {}),
          ...(cmd.archived !== undefined ? { archived: cmd.archived } : {}),
        }),
      },
    );
    return { category: res.data };
  } catch (error) {
    return mapActionError(error, "Unable to save category.");
  }
}

const groupCommandSchema = z.discriminatedUnion("mode", [
  z.strictObject({ mode: z.literal("create"), eventId: z.uuid(), values: groupFormSchema }),
  z.strictObject({
    mode: z.literal("update"),
    eventId: z.uuid(),
    groupId: z.uuid(),
    expectedVersion: z.int().positive(),
    values: groupFormSchema,
  }),
  z.strictObject({
    mode: z.literal("delete"),
    eventId: z.uuid(),
    groupId: z.uuid(),
    expectedVersion: z.int().positive(),
  }),
]);

export async function saveGroupAction(
  input: unknown,
): Promise<{ group?: GuestGroupItem; deleted?: boolean } | { error: string }> {
  try {
    const gateway = await requireAuthenticatedGateway();
    const cmd = groupCommandSchema.parse(input);
    const correlationId = randomUUID();

    if (cmd.mode === "create") {
      const res = await gateway.request<{ data: GuestGroupItem }>(
        `/api/v1/events/${cmd.eventId}/guest-groups`,
        {
          method: "POST",
          correlationId,
          body: JSON.stringify({
            name: cmd.values.name,
            description: cmd.values.description || undefined,
          }),
        },
      );
      return { group: res.data };
    }

    if (cmd.mode === "delete") {
      await gateway.request(`/api/v1/events/${cmd.eventId}/guest-groups/${cmd.groupId}`, {
        method: "DELETE",
        correlationId,
        body: JSON.stringify({ expectedVersion: cmd.expectedVersion }),
      });
      return { deleted: true };
    }

    const res = await gateway.request<{ data: GuestGroupItem }>(
      `/api/v1/events/${cmd.eventId}/guest-groups/${cmd.groupId}`,
      {
        method: "PATCH",
        correlationId,
        body: JSON.stringify({
          expectedVersion: cmd.expectedVersion,
          name: cmd.values.name,
          description: cmd.values.description || null,
        }),
      },
    );
    return { group: res.data };
  } catch (error) {
    return mapActionError(error, "Unable to save group.");
  }
}

const membershipCommandSchema = z.strictObject({
  mode: z.enum(["add", "remove"]),
  eventId: z.uuid(),
  groupId: z.uuid(),
  guestId: z.uuid(),
});

export async function updateGroupMembershipAction(
  input: unknown,
): Promise<{ ok: true } | { error: string }> {
  try {
    const gateway = await requireAuthenticatedGateway();
    const cmd = membershipCommandSchema.parse(input);
    await gateway.request(
      `/api/v1/events/${cmd.eventId}/guest-groups/${cmd.groupId}/members/${cmd.guestId}`,
      {
        method: cmd.mode === "add" ? "PUT" : "DELETE",
        correlationId: randomUUID(),
      },
    );
    return { ok: true };
  } catch (error) {
    return mapActionError(error, "Unable to update group membership.");
  }
}

const previewImportSchema = z.strictObject({
  eventId: z.uuid(),
  csvContent: z
    .string()
    .min(1, "Select or paste CSV content first.")
    .refine(
      (val) => Buffer.byteLength(val, "utf8") <= MAX_CSV_CLIENT_BYTES,
      "CSV exceeds 1 MiB import limit.",
    ),
  originalFileName: z.string().trim().max(180).optional(),
});

export async function previewGuestImportAction(
  input: unknown,
): Promise<{ preview: GuestCsvPreviewData } | { error: string }> {
  try {
    const gateway = await requireAuthenticatedGateway();
    const cmd = previewImportSchema.parse(input);
    const res = await gateway.request<{ data: GuestCsvPreviewData }>(
      `/api/v1/events/${cmd.eventId}/guest-imports/preview`,
      {
        method: "POST",
        correlationId: randomUUID(),
        body: JSON.stringify({
          csvContent: cmd.csvContent,
          ...(cmd.originalFileName ? { originalFileName: cmd.originalFileName } : {}),
        }),
      },
    );
    return { preview: res.data };
  } catch (error) {
    return mapActionError(error, "Unable to validate CSV preview.");
  }
}

const submitImportSchema = z.strictObject({
  eventId: z.uuid(),
  idempotencyKey: z.uuid(),
  policy: z.enum(GUEST_IMPORT_POLICIES),
  csvContent: previewImportSchema.shape.csvContent,
  originalFileName: z.string().trim().max(180).optional(),
});

export async function submitGuestImportAction(
  input: unknown,
): Promise<{ job: GuestImportJobItem } | { error: string }> {
  try {
    const gateway = await requireAuthenticatedGateway();
    const cmd = submitImportSchema.parse(input);
    const res = await gateway.request<{ data: GuestImportJobItem }>(
      `/api/v1/events/${cmd.eventId}/guest-imports`,
      {
        method: "POST",
        correlationId: randomUUID(),
        idempotencyKey: cmd.idempotencyKey,
        body: JSON.stringify({
          csvContent: cmd.csvContent,
          policy: cmd.policy,
          ...(cmd.originalFileName ? { originalFileName: cmd.originalFileName } : {}),
        }),
      },
    );
    return { job: res.data };
  } catch (error) {
    return mapActionError(error, "Unable to import guest CSV.");
  }
}
