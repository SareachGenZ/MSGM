/**
 * Dot-delimited AMQP topic routing keys and event types (ADR-003).
 */
export const DOMAIN_EVENT_TYPES = {
  AUTH_LOGIN_SUCCEEDED: "auth.login_succeeded",
  AUTH_LOGIN_FAILED: "auth.login_failed",
  AUTH_SESSION_REFRESHED: "auth.session_refreshed",
  AUTH_REFRESH_REUSE_DETECTED: "auth.refresh_reuse_detected",
  AUTH_LOGOUT: "auth.logout",
  AUTH_SESSION_REVOKED: "auth.session_revoked",
  AUTH_SESSIONS_REVOKED_ALL: "auth.sessions_revoked_all",
  AUTH_VERIFICATION_ISSUED: "auth.verification_issued",
  AUTH_EMAIL_VERIFIED: "auth.email_verified",
  AUTH_INVITE_ISSUED: "auth.invite_issued",
  AUTH_INVITE_ACTIVATED: "auth.invite_activated",
  AUTH_PASSWORD_RESET_REQUESTED: "auth.password_reset_requested",
  AUTH_PASSWORD_RESET_COMPLETED: "auth.password_reset_completed",
  AUTH_PUBLIC_SIGNUP_BLOCKED: "auth.public_signup_blocked",
  USER_CREATED: "user.created",
  USER_PROFILE_UPDATED: "user.profile_updated",
  USER_PREFERENCES_UPDATED: "user.preferences_updated",
  USER_ACTIVATED: "user.activated",
  USER_DEACTIVATED: "user.deactivated",
  USER_ROLE_CHANGED: "user.role_changed",
  RBAC_ROLE_CREATED: "rbac.role_created",
  RBAC_ROLE_UPDATED: "rbac.role_updated",
  RBAC_ROLE_PERMISSIONS_UPDATED: "rbac.role_permissions_updated",
  RBAC_PLATFORM_ROLE_ASSIGNED: "rbac.platform_role_assigned",
  RBAC_PLATFORM_ROLE_REVOKED: "rbac.platform_role_revoked",
  RBAC_EVENT_ASSIGNMENT_CREATED: "rbac.event_assignment_created",
  RBAC_EVENT_ASSIGNMENT_UPDATED: "rbac.event_assignment_updated",
  RBAC_EVENT_ASSIGNMENT_REVOKED: "rbac.event_assignment_revoked",
  EVENT_ASSIGNMENT_CHANGED: "event.assignment_changed",
  WEDDING_EVENT_CREATED: "event.created",
  WEDDING_EVENT_STATUS_CHANGED: "event.status_changed",
  GUEST_CREATED: "guest.created",
  GUEST_UPDATED: "guest.updated",
  GUEST_ARCHIVED: "guest.archived",
  GUEST_IMPORT_COMPLETED: "guest.import_completed",
  GUEST_IMPORT_FAILED: "guest.import_failed",
  GUEST_EXPORTED: "guest.exported",
  INVITATION_SENT: "invitation.sent",
  RSVP_SUBMITTED: "rsvp.submitted",
  GIFT_RESUBMITTED: "gift.resubmitted",
  GIFT_SUBMITTED: "gift.submitted",
  GIFT_VERIFIED: "gift.verified",
  GIFT_REJECTED: "gift.rejected",
  GIFT_CORRECTION_REQUESTED: "gift.correction_requested",
  GIFT_CORRECTION_PROPOSED: "gift.correction_proposed",
  GIFT_CORRECTION_APPROVED: "gift.correction_approved",
  GIFT_CORRECTION_REJECTED: "gift.correction_rejected",
  COLLECTION_REVIEW_REQUESTED: "collection.review_requested",
  COLLECTION_SESSION_CHANGED: "collection.session_changed",
  REPORT_GENERATED: "report.generated",
  EXPORT_DOWNLOADED: "report.export_downloaded",
  FILE_STATUS_CHANGED: "file.status_changed",
  AUDIT_ENTRY_RECORDED: "audit.entry_recorded",
} as const;

export type DomainEventType = (typeof DOMAIN_EVENT_TYPES)[keyof typeof DOMAIN_EVENT_TYPES];

export interface DomainEventEnvelope<TPayload = Record<string, unknown>> {
  readonly eventId: string;
  readonly eventType: DomainEventType;
  readonly schemaVersion: 1;
  readonly aggregateId: string;
  readonly aggregateVersion: number;
  readonly eventIdScope: string;
  readonly occurredAt: string;
  readonly correlationId: string;
  readonly payload: TPayload;
}

export interface GiftProjectionEventPayload {
  readonly attachmentCount?: number;
  readonly giftId: string;
  readonly eventIdScope: string;
  readonly version: number;
  readonly status: "PENDING" | "VERIFIED" | "REJECTED" | "REQUIRES_CORRECTION";
  readonly type: "CASH" | "PHYSICAL" | "OTHER";
  readonly categoryId: string | null;
  readonly categoryNameSnapshot: string | null;
  readonly effectiveAmount: string | null;
  readonly currency: "KHR" | "USD" | null;
  readonly estimateAmount: string | null;
  readonly estimateCurrency: "KHR" | "USD" | null;
  readonly guestId: string;
  readonly collectorId: string;
  readonly collectedAt: string;
}
