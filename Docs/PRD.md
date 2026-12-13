# Wedding Gift Management System (WGMS)
## Product Requirements Document (PRD)

**Version:** 1.0 | **Status:** Baseline and Gate G0 approved (2026-12-10 — Dim Sareach)  
**Repository:** `Docs/PRD.md`  
**Baseline:** `Docs/PROJECT_PROPOSAL.md` v1.0  
**Product:** Private web-based wedding gift management application  
**Methodology:** Agile SDLC | **Architecture:** Independently deployable microservices

## 1. Purpose and product vision

WGMS shall replace handwritten wedding gift books and fragmented spreadsheets with a secure, event-scoped system for wedding owners, administrators, collectors and auditors. It shall support guest registration, invitations, RSVP, cash and physical gift collection, verification, correction, reporting and administration. This document defines product behavior and testable requirements; detailed schema, API contracts and deployment configurations belong in `Design.md`.

The proposal is the baseline, not evidence of an implemented system. Requirements below are proposed for approval. All 24 scope modules remain in the first-release roadmap. Priorities indicate sequencing, not removal of scope.

## 2. Goals, scope and success measures

- Accurate, auditable gift records and separate KHR/USD totals.
- Fast guest lookup and gift entry during a wedding.
- Multiple isolated events, with least-privilege access.
- Responsive authenticated interface; no public marketing site.
- Reliable exports, monitoring, backup and recovery.
- No payment processing, banking, marketplace, cryptocurrency or offline synchronization in initial release.
- Success measures: zero unauthorized cross-event access in acceptance tests; zero duplicate records in idempotent retry tests; exact reconciliation of verified amounts; completion of all critical workflows in UAT. Operational workload targets remain proposed.

## 3. Stakeholders and permissions

The wedding owner manages their events; administrators operate delegated events; collectors submit gifts; viewers/auditors read authorized information; super administrators manage platform operations. Roles alone never grant event access. Active assignment or ownership and explicit operation permission are required. Platform support access to private event records requires approved policy and audit.


### 3.1 Permission matrix

All event-level permissions require ownership or an active assignment. Platform administration does not automatically grant unrestricted access to private gift information; any exceptional access policy must be explicitly approved and audited.

| Operation | Super Admin | Owner | Wedding Admin | Collection Staff | Viewer |
| --- | --- | --- | --- | --- | --- |
| Platform settings | Yes | No | No | No | No |
| Create wedding event | Policy-based | Yes | No | No | No |
| Manage assigned event | Policy-based | Yes | Assigned | No | No |
| Manage guests and invitations | Policy-based | Yes | Assigned | Limited guest registration | Read only |
| Submit gifts | Policy-based | Yes | Assigned | Assigned | No |
| Verify or correct gifts | Policy-based | Authorized | Authorized | No | No |
| Export reports | Policy-based | Yes | Authorized | No by default | Explicit permission |
| Manage event staff | Policy-based | Yes | Delegated | No | No |
| Review audit history | Authorized | Event only | Authorized | Own activity if permitted | Authorized read only |

Proposed separation of duties: a collector should not verify their own submission. Any exception for small weddings must be explicitly approved and audited.


### 3.2 Permission enforcement

Use deny-by-default checks for every read, mutation, list, count, download and export. A collector cannot verify their own record by default. Permission revocation must take effect according to the approved token revocation policy; sensitive mutations must check current authorization. The UI hides unavailable actions but is not a security boundary.

## 4. Functional requirements

Requirement IDs are stable and suitable for backlog and test references. P0 = foundational or critical path; P1 = extended release scope. All are required for full initial release unless explicitly conditional. Each feature listed below is a proposed requirement, not an implemented feature.

### 4.1 Authentication and Authorization — P0

**User story:** As a user, I want secure sign-in so that only authorized people can access wedding data.


Provide a secure authentication system.

Features:

- **FR-01-01:** User registration where enabled.
- **FR-01-02:** User login and logout.
- **FR-01-03:** Email verification.
- **FR-01-04:** Forgot password.
- **FR-01-05:** Password reset.
- **FR-01-06:** Secure session management.
- **FR-01-07:** JWT-based API authentication.
- **FR-01-08:** Auth.js integration.
- **FR-01-09:** Role-Based Access Control (RBAC).
- **FR-01-10:** Permission-based authorization.
- **FR-01-11:** Account activation and deactivation.
- **FR-01-12:** Session expiration.
- **FR-01-13:** Session revocation.
- **FR-01-14:** Login activity tracking.
- **FR-01-15:** Rate limiting for authentication endpoints.

Security requirements:

- **FR-01-16:** Password hashing using Argon2id or an appropriately configured password hashing algorithm.
- **FR-01-17:** Secure HTTP-only cookies for browser authentication.
- **FR-01-18:** CSRF protection where applicable.
- **FR-01-19:** JWT validation and expiration.
- **FR-01-20:** Refresh token rotation and revocation if refresh tokens are used.
- **FR-01-21:** Brute-force protection.
- **FR-01-22:** Secure password reset tokens.

**Acceptance scenario AC-M01:** Valid credentials establish a session; invalid credentials fail without account disclosure; revoked or expired sessions cannot perform protected operations.


### 4.2 User Management — P0

**User story:** As an administrator, I want to manage accounts and assignments so that staff have appropriate access.


Manage users who have permission to access the system.

Features:

- **FR-02-01:** Create users.
- **FR-02-02:** Update user information.
- **FR-02-03:** View user profiles.
- **FR-02-04:** Activate and deactivate accounts.
- **FR-02-05:** Assign roles.
- **FR-02-06:** Assign permissions.
- **FR-02-07:** Assign users to wedding events.
- **FR-02-08:** View user activity.
- **FR-02-09:** Manage account status.

**Acceptance scenario AC-M02:** Deactivation blocks protected requests; an assignment to event A does not permit access to event B; changes appear in audit history.


### 4.3 Dashboard and Analytics — P1

**User story:** As an owner, I want an accurate overview of my wedding operations.


Provide a centralized dashboard with important operational information.

Dashboard widgets:

- **FR-03-01:** Total wedding events.
- **FR-03-02:** Upcoming wedding events.
- **FR-03-03:** Total registered guests.
- **FR-03-04:** Confirmed guests.
- **FR-03-05:** Pending RSVPs.
- **FR-03-06:** Total cash gifts.
- **FR-03-07:** Total physical gifts.
- **FR-03-08:** Total gift records.
- **FR-03-09:** Gifts awaiting verification.
- **FR-03-10:** Recent activities.
- **FR-03-11:** Recent gift collections.
- **FR-03-12:** Gift collection trends.
- **FR-03-13:** Event performance summaries.

Dashboard information must respect user roles and event-level permissions.

**Acceptance scenario AC-M03:** Dashboard counts match permitted event filters; currency totals are separate; pending gifts are not included in verified totals.


### 4.4 Wedding Event Management — P0

**User story:** As an owner, I want to manage multiple events independently.


Allow authorized users to create and manage wedding events.

Features:

- **FR-04-01:** Create wedding events.
- **FR-04-02:** Update event information.
- **FR-04-03:** View event details.
- **FR-04-04:** Archive completed events.
- **FR-04-05:** Manage event status.
- **FR-04-06:** Set wedding date and time.
- **FR-04-07:** Configure event location.
- **FR-04-08:** Manage event descriptions.
- **FR-04-09:** Upload wedding images.
- **FR-04-10:** Manage event-specific settings.
- **FR-04-11:** Assign administrators and staff.
- **FR-04-12:** View event activity history.

Suggested event statuses:

- **FR-04-13:** Draft
- **FR-04-14:** Upcoming
- **FR-04-15:** Active
- **FR-04-16:** Completed
- **FR-04-17:** Archived
- **FR-04-18:** Cancelled

The system should support multiple wedding events under authorized ownership.

**Acceptance scenario AC-M04:** Creating an event creates an owner assignment; invalid transitions fail; archived events reject writes unless reopened by authorized action.


### 4.5 Wedding Information Management — P0

**User story:** As an owner, I want to maintain wedding details.


Manage important wedding details.

Information:

- **FR-05-01:** Couple names.
- **FR-05-02:** Wedding title.
- **FR-05-03:** Wedding date.
- **FR-05-04:** Wedding time.
- **FR-05-05:** Venue information.
- **FR-05-06:** Wedding location.
- **FR-05-07:** Contact information.
- **FR-05-08:** Wedding description.
- **FR-05-09:** Cover image.
- **FR-05-10:** Additional wedding images.

**Acceptance scenario AC-M05:** Required fields and valid dates are checked; updates persist and are visible only to authorized users.


### 4.6 Guest Management — P0

**User story:** As an administrator, I want to manage and locate guests efficiently.


Manage wedding guests in a centralized system.

Features:

- **FR-06-01:** Register guests.
- **FR-06-02:** Update guest information.
- **FR-06-03:** View guest profiles.
- **FR-06-04:** Search guests.
- **FR-06-05:** Filter guests.
- **FR-06-06:** Categorize guests.
- **FR-06-07:** Import guest information using CSV.
- **FR-06-08:** Export guest information.
- **FR-06-09:** Manage guest relationships.
- **FR-06-10:** Track guest attendance.
- **FR-06-11:** View guest gift history.
- **FR-06-12:** Detect possible duplicate guest records.
- **FR-06-13:** Archive guest records.

Guest information:

- **FR-06-14:** Guest name.
- **FR-06-15:** Phone number.
- **FR-06-16:** Email address (optional).
- **FR-06-17:** Address (optional).
- **FR-06-18:** Guest category.
- **FR-06-19:** Relationship to the couple.
- **FR-06-20:** Number of accompanying guests.
- **FR-06-21:** Notes.
- **FR-06-22:** Guest status.

Guest categories:

- **FR-06-23:** Family
- **FR-06-24:** Relatives
- **FR-06-25:** Friends
- **FR-06-26:** Colleagues
- **FR-06-27:** Business Partners
- **FR-06-28:** Other

**Acceptance scenario AC-M06:** Search and pagination stay event-scoped; duplicate candidates are flagged without blocking legitimate guests; invalid CSV rows are identified.


### 4.7 Guest Group and Category Management — P0

**User story:** As an administrator, I want to organize guests into groups.


Allow users to organize guests into different groups.

Features:

- **FR-07-01:** Create guest groups.
- **FR-07-02:** Update group information.
- **FR-07-03:** Assign guests to groups.
- **FR-07-04:** Remove guests from groups.
- **FR-07-05:** Search groups.
- **FR-07-06:** Filter guests by group.
- **FR-07-07:** Generate group-based summaries.

**Acceptance scenario AC-M07:** Groups and memberships belong to the same event; filtering returns only matching authorized guests.


### 4.8 Invitation Management — P1

**User story:** As an administrator, I want to send and track invitations.


Manage wedding invitations and their statuses.

Features:

- **FR-08-01:** Create invitations.
- **FR-08-02:** Assign invitations to guests.
- **FR-08-03:** Generate unique invitation references.
- **FR-08-04:** Generate QR codes.
- **FR-08-05:** Track invitation status.
- **FR-08-06:** Send invitations through supported communication channels.
- **FR-08-07:** Record invitation delivery status.
- **FR-08-08:** Resend invitations.
- **FR-08-09:** Cancel invitations.

Invitation statuses:

- **FR-08-10:** Draft
- **FR-08-11:** Sent
- **FR-08-12:** Delivered
- **FR-08-13:** Viewed (when supported)
- **FR-08-14:** Accepted
- **FR-08-15:** Declined
- **FR-08-16:** Cancelled

**Acceptance scenario AC-M08:** Each invitation has a unique revocable reference; delivery failures are recorded; delivery state does not overwrite RSVP state.


### 4.9 RSVP Management — P1

**User story:** As an administrator, I want to track attendance responses.


Track guest responses to wedding invitations.

Features:

- **FR-09-01:** Accept invitation.
- **FR-09-02:** Decline invitation.
- **FR-09-03:** Update attendance response.
- **FR-09-04:** Record number of accompanying guests.
- **FR-09-05:** Record special notes.
- **FR-09-06:** Track pending responses.
- **FR-09-07:** Generate RSVP reports.

RSVP statuses:

- **FR-09-08:** Pending
- **FR-09-09:** Attending
- **FR-09-10:** Not Attending
- **FR-09-11:** Maybe

**Acceptance scenario AC-M09:** A permitted response updates the intended invitation only; attendee count is nonnegative; response history is retained.


### 4.10 Gift Management — P0

**User story:** As a collector, I want to record gifts accurately.


The central module of the application.

Manage gifts received from wedding guests.

Features:

- **FR-10-01:** Record new gifts.
- **FR-10-02:** Search gift records.
- **FR-10-03:** Update permitted gift information.
- **FR-10-04:** View gift details.
- **FR-10-05:** Assign gifts to guests.
- **FR-10-06:** Link gifts to wedding events.
- **FR-10-07:** Categorize gifts.
- **FR-10-08:** Record collection information.
- **FR-10-09:** Verify gift records.
- **FR-10-10:** Track gift statuses.
- **FR-10-11:** View gift history.
- **FR-10-12:** Prevent accidental duplicate submissions.

Gift categories:

- **FR-10-13:** Cash
- **FR-10-14:** Physical Gift
- **FR-10-15:** Other

Each gift record should include:

- **FR-10-16:** Gift reference number.
- **FR-10-17:** Wedding event.
- **FR-10-18:** Guest.
- **FR-10-19:** Gift category.
- **FR-10-20:** Gift description.
- **FR-10-21:** Gift value when applicable.
- **FR-10-22:** Collection date.
- **FR-10-23:** Collection staff.
- **FR-10-24:** Verification status.
- **FR-10-25:** Notes.
- **FR-10-26:** Attachments where appropriate.

**Acceptance scenario AC-M10:** Submission creates a pending gift; repeated identical idempotency key returns the original result; a different payload with that key fails.


### 4.11 Cash Gift Management — P0

**User story:** As a collector, I want to record cash in the received currency.


Manage cash contributions received during wedding events.

Features:

- **FR-11-01:** Record cash gifts.
- **FR-11-02:** Select guest information.
- **FR-11-03:** Select currency.
- **FR-11-04:** Enter gift amount.
- **FR-11-05:** Record collection date.
- **FR-11-06:** Record collection staff.
- **FR-11-07:** Add notes.
- **FR-11-08:** Verify cash records.
- **FR-11-09:** View cash gift history.
- **FR-11-10:** Calculate total verified cash gifts.
- **FR-11-11:** Generate cash gift reports.

Currency requirements:

- **FR-11-12:** Support configurable currencies.
- **FR-11-13:** Support Cambodian Riel (KHR).
- **FR-11-14:** Support US Dollar (USD).
- **FR-11-15:** Store monetary amounts using exact decimal representations.
- **FR-11-16:** Never use floating-point arithmetic for financial calculations.

Important:
The system is initially a gift-recording and management platform, not a banking or payment-processing application.

**Acceptance scenario AC-M11:** Positive exact amounts and allowed currencies are accepted; invalid precision fails; verified KHR and USD totals are calculated separately.


### 4.12 Physical Gift Management — P0

**User story:** As a collector, I want to record physical gifts.


Manage non-cash gifts.

Features:

- **FR-12-01:** Register physical gifts.
- **FR-12-02:** Record gift descriptions.
- **FR-12-03:** Record gift categories.
- **FR-12-04:** Upload gift images.
- **FR-12-05:** Record estimated value when known.
- **FR-12-06:** Assign gifts to guests.
- **FR-12-07:** Track collection information.
- **FR-12-08:** Update gift status.
- **FR-12-09:** View physical gift history.

Examples:

- **FR-12-10:** Household appliances.
- **FR-12-11:** Furniture.
- **FR-12-12:** Decorations.
- **FR-12-13:** Kitchen equipment.
- **FR-12-14:** Personal gifts.
- **FR-12-15:** Other wedding presents.

**Acceptance scenario AC-M12:** Description is required; optional unknown value is not zero; estimated values never enter cash totals.


### 4.13 Gift Collection Management — P0

**User story:** As a collector, I want to submit gifts within my assigned collection session.


Support staff who collect and record gifts during wedding activities.

Features:

- **FR-13-01:** Assign collection staff.
- **FR-13-02:** Create collection sessions.
- **FR-13-03:** Record collected gifts.
- **FR-13-04:** Search guests quickly.
- **FR-13-05:** Track submitted records.
- **FR-13-06:** Track pending verification.
- **FR-13-07:** Review collection summaries.
- **FR-13-08:** Monitor staff collection activities.

Possible workflow:

1. Staff logs into the application.
2. Staff selects an assigned wedding event.
3. Staff searches for a guest.
4. Staff selects the guest.
5. Staff selects cash or physical gift.
6. Staff enters gift information.
7. Staff submits the record.
8. Authorized personnel verify the record.
9. The gift becomes part of the verified wedding summary.

**Acceptance scenario AC-M13:** Only active authorized sessions accept submissions; session totals reconcile with gift records; retrying after a timeout cannot duplicate a gift.


### 4.14 Gift Verification and Confirmation — P0

**User story:** As a reviewer, I want to approve accurate gift records.


Provide a controlled verification process to maintain accurate gift records.

Verification statuses:

- **FR-14-01:** Pending
- **FR-14-02:** Verified
- **FR-14-03:** Rejected
- **FR-14-04:** Requires Correction

Features:

- **FR-14-05:** Review submitted gift records.
- **FR-14-06:** Confirm gift information.
- **FR-14-07:** Reject incorrect records.
- **FR-14-08:** Add verification notes.
- **FR-14-09:** Track verification users.
- **FR-14-10:** Track verification timestamps.
- **FR-14-11:** Maintain verification history.

Verified records should not be silently modified or deleted.

Any correction to an approved record must create an auditable history.

**Acceptance scenario AC-M14:** Only authorized reviewers can transition pending records; self-verification is denied by default; concurrent decisions cannot both succeed.


### 4.15 Gift Transaction History — P0

**User story:** As an auditor, I want to inspect gift changes.


Provide a complete history of gift-related activities.

Features:

- **FR-15-01:** View gift creation history.
- **FR-15-02:** View gift updates.
- **FR-15-03:** View verification history.
- **FR-15-04:** View rejection history.
- **FR-15-05:** View correction history.
- **FR-15-06:** Filter by event.
- **FR-15-07:** Filter by guest.
- **FR-15-08:** Filter by staff.
- **FR-15-09:** Filter by date.
- **FR-15-10:** Export authorized history.

**Acceptance scenario AC-M15:** Creation, review and approved corrections retain actor, time, reason and previous/effective values; ordinary users cannot modify history.


### 4.16 Financial Summary and Reporting — P1

**User story:** As an owner, I want reliable event reports and exports.


Provide useful reports for wedding owners and authorized administrators.

Reports:

- **FR-16-01:** Total cash gifts.
- **FR-16-02:** Cash gifts by currency.
- **FR-16-03:** Total verified gift records.
- **FR-16-04:** Physical gift summaries.
- **FR-16-05:** Gift totals by guest category.
- **FR-16-06:** Gift totals by collection staff.
- **FR-16-07:** Gift collection by date.
- **FR-16-08:** Pending verification reports.
- **FR-16-09:** Rejected gift reports.
- **FR-16-10:** Guest contribution summaries.
- **FR-16-11:** Event-based financial summaries.

Report features:

- **FR-16-12:** Date filtering.
- **FR-16-13:** Event filtering.
- **FR-16-14:** Category filtering.
- **FR-16-15:** Search and pagination.
- **FR-16-16:** CSV export.
- **FR-16-17:** Excel export.
- **FR-16-18:** PDF generation.
- **FR-16-19:** Print-friendly reports.

Financial reporting must clearly distinguish verified, pending, and rejected records.

**Acceptance scenario AC-M16:** Exports match filters and authorized records; currency and status are labeled; approved corrections count exactly once; stale projections are disclosed.


### 4.17 Notification Management — P1

**User story:** As a user, I want relevant notifications.


Provide system notifications for important activities.

Examples:

- **FR-17-01:** New user invitation.
- **FR-17-02:** New wedding event.
- **FR-17-03:** Invitation delivery.
- **FR-17-04:** RSVP response.
- **FR-17-05:** New gift submission.
- **FR-17-06:** Gift verification.
- **FR-17-07:** Gift rejection.
- **FR-17-08:** Password reset.
- **FR-17-09:** Security alerts.

Notification channels:

- **FR-17-10:** In-app notifications.
- **FR-17-11:** Email notifications through Resend.

**Acceptance scenario AC-M17:** Notification failure never rolls back a committed gift; retries are bounded; unauthorized recipients cannot receive private event data.


### 4.18 Audit Logs and Activity Tracking — P0

**User story:** As an auditor, I want attributable activity records.


Record important user and system activities.

Track:

- **FR-18-01:** Authentication activities.
- **FR-18-02:** User creation.
- **FR-18-03:** Role changes.
- **FR-18-04:** Permission changes.
- **FR-18-05:** Wedding event changes.
- **FR-18-06:** Guest record changes.
- **FR-18-07:** Gift submissions.
- **FR-18-08:** Gift verification.
- **FR-18-09:** Gift corrections.
- **FR-18-10:** Report exports.
- **FR-18-11:** Security-related activities.

Audit records should contain:

- **FR-18-12:** Actor.
- **FR-18-13:** Action.
- **FR-18-14:** Resource type.
- **FR-18-15:** Resource identifier.
- **FR-18-16:** Timestamp.
- **FR-18-17:** Relevant change information.
- **FR-18-18:** Request correlation identifier.

Sensitive information, passwords, authentication tokens, and secret values must never be written to audit logs.

**Acceptance scenario AC-M18:** Critical actions create audit evidence; secrets are excluded; unauthorized users cannot read or alter audit history.


### 4.19 System Settings — P1

**User story:** As an administrator, I want controlled configuration.


Provide centralized application configuration.

Features:

- **FR-19-01:** Application settings.
- **FR-19-02:** User preferences.
- **FR-19-03:** Currency configuration.
- **FR-19-04:** Date and time configuration.
- **FR-19-05:** Language configuration.
- **FR-19-06:** Notification settings.
- **FR-19-07:** Email settings.
- **FR-19-08:** Security settings.
- **FR-19-09:** File upload settings.
- **FR-19-10:** Event-specific settings.

**Acceptance scenario AC-M19:** Only permitted users change scoped settings; invalid currencies or settings fail; changes are audited.


### 4.20 File and Image Management — P1

**User story:** As a user, I want secure attachment access.


Use Google Cloud Storage for file storage.

Features:

- **FR-20-01:** Upload wedding images.
- **FR-20-02:** Upload guest-related documents where permitted.
- **FR-20-03:** Upload gift images.
- **FR-20-04:** Upload report attachments where necessary.
- **FR-20-05:** Manage file metadata.
- **FR-20-06:** Delete authorized files.
- **FR-20-07:** Validate file types.
- **FR-20-08:** Validate file sizes.
- **FR-20-09:** Generate signed URLs.
- **FR-20-10:** Restrict access to private files.

---

**Acceptance scenario AC-M20:** Disallowed file types or sizes fail; cross-event access is denied; signed URLs expire; private files are not publicly listed.


### 4.21 Role and permission management — P0
- **FR-21-01:** Create and manage approved role definitions and operation permissions; prevent unauthorized privilege escalation.
- **FR-21-02:** Assign roles at platform or event scope, with active assignment validation.
- **FR-21-03:** Audit grants, revocations and role changes; prevent accidental removal of the last authorized platform administrator under an approved policy.
**Acceptance AC-M21:** A delegated event administrator cannot grant platform privileges; revoked access is rejected; changes are attributable.

### 4.22 Export and document generation — P1
- **FR-22-01:** Generate CSV, Excel, PDF and print-friendly reports with event, filters, generated timestamp, currency and verification status.
- **FR-22-02:** Apply authorization at job creation and download; use private storage and expiring links.
- **FR-22-03:** Escape spreadsheet formula injection and apply approved export retention; heavy jobs expose progress/failure and can be retried.
**Acceptance AC-M22:** An export matches the filtered report; unauthorized download fails even when the requester knows the job ID.

### 4.23 Security and access management — P0
- **FR-23-01:** Enforce server-side authorization, session lifecycle, HTTPS, input validation, rate limiting and secure secrets.
- **FR-23-02:** Protect against cross-event object access, CSRF where applicable, XSS, injection and privilege escalation.
- **FR-23-03:** Apply secure defaults to logs, files, tokens, email and reports.
**Acceptance AC-M23:** Negative security tests deny unauthorized operations without disclosing restricted data.

### 4.24 System monitoring and error tracking — P0 foundation, P1 completion
- **FR-24-01:** Expose service health and readiness; capture sanitized errors, correlation IDs and critical workflow metrics.
- **FR-24-02:** Monitor queue failures, report freshness, database health, backup status and service availability.
- **FR-24-03:** Configure Sentry, privacy-conscious Umami analytics and operational alerts; prohibit guest names, contact details, gift amounts and tokens in analytics.
**Acceptance AC-M24:** Simulated failures generate actionable alerts without sensitive data; health checks distinguish unavailable dependencies.

## 5. Business rules and state machines

| ID | Rule |
| --- | --- |
| BR-01 | Every guest, invitation, collection session and gift must belong to an authorized wedding event. |
| BR-02 | A guest may contribute multiple gifts; duplicate detection must not prohibit legitimate separate contributions. |
| BR-03 | Cash amounts must be positive, use an allowed currency and comply with configured decimal precision. |
| BR-04 | KHR and USD totals must be displayed separately. Currency conversion is excluded unless an approved exchange-rate policy is introduced. |
| BR-05 | Physical gift estimates must not be included in cash totals. Unknown estimated values remain unknown, not zero. |
| BR-06 | New gift submissions enter Pending status. Only authorized reviewers may verify, reject or request correction. |
| BR-07 | A verified gift must retain its original record and revision history. An approved correction changes the effective reported value exactly once. |
| BR-08 | A retried submission with the same event-scoped idempotency key and payload must return the original result; a conflicting payload must be rejected. |
| BR-09 | Archived events are read-only by default; reopening requires an authorized, audited action. |
| BR-10 | Invitation references must be unguessable, revocable and limited to the intended invitation. |
| BR-11 | Reports must identify event, filters, generation time, currency and verification status. |
| BR-12 | Exports and attachments must enforce the same event-level access rules as the source records. |


### 5.1 State Transitions

- Gift: Pending → Verified, Rejected or Requires Correction. Requires Correction → Pending after resubmission. Verified → approved revision through a separate correction workflow, preserving the last approved value until replacement approval.
- Event: Draft → Upcoming → Active → Completed → Archived. Only Draft, Upcoming and Active can transition to Cancelled, which is terminal. Reopening returns Archived to Completed. Both actions require an authorized owner or delegated event admin and a recorded reason.
- RSVP: Pending → Attending, Not Attending or Maybe; later changes retain the latest response and relevant history.
- Invitation delivery and RSVP response should be modeled separately, even if the UI presents a combined status.

---


### 5.2 Additional proposed validation rules

| Entity | Required validation |
|---|---|
| Event | Title, owner, date/time, status; venue and description according to approved form requirements. Store timezone explicitly. |
| Guest | Event and nonblank name; phone/email optional unless policy requires them; nonnegative companion count. |
| Invitation | Event, guest, unique reference and delivery state; guest must belong to event. |
| Cash gift | Event, guest, collector, amount > 0, allowed currency, collection timestamp, idempotency key. Currency precision is configurable; no float arithmetic. |
| Physical gift | Event, guest, collector, description; optional estimate requires currency if provided. |
| Verification | Gift reference, reviewer, decision, timestamp; reason mandatory for rejection or correction. |
| Correction | Expected revision, proposed changes, reason, reviewer decision; original approved value remains effective until approval. |
| File | Owner resource, event, content type, size, private storage key and authorization. |

### 5.3 Financial calculation rules

For each event and currency, verified cash total = sum of effective approved cash gift amounts. Pending, rejected and correction-required unapproved submissions are excluded. A pending correction to a previously verified gift does not remove the existing approved contribution. Physical estimates are separate from actual cash. Never sum different currencies. Example: verified USD 100 + USD 50 and KHR 200,000; pending USD 20; physical estimate USD 30. Display verified USD 150 and KHR 200,000, pending USD 20 and physical estimate USD 30 separately. If USD 50 is corrected and approved to USD 60, verified USD becomes 160, not 210. Preserve original and revision history.

### 5.4 Concurrency and failure behavior

Use event-scoped idempotency and payload fingerprint for submissions. Conflicting payloads fail; a retry returns the original committed result. Review and correction commands use expected version checks. Financial state and outbox event commit atomically. A report projection may lag but must show its freshness and reconcile with authoritative records. No successful submission may be displayed before durable acknowledgement. During outages show retryable errors; offline sync is not initial scope. Manual contingency records require controlled reconciliation on restoration.

## 6. Key user journeys

### Workflow A: Wedding Event Creation

1. Wedding Owner logs in.
2. Opens Wedding Events.
3. Creates a wedding event.
4. Enters wedding information.
5. Configures event settings.
6. Saves the event.
7. Assigns administrators and staff.
8. Event becomes available to authorized users.

### Workflow B: Guest Registration and Invitation

1. Administrator opens Guest Management.
2. Registers a guest.
3. Assigns a guest category.
4. Creates an invitation.
5. Generates a unique invitation reference.
6. Sends the invitation.
7. Tracks invitation status.
8. Records the guest's RSVP.

### Workflow C: Cash Gift Collection

1. Collection Staff logs in.
2. Selects an assigned wedding event.
3. Searches for a guest.
4. Selects Cash Gift.
5. Enters the amount and currency.
6. Submits the gift record.
7. Authorized administrator reviews the record.
8. Administrator verifies or rejects it.
9. Verified gift appears in the financial summary.

### Workflow D: Physical Gift Collection

1. Staff searches for a guest.
2. Selects Physical Gift.
3. Enters gift description.
4. Uploads an image if needed.
5. Submits the record.
6. Administrator verifies the information.
7. The record appears in physical gift reports.

### Workflow E: Gift Correction

1. Authorized user identifies an incorrect gift record.
2. Requests a correction.
3. Provides a correction reason.
4. Authorized reviewer approves the correction.
5. System records the previous and updated values.
6. Audit history is preserved.
7. Reports reflect the corrected verified record.

### Workflow F: Final Wedding Report

1. Wedding Owner opens Reports.
2. Selects a wedding event.
3. Selects a reporting period.
4. Reviews verified cash gifts.
5. Reviews physical gifts.
6. Reviews pending and rejected records.
7. Generates the final report.
8. Exports PDF, CSV, or Excel.

---


## 7. UX and navigation requirements

The default route leads to sign-in for unauthenticated users and the authorized dashboard for authenticated users. No public marketing landing page. Scoped external RSVP routes are conditional on approval. Use an event selector, role-aware navigation, breadcrumbs, clear actions, responsive tables and accessible forms. Preserve burgundy, champagne, soft gold, warm white and charcoal design direction; light and dark themes. Critical collection screens must work on phones and tablets. Provide loading, empty, error, denied, stale, success and retry states; destructive actions require confirmation. Never display another event's data while switching events.

### 7.1 Main Navigation

- Dashboard
- Wedding Events
- Guests
- Guest Groups
- Invitations
- RSVP
- Gifts
- Gift Collection
- Verification
- Reports
- Notifications
- Users
- Roles & Permissions
- Audit Logs
- Settings

Navigation items must be dynamically restricted according to permissions.

### 7.2 Main Pages

#### Dashboard

- Summary cards.
- Event statistics.
- Gift collection charts.
- Recent activities.
- Pending tasks.

#### Wedding Events

- Event listing.
- Create event.
- Edit event.
- Event details.
- Event overview.

#### Guests

- Guest listing.
- Add guest.
- Edit guest.
- Guest details.
- Guest gift history.
- Import and export.

#### Invitations

- Invitation listing.
- Create invitation.
- Invitation details.
- Invitation status.
- RSVP information.

#### Gifts

- Gift listing.
- Add cash gift.
- Add physical gift.
- Gift details.
- Gift history.

#### Gift Collection

- Collection overview.
- Collection sessions.
- Staff assignments.
- Gift submission.

#### Verification

- Pending verification.
- Gift details.
- Approve or reject.
- Correction history.

#### Reports

- Financial summary.
- Cash gift reports.
- Physical gift reports.
- Guest reports.
- Event reports.
- Export tools.

#### Administration

- User management.
- Role management.
- Permission management.
- Audit logs.
- System settings.

There must be no public marketing landing page.

---


## 8. Data ownership and service boundaries

| Service | Authoritative data or responsibility |
|---|---|
| API Gateway | Routing, correlation IDs, validation and rate limits; no business data ownership |
| Authentication | Credentials, token issuance, session lifecycle |
| User and Authorization | Profiles, roles, permissions, assignments |
| Wedding Event | Events, wedding details and event settings |
| Guest Management | Guests, categories, group memberships, imports |
| Invitation and RSVP | Invitations, delivery metadata, responses |
| Gift Management | Gifts, amounts, effective approved revisions and verification state |
| Gift Collection and Verification | Sessions, collector assignments, review workflow requests |
| Reporting | Read projections, report jobs and export metadata |
| Notification | Preferences, messages and delivery attempts |
| File Management | File metadata and authorized storage access |
| Audit Log | Append-oriented audit records and authorized search |

Each independently deployed service owns its persistence and migrations. No cross-service direct database writes. Gift Management commits financial changes on authorized commands from collection/review workflows. Reporting consumes deduplicated events. Internal calls require service identity. Auth.js manages browser sessions; backend authentication issues API tokens and services validate identity and permissions. API contracts, identifiers, schemas and broker choice are deferred to Design.md.

## 9. Non-functional requirements and quality targets

| ID | Requirement | Acceptance / measurement |
|---|---|---|
| NFR-01 | Event isolation and least privilege | All cross-event and role escalation negative tests pass. |
| NFR-02 | Exact monetary integrity | Decimal arithmetic and reconciliation test suite passes. |
| NFR-03 | API latency | Proposed p95 <500 ms ordinary reads and <1 s gift submissions at agreed workload, excluding external network latency. |
| NFR-04 | Availability and resilience | Health checks, bounded retries, timeouts, failure recovery and manual contingency exercised; availability target TBD. |
| NFR-05 | Backup/recovery | Proposed RPO 24h, RTO 4h; restore exercise against approved targets; assess tighter wedding-day needs. |
| NFR-06 | Accessibility | WCAG 2.2 AA target; keyboard, labels, contrast and screen-reader checks for critical flows. |
| NFR-07 | Compatibility | Modern desktop browsers, tablets and phones; supported browser versions TBD. |
| NFR-08 | Maintainability | Strict TypeScript, documented APIs, reviewed changes, independent migrations, automated tests. |
| NFR-09 | Scalability | Independently deployable services, pagination, indexed queries, asynchronous heavy reports; capacity TBD. |
| NFR-10 | Privacy | Private files, redacted logs, minimized data collection, approved retention and deletion policies. |
| NFR-11 | Observability | Correlation IDs, health, error and critical workflow metrics; alert ownership approved. |
| NFR-12 | Deployment safety | Separate environments, secret management, CI checks and rollback/forward recovery runbooks. |

## 10. Technology constraints

### 10.1 Development and Code Management

| Category                | Technology         |
| ----------------------- | ------------------ |
| AI Coding Environment   | Google Antigravity |
| Code Repository         | GitHub             |
| Version Control         | Git                |
| Development Methodology | Agile SDLC         |

### 10.2 Frontend

| Category             | Technology      |
| -------------------- | --------------- |
| Framework            | Next.js         |
| Programming Language | TypeScript      |
| UI Framework         | Tailwind CSS    |
| UI Components        | shadcn/ui       |
| Form Management      | React Hook Form |
| Validation           | Zod             |
| API Communication    | REST API        |
| Data Fetching        | TanStack Query  |
| Icons                | Lucide Icons    |
| Charts               | Recharts        |
| Table Management     | TanStack Table  |

### 10.3 Backend

| Category             | Technology                              |
| -------------------- | --------------------------------------- |
| Backend Framework    | NestJS                                  |
| Programming Language | TypeScript                              |
| ORM                  | Prisma                                  |
| API Style            | REST API                                |
| API Documentation    | Swagger / OpenAPI                       |
| Validation           | class-validator or Zod-based validation |
| Background Jobs      | BullMQ where appropriate                |
| Authentication       | Auth.js / JWT                           |

### 10.4 Database and Storage

| Category      | Technology           |
| ------------- | -------------------- |
| Main Database | PostgreSQL           |
| ORM           | Prisma               |
| File Storage  | Google Cloud Storage |
| Cache         | Redis, when required |

### 10.5 Authentication and Security

| Category           | Technology                     |
| ------------------ | ------------------------------ |
| Authentication     | Auth.js                        |
| API Authentication | JWT                            |
| Password Hashing   | Argon2id                       |
| Authorization      | RBAC + Permission-based Access |
| Transport Security | HTTPS                          |
| API Security       | Rate Limiting                  |
| Secret Management  | Environment Secrets            |
| Validation         | Server-side Validation         |

### 10.6 Hosting and Infrastructure

| Category         | Technology           |
| ---------------- | -------------------- |
| Frontend Hosting | Vercel               |
| Backend Hosting  | Railway              |
| Domain and DNS   | Cloudflare           |
| Email Service    | Resend               |
| File Storage     | Google Cloud Storage |
| Error Monitoring | Sentry               |
| Analytics        | Umami                |

---


## 11. Acceptance test catalogue

The module acceptance scenarios in section 4 are supplemented by these cross-module tests. Test data must be synthetic or approved and protected. Every failure case must assert no unauthorized state change.

| Test | Setup/action | Expected result |
|---|---|---|
| AT-01 | Owner A requests event B gift by ID | Denied; no data leakage. |
| AT-02 | Collector submits same request twice | Same gift ID; one record and one effective contribution. |
| AT-03 | Same idempotency key, changed amount | Conflict; original unchanged. |
| AT-04 | Two reviewers act concurrently | Only one valid transition succeeds. |
| AT-05 | Collector tries own verification | Denied unless approved exception policy applies. |
| AT-06 | Mixed KHR/USD, pending and physical gifts | Separate exact verified totals; no estimates included. |
| AT-07 | Verified correction requested then approved | Old value until approval; new value counted once; history preserved. |
| AT-08 | Notification provider unavailable | Gift stays committed; failure visible and retry scheduled per policy. |
| AT-09 | Duplicate domain event delivered | Reporting and notification effects deduplicated. |
| AT-10 | CSV contains invalid rows and formula text | Row errors identified; export safely escaped; approved import policy applied. |
| AT-11 | Revoked RSVP reference used | Denied; no unrelated guest information disclosed. Conditional on external RSVP approval. |
| AT-12 | Signed file URL expires | Access fails; new URL requires authorization. |
| AT-13 | Export requester loses assignment | Download authorization fails. |
| AT-14 | Archived event receives gift | Denied; audited reopening required. |
| AT-15 | Account disabled during active session | Protected operations fail according to approved revocation contract. |
| AT-16 | Report projection delayed | Freshness visible; authoritative reconciliation succeeds. |
| AT-17 | Restore from backup | Recovery validated against approved RPO/RTO. |
| AT-18 | Mobile collection with interrupted network | Clear failure/retry state; no duplicate gift on resubmission. |
| AT-19 | Keyboard-only critical workflow | All required actions usable with clear focus and labels. |
| AT-20 | Invalid file type, oversized upload | Rejected; no publicly accessible artifact. |
| AT-21 | Sensitive fields in errors or analytics | Redacted; no secrets or private gift data exposed. |
| AT-22 | Event switch during pending fetch | No previous event data rendered in new event context. |

Use Jest, Supertest, Playwright, Postman, OWASP ZAP and k6 as proposed in the baseline. Test unit logic, integrations, contracts, end-to-end workflows, security, accessibility, performance and recovery. Maintain requirement-to-test traceability and actual results in the test register; this document does not assert passing results.

## 12. Release sequencing and definition of done

| Increment | Requirements | Gate |
|---|---|---|
| Foundation | Auth, users, roles, security, audit and monitoring foundations | Reviewed design, isolation tests, CI baseline |
| Core | Events, details, guests/groups, gifts, cash/physical, sessions, verification, history | Gift workflow, concurrency and exact totals pass |
| Extended | Dashboard, invitations, RSVP, reporting/export, notifications, files, settings | Integrated workflows, authorized exports and reconciliation pass |
| Readiness | Complete monitoring, hardening, accessibility, backups and deployment | UAT, recovery and security approval |

Each requirement is done only when implementation, validation, authorization, automated tests, documentation and review are complete. All critical tests must pass, critical security defects must be closed, and stakeholders must approve UAT before release. No fixed schedule or cost has been approved.

## 13. Dependencies, risks and open decisions

### 13.1 Risks and dependencies

| Risk | Mitigation |
| --- | --- |
| Microservice operational complexity | Standardize service templates, local orchestration, health checks and deployment automation. |
| Duplicate or inconsistent gift records | Idempotency, atomic writes, outbox events, reconciliation and correction history. |
| Poor wedding venue connectivity | Test connectivity before events; provide clear retry states and an approved manual contingency. Offline synchronization remains future scope. |
| Unauthorized disclosure | Event isolation, least privilege, private storage and redacted telemetry. |
| External service outage | Timeouts, bounded retries, failure monitoring and documented fallback procedures. |
| Scope expansion | Maintain a prioritized backlog and formal change approval. |
| AI-generated code defects | Human review, dependency checks, automated tests and secret scanning. |
| Hosting cost or capacity limits | Estimate usage, review provider limits and set budget alerts before launch. |

Dependencies include hosting accounts, domain ownership, verified email sending domain, storage IAM configuration, database provisioning and access to representative test data. Provider compatibility, limits and pricing must be validated during architecture and deployment planning.

---

### 13.2 Operational readiness

- Separate development, staging and production credentials and data. Do not use real guest or gift records in test environments without approved safeguards.
- Define retention, archival, deletion and backup policies with stakeholders; preserve required financial audit history while minimizing personal information.
- Redact names, contact information, gift amounts and tokens from analytics and diagnostic telemetry unless strictly necessary and authorized.
- Establish alert ownership, incident severity, escalation and recovery runbooks.
- Use CI checks for linting, type checking, tests, builds, dependency scanning and secret scanning.
- Use backward-compatible database migrations where practical; document rollback or forward-recovery procedures before release.
- Verify backups and recovery through restore exercises. Proposed initial objectives for approval: RPO 24 hours and RTO 4 hours; assess whether wedding-day operations require tighter objectives.
- Provide a documented wedding-day manual contingency and reconciliation process for outages.

---

### 13.3 Open decisions

No budget, team size, launch date or approved hosting subscription was supplied. These must not be represented as committed. Cost planning must include frontend and backend hosting, PostgreSQL, storage and egress, domain, email delivery, monitoring, backups, optional broker/cache, engineering, testing and maintenance.

| Decision | Proposed position / approval required |
| --- | --- |
| Service deployment topology | Independent NestJS service deployments; confirm cost and operational capacity. |
| Message broker | Select after reliability and workload analysis; do not use Redis as the financial source of truth. |
| Authentication integration | Validate Auth.js and NestJS token lifecycle in a technical proof of concept. |
| Guest self-service RSVP | Confirm whether scoped external links are permitted. |
| Languages | Preserve configurable language settings; Khmer/English full localization remains a future enhancement unless approved earlier. |
| Currency conversion | Excluded initially; report native currencies separately. |
| Data retention and legal obligations | Confirm applicable requirements and stakeholder policy. |
| Capacity and recovery targets | Approve measurable workload, availability, RPO and RTO before production. |
| Staffing, budget and timeline | Estimate after PRD and architecture approval. |

---


### 13.4 Product decisions approved at `WG-S0-07` / `G0` (2026-12-10 — Dim Sareach)

- **Registration & guest/CSV import (`D03`, `D10`):** Admin/invite-only accounts (no open public signup); guest requires `name` with optional `phone`/`email`; CSV import uses **partial-success** (valid rows imported, invalid rows reported with row-level errors).
- **RSVP (`D11`):** Staff-only RSVP retained; external guest self-service RSVP deferred (`AT-11` deferred unless separately enabled before `WG-S9-03`).
- **Self-review, timezone & lifecycle (`D07`, `D08`):** Self-review denied (no exception); default event timezone `Asia/Phnom_Penh` (per-event configurable); event owner or delegated event admin may reopen/cancel with audit reason.
- **Currency precision & limits (`D08`):** `KHR` `0` decimals (max `400,000,000 KHR`); `USD` `2` decimals (max `100,000.00 USD`).
- **Files, exports, notifications & retention (`D12`):** Max `10 MB` uploads (`JPEG`, `PNG`, `WEBP`, `PDF`); `7-day` export artifact expiry with fresh application authorization per download; `90-day` operational notification log retention; `7-year` financial and audit retention; max `5` email retries.
- **Workload, recovery & browsers (`D13`, provisional G0 baseline):** `<= 5,000` guests and `<= 20` concurrent staff per event; `RPO 24h / RTO 4h`; `<= $105/mo` provisional production budget cap (no purchase yet); Resend Free `100/day` batching initially; Chrome, Safari, Edge, iOS Safari, and Android Chrome (latest 2 major versions).

Provider compatibility is documented in `Docs/WG-S0-06-provider-compatibility.md`; live staging/load and legal/backup checks remain scheduled for `S11`–`S13` (`G5`/`G6`).

## 14. Traceability and approval

| Proposal scope | PRD coverage |
|---|---|
| 24 functional modules | FR-01 through FR-24 families; AC-M01 through AC-M24 |
| Business integrity and state transitions | Section 5; BR-01 through BR-12 |
| Workflows and UI | Sections 6–7 |
| Architecture and technology | Sections 8 and 10 |
| Security and quality | Sections 4, 9 and 11 |
| Delivery, risks, readiness | Sections 12–13 |

| Approver | Status |
|---|---|
| Product owner | Dim Sareach — Approved (`WG-S0-01`, `WG-S0-07`, `G0` / `WG-S0-08`, 2026-12-10) |
| Technical lead | Dim Sareach — Approved (`ADR-001`, `ADR-002`, `ADR-003`, `G0` / `WG-S0-08`, 2026-12-10) |
| Security/QA reviewer | Dim Sareach — Approved for `G0` (2026-12-10); independent review flagged before `G5`/`G6` |

`Docs/Design.md`, `Docs/Plan.md`, `Docs/Task.md`, `Docs/WG-S0-01-readiness.md`, `Docs/WG-S0-06-provider-compatibility.md`, `Docs/architecture/ADR-001`–`003`, and root `AGENT.md` are synchronized with Gate `G0` approved. Changes to this PRD must be versioned and reviewed for scope, security, financial integrity and test impact.
