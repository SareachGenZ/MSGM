# Wedding Gift Management System (WGMS)
## Complete System Architecture & Technical Design

**Version:** 1.0 | **Status:** Gate G0 approved (2026-12-10 — Dim Sareach; ADR-001, ADR-002, ADR-003)  
**Repository:** `Docs/Design.md`  
**Baselines:** `Docs/PROJECT_PROPOSAL.md` v1.0 and `Docs/PRD.md` v1.0  
**Architecture:** Independently deployable microservices | **Methodology:** Agile SDLC

## 1. Purpose and design constraints

This document translates the 24 PRD modules into a technical implementation blueprint. It defines logical schemas, API contracts, state machines, service boundaries, interface specifications, deployment and test design. It does not represent implemented software or an approved production configuration. Concrete identifiers, endpoint names and schema shapes below are proposed design choices. Provider compatibility, exact dependency versions, capacity, legal obligations and costs require validation before deployment. No original module is removed. Offline synchronization, payment processing, currency conversion and public marketing pages are excluded. Guest self-service RSVP is conditional on approval.

## 2. Architecture overview

```mermaid
flowchart TD
  Browser --> Web[Next.js / Auth.js BFF]
  Web --> Gateway[API Gateway]
  Gateway --> Auth[Authentication]
  Gateway --> Users[User and Authorization]
  Gateway --> Events[Wedding Event]
  Gateway --> Guests[Guest Management]
  Gateway --> Invitations[Invitation and RSVP]
  Gateway --> Gifts[Gift Management]
  Gateway --> Collection[Collection and Verification]
  Gateway --> Reports[Reporting]
  Gateway --> Notify[Notification]
  Gateway --> Files[File Management]
  Gateway --> Audit[Audit Log]
  Collection --> Gifts
  Gifts --> Bus[Durable event transport]
  Bus --> Reports
  Bus --> Notify
  Bus --> Audit
  Files --> GCS[Private Google Cloud Storage]
  Notify --> Resend[Resend]
```

The browser communicates with a same-origin Next.js backend-for-frontend (BFF). The API Gateway is the backend ingress; domain services are private. Each service has an independent build, runtime, health checks, configuration and persistence where required. PostgreSQL may initially be one managed cluster with separate logical databases and credentials, subject to capacity and recovery review. No cross-service foreign keys, database joins or writes. Shared packages contain contracts and utilities, not shared business persistence. The gateway must not become a second business logic layer.

### 2.1 Technology decisions

| Layer | Selected baseline |
|---|---|
| Frontend | Next.js, TypeScript, Tailwind CSS, shadcn/ui, React Hook Form, Zod |
| Data UI | TanStack Query, TanStack Table, Recharts, Lucide |
| Backend | NestJS, TypeScript, REST, OpenAPI, Prisma |
| Persistence | PostgreSQL, exact decimal money |
| Identity | Auth.js browser sessions, backend-issued JWT, Argon2id |
| Async | Transactional outbox; durable broker to be selected; Redis/BullMQ optional for jobs |
| Infrastructure | Vercel, Railway, Cloudflare, Google Cloud Storage, Resend |
| Observability | Sentry, privacy-configured Umami, structured logs |
| Development | Google Antigravity, GitHub, pnpm, Docker, Agile SDLC |

Pin versions after compatibility spikes. Do not assume provider features are available on an unselected plan. Define a lockfile and reproducible builds.

## 3. Service boundaries and ownership

| Service | Authoritative responsibility | Dependencies |
|---|---|---|
| Gateway | Routing, request limits, correlation IDs | All domain APIs |
| Authentication | Credentials, verification/reset tokens, API token issuance, sessions | User authorization |
| User and Authorization | Profiles, roles, permissions, event assignments, platform settings | Event identity |
| Wedding Event | Event details, lifecycle, event settings | User authorization |
| Guest Management | Guest, categories, groups, imports | Event, authorization |
| Invitation and RSVP | Invitation, delivery state, RSVP history | Guest, event, notification |
| Gift Management | Gift, revisions, authoritative verification, effective approved amount | Guest, event, authorization, collection |
| Collection and Verification | Sessions, collector assignments, workflow requests | Gift, event, authorization |
| Reporting | Read projections, report snapshots, export jobs | Domain events, file service |
| Notification | Preferences, in-app messages, email delivery | Domain events, Resend |
| File Management | Private object metadata, upload/download authorization | Owning service, GCS |
| Audit Log | Append-oriented activity records, authorized audit query | Domain events |

Use synchronous calls only for immediately required authoritative decisions; use events for projections and side effects. Avoid circular synchronous calls: collection passes session reference to Gift, Gift validates via a read-only collection endpoint that never calls Gift. Owner assignment provisioning must complete before exposing an event for use; failed provisioning is retried and reconciled. Ownership and assignment references are validated through authoritative APIs. Super administrators have no default access to private gift records.

## 4. Repository and deployment units

```text
wedding-gift-management/
  apps/
    web/
    gateway/
    auth-service/
    user-service/
    event-service/
    guest-service/
    invitation-service/
    gift-service/
    collection-service/
    reporting-service/
    notification-service/
    file-service/
    audit-service/
  packages/
    contracts/
    api-client/
    validation/
    ui/
    observability/
    eslint-config/
    typescript-config/
  infrastructure/
    docker/
    deployment/
    monitoring/
  Docs/
    PROJECT_PROPOSAL.md
    PRD.md
    Design.md
    Plan.md
    Task.md
    WG-S0-01-readiness.md
    architecture/
  .github/workflows/
  AGENT.md
  .env.example
  pnpm-workspace.yaml
  package.json
  README.md
```

Every backend unit contains `src/main.ts`, application module, domain/application/infrastructure layers, controllers, guards, service-specific Prisma schema and migrations (where persistent), unit and integration tests, Dockerfile and environment validation. Frontend contains `src/app`, `features`, `components`, `lib`, `hooks`, `services`, and server-only identity helpers. Workspace commands should support lint, typecheck, test, build, local startup and service-specific migration. CI builds impacted packages plus dependents. No secrets in repository or client bundles.

## 5. Data design conventions

Use UUID identifiers, UTC timestamps with explicit event IANA timezone, immutable creation metadata and version integers for mutable aggregates. Event-scoped rows carry `eventId`; composite unique constraints and local composite foreign keys prevent cross-event references within one database. External identifiers are references, not database foreign keys. Archive records rather than silently deleting financial history. All status changes use explicit commands. Default timestamps generated server-side. Store monetary values as PostgreSQL `numeric(20,4)` / Prisma Decimal (proposed storage envelope), validate allowed currency scale and maximum before persistence, serialize as strings. KHR integer and USD two-decimal entry are proposed defaults pending approval. Null estimate means unknown. Never use JavaScript Number for financial arithmetic.

Tables below are logical Prisma model specifications, not migration-ready schemas. `id` UUID primary key and `createdAt` timestamp are implicit unless otherwise stated. UQ = unique, IDX = index, FK = local foreign key. Implement full relations, constraints, migration SQL and generated types in each service; no arbitrary table count.

### 5.1 Authentication database

| Model | Fields (in addition to common fields) | Constraints / indexes |
|---|---|---|
| Credential | userId UQ, passwordHash, verifiedAt, disabledAt, version | userId UQ; never expose hash |
| Session | userId, refreshTokenHash, familyId, expiresAt, revokedAt, rotatedFromId | IDX userId, familyId; rotate atomically |
| ActionToken | userId, purpose, tokenHash UQ, expiresAt, consumedAt | single-use verification/reset |
| LoginAttempt | subjectHash, outcome, occurredAt | retention and rate-limit policy |

### 5.2 User and Authorization database

| Model | Fields (in addition to common fields) | Constraints / indexes |
|---|---|---|
| User | emailNormalized UQ, displayName, status, authzVersion | unique email; account lifecycle |
| Role | scope, name, description | UQ scope/name |
| Permission | code UQ, description | stable permission codes |
| RolePermission | roleId, permissionId | UQ pair; local FK |
| PlatformRole | userId, roleId | UQ pair; local FK |
| EventAssignment | eventId, userId, roleId, status, version | UQ event/user/role; IDX user/status |
| UserPreference | userId UQ, locale, theme, timezone | local FK |
| PlatformSetting | key UQ, valueJson, version | validated configuration; no secrets |

### 5.3 Wedding Event database

| Model | Fields (in addition to common fields) | Constraints / indexes |
|---|---|---|
| WeddingEvent | ownerId, title, coupleNames, startsAt, timezone, venue, location, contact, description, coverFileId, status, version | IDX owner/status, startsAt |
| EventSetting | eventId UQ, allowedCurrencies, precisionPolicy, configJson, version | local FK; audited updates |
| EventStatusHistory | eventId, actorId, fromStatus, toStatus, reason | IDX event/createdAt |
| OwnerProvisioning | eventId, ownerId, requestKey, requestHash, correlationId, draft, assignmentId, lastAttemptAt | Unique owner/key, unique confirmed assignment, pending retry index |

WG-S3-01 (D07 clarification, 2026-12-14). Only Draft, Upcoming and Active can transition to Cancelled, which is terminal. Reopening returns Archived to Completed. Both actions require an authorized owner or delegated event admin and a recorded reason. The internal lifecycle command requires current event scope and `events.transition`. Archive requires confirmation of closure. Each transition increments the expected version once and commits history and an `event.status_changed` outbox row together. The payload includes actorId, fromStatus, toStatus and historyId. Free-text reasons stay in event history.

#### Owner provisioning (WG-S3-02)

The internal create command derives the owner from the authenticated actor and checks current `events.create` with User. Event stores a private draft under an owner-scoped hashed idempotency key. A different payload with the same key conflicts. Only an active OWNER response matching the event, user and correlation ID from User's internal `POST /internal/events/{eventId}/owner-assignment` permits publication. User serializes bootstrap by event and replays a matching active assignment without changing authorization versions. A revoked grant or a conflicting initial assignment requires review.

After confirmation, Event atomically stores the assignment receipt, clears the staged draft, creates the Draft wedding and enqueues `event.created`. No wedding row or creation message exists during an outage. A retry with the same key or a reconciliation pass rechecks authorization. A receipt never replaces current authorization on subsequent requests. The Event service owns its database and uses HTTP for User decisions. Public metadata APIs follow in WG-S3-03.

### 5.4 Guest Management database

| Model | Fields (in addition to common fields) | Constraints / indexes |
|---|---|---|
| Guest | eventId, name, normalizedName, phone, email, address, relationship, categoryId, companionCount, expectedAttendanceStatus, actualAttendanceCount, actualAttendanceStatus, notes, archivedAt, version | IDX event/normalizedName; no unique name constraint; **D16 (2026-12-10):** separate expected (RSVP intent) vs actual attendance |
| GuestCategory | eventId, name, archivedAt | UQ event/name |
| GuestGroup | eventId, name, description | UQ event/name |
| GuestGroupMember | eventId, groupId, guestId | UQ event/group/guest; composite FK |
| GuestImport | eventId, fileId, actorId, status, rowCounts, policy | IDX event/createdAt |
| GuestImportRow | importId, rowNumber, outcome, errorCode, guestId | UQ import/rowNumber |

### 5.5 Invitation and RSVP database

| Model | Fields (in addition to common fields) | Constraints / indexes |
|---|---|---|
| Invitation | eventId, guestId, referenceHash UQ, deliverySummaryStatus, expiresAt, revokedAt, version | IDX event/guest; no raw token in logs; **D15 (2026-12-10):** displayed acceptance derived from RSVP |
| InvitationDelivery | eventId, invitationId, channel, providerMessageId, status, attempt | IDX invitation/createdAt |
| RSVP | eventId, invitationId UQ, response, companionCount, notes, version | local FK; nonnegative count; **D11 (2026-12-10):** staff-only initially |
| RSVPHistory | eventId, invitationId, actorType, response, companionCount | IDX invitation/createdAt |

### 5.6 Gift Management database

| Model | Fields (in addition to common fields) | Constraints / indexes |
|---|---|---|
| Gift | eventId, guestId, reference, type, categoryId, collectorId, sessionId, collectedAt, status, effectiveRevisionId, version | UQ event/reference; IDX event/status/collectedAt, event/guest; **D09 (2026-12-10):** event-scoped category linkage |
| GiftRevision | eventId, giftId, revisionNo, categoryId, description, amount, currency, estimateAmount, estimateCurrency, notes, authorId | UQ gift/revisionNo; immutable after submit |
| GiftDecision | eventId, giftId, revisionId, reviewerId, decision, reason, decidedAt | append history; IDX gift/decidedAt |
| GiftCorrection | eventId, giftId, proposedRevisionId, baseVersion, requestedBy, reason, status | at most one open correction per gift via partial unique index |
| GiftCategory | eventId, name, type | UQ event/type/name |
| GiftAttachment | eventId, giftId, fileId | UQ gift/file |
| IdempotencyRecord | eventId, operation, key, actorId, payloadHash, resultRef, expiresAt | UQ event/operation/key; transaction with mutation |

#### Gift storage implemented in WG-S5-01

The [Gift migration](../apps/gift-service/prisma/migrations/20261214080000_gift_core/migration.sql) reuses the existing outbox. Event, guest, session and user IDs are external references. Local composite keys bind categories to event and gift type, revisions to their gift, and decisions and effective pointers to the same history. The application role can insert and read revisions, decisions and submission keys without update or delete privileges.

At commit a new gift must be pending at version 1 with its collector's matching first revision. A verified pointer requires a verification decision by someone other than the collector and revision author. The database stores exact PostgreSQL NUMERIC values without a fixed scale so D08 checks see excess precision before rounding. Request string validation belongs to WG-S5-02.

For submission, allocate the gift UUID before reserving the event/operation/key tuple. The deferred result reference must resolve to that event's gift by commit. WG-S5-03 owns the transaction, authorization checks, canonical payload comparison and outbox write. The schema alone does not implement retries or reviewer permissions.

Use `giftRequestForCurrencies(allowedCurrencies)` from `@wgms/validation` with current Event settings before hashing or writing a gift. Cash and optional estimates accept positive decimal strings only. KHR accepts whole units up to 400000000. USD accepts up to two decimal places through 100000.00 and returns two decimal places. Reject surrounding whitespace, signs, leading zeroes on multi-digit integers, exponent notation and excess precision. An unknown estimate stays absent or null.

### 5.7 Collection and Verification database

| Model | Fields (in addition to common fields) | Constraints / indexes |
|---|---|---|
| CollectionSession | eventId, name, openedAt, closedAt, status, version | IDX event/status |
| CollectorAssignment | eventId, sessionId, userId, status | UQ session/user; local FK |
| ReviewRequest | eventId, giftId, targetVersion, requestedBy, status, commandId UQ | IDX event/status; orchestration only, not authoritative decision |

### 5.8 Reporting database

| Model | Fields (in addition to common fields) | Constraints / indexes |
|---|---|---|
| GiftProjection | giftId UQ, eventId, aggregateVersion, status, type, categoryId, categoryNameSnapshot, effectiveAmount, currency, estimateAmount, estimateCurrency, guestId, collectedAt, collectorId | IDX event/status/currency; upsert only newer version; **D09:** snapshot dimensions at generation |
| GuestProjection | guestId UQ, eventId, categoryId, attendanceStatus, archived, aggregateVersion | IDX event/category |
| ProjectionCheckpoint | consumer, partition, eventId, position, updatedAt | UQ consumer/partition |
| ReportJob | eventId, requestedBy, filtersJson, status, snapshotAt, fileId, errorCode | IDX event/createdAt |
| ReportSnapshot | jobId UQ, totalsJson, sourceWatermark, generatedAt | immutable snapshot; totals as strings |

### 5.9 Notification database

| Model | Fields (in addition to common fields) | Constraints / indexes |
|---|---|---|
| Notification | userId, eventId optional, template, safePayload, readAt, dedupeKey UQ | IDX user/readAt |
| NotificationPreference | userId, channel, kind, enabled | UQ user/channel/kind |
| DeliveryAttempt | notificationId, attemptNo, providerId, status, nextAttemptAt | UQ notification/attemptNo |

### 5.10 File Management database

| Model | Fields (in addition to common fields) | Constraints / indexes |
|---|---|---|
| FileObject | eventId, ownerType, ownerId, uploaderId, objectKey UQ, mimeType, sizeBytes, checksum, status, expiresAt | IDX event/ownerType/ownerId; private object |
| UploadIntent | fileId UQ, expiresAt, completedAt | single-use completion; verify object metadata |

### 5.11 Audit Log database

| Model | Fields (in addition to common fields) | Constraints / indexes |
|---|---|---|
| AuditEntry | eventId optional, actorId, action, resourceType, resourceId, safeChangeJson, correlationId, sourceEventId UQ, occurredAt | IDX event/occurredAt, actorId/occurredAt; append-only application role |

### 5.12 Reliable messaging tables

Each transactional producer owns an OutboxEvent table (eventId UUID unique, aggregateId, aggregateVersion, eventType, schemaVersion, payloadJson, occurredAt, publishedAt, attemptCount, nextAttemptAt, leaseUntil). Each durable consumer owns an InboxEvent table with unique consumer/eventId and processedAt. Process inbox insertion and projection mutation in one transaction. Gateway has no business database.

### 5.13 Gift entity relationships

```mermaid
erDiagram
  GIFT ||--|{ GIFT_REVISION : contains
  GIFT ||--o{ GIFT_DECISION : receives
  GIFT_REVISION ||--o{ GIFT_DECISION : reviewed
  GIFT ||--o{ GIFT_CORRECTION : requests
  GIFT ||--o{ GIFT_ATTACHMENT : includes
  GIFT ||--o| GIFT_REVISION : effective_revision
```

The effective revision must belong to the same gift; enforce using a composite FK or equivalent migration constraint. Ensure the approved pointer is consistent with decision history in the same transaction. Gift type-specific checks enforce cash amount/currency, physical estimate pair, and mutually exclusive cash/estimate fields. No update or delete privileges on immutable revisions for ordinary business operations. Redaction/retention is separately controlled and audited.

### 5.14 Illustrative Prisma excerpt

```prisma
model Gift {
  id                  String   @id @default(uuid()) @db.Uuid
  eventId             String   @db.Uuid
  guestId             String   @db.Uuid
  reference           String
  status              GiftStatus @default(PENDING)
  version             Int      @default(1)
  effectiveRevisionId String? @db.Uuid
  createdAt           DateTime @default(now()) @db.Timestamptz(3)
  revisions           GiftRevision[]
  @@unique([eventId, reference])
  @@unique([eventId, id])
  @@index([eventId, status])
}
model GiftRevision {
  id          String @id @default(uuid()) @db.Uuid
  eventId     String @db.Uuid
  giftId      String @db.Uuid
  revisionNo  Int
  amount      Decimal? @db.Decimal(20, 4)
  currency    String? @db.Char(3)
  createdAt   DateTime @default(now()) @db.Timestamptz(3)
  gift        Gift @relation(fields: [eventId, giftId], references: [eventId, id])
  @@unique([giftId, revisionNo])
  @@unique([giftId, id])
}
enum GiftStatus {
  PENDING
  VERIFIED
  REJECTED
  REQUIRES_CORRECTION
}
```

This excerpt demonstrates event isolation and exact decimal storage only. Complete fields, type checks, approved pointer FK, audit/decision models and SQL constraints must be added before migration. Validate with pinned Prisma version and integration tests. Do not treat the excerpt as the complete schema.

## 6. API design standards

Public backend prefix `/api/v1`. Browser calls same-origin BFF; BFF forwards authenticated requests to gateway. JSON uses camelCase, ISO 8601 UTC timestamps, UUIDs and decimal strings. REST lists use cursor pagination with stable `(createdAt,id)` ordering; default 25, max 100 proposed. Allowlist filter/sort keys; event ID always comes from authorized route context, not an untrusted body. `201` create, `200` reads/commands, `202` async jobs, `204` no-content, `400` malformed input, `401` unauthenticated, `403` forbidden, `404` missing or concealed resource, `409` conflict, `422` semantic validation, `429` rate limit, `503` transient dependency failure. Consistent concealment policy for cross-event object lookups. No stack traces.

```json
{"data":[],"meta":{"nextCursor":null,"hasMore":false},"correlationId":"request-id"}
```

```json
{"error":{"code":"VERSION_CONFLICT","message":"Record has changed. Reload and review.","fieldErrors":[]},"correlationId":"request-id"}
```

Use `Idempotency-Key` for retriable mutations and `expectedVersion` for state transitions. Validate DTOs at service ingress, including internal calls. OpenAPI contracts include auth scopes, request/response models, errors and examples; contract CI checks backward compatibility. Internal routes are not exposed via gateway public routing.

### 6.1 Endpoint catalogue

In the following catalogue `E` means `/api/v1/events/{eventId}` and `P` means `/api/v1`. `read/write` operations require corresponding permission plus resource scope; platform permissions alone do not imply event access. All list endpoints support bounded pagination and authorized filters. Names are proposed, not implemented.

| Domain | Path | Methods / subroutes | Authorization |
|---|---|---|---|
| Auth | P/auth | POST login, logout, refresh, register (if enabled), verify-email, forgot-password, reset-password | public credential flows / session owner |
| Auth | P/auth/sessions | GET; DELETE /{sessionId} | session owner or authorized revocation |
| Users | P/users | GET, POST; GET/PATCH /{userId}; POST /{userId}/activate or deactivate | users.manage |
| Users | P/me | GET, PATCH; GET/PATCH /preferences | self |
| Roles | P/roles | GET, POST; GET/PATCH /{roleId}; PUT /{roleId}/permissions | roles.manage, delegation limits |
| Roles | P/permissions | GET | roles.read |
| Events | P/events | GET, POST | events.list/create |
| Events | E | GET, PATCH; POST /transitions | events.read/update/transition |
| Events | E/settings | GET, PATCH | settings.event.manage |
| Assignments | E/assignments | GET, POST; PATCH/DELETE /{assignmentId} | staff.manage |
| Guests | E/guests | GET, POST; GET/PATCH /{guestId}; POST /{guestId}/archive | guests.read/write/archive |
| Guests | E/guests/{guestId}/gifts | GET | guests.read + gifts.read |
| Guests | E/guest-categories | GET, POST; PATCH/DELETE /{id} | groups.manage |
| Guests | E/guest-groups | GET, POST; PATCH/DELETE /{id}; PUT/DELETE /{id}/members/{guestId} | groups.manage |
| Guests | E/guest-imports | POST; GET /{jobId}; GET /{jobId}/errors | guests.import |
| Invitations | E/invitations | GET, POST; GET/PATCH /{id}; POST /{id}/send, resend, cancel, rotate-reference | invitations.manage |
| RSVP | E/invitations/{id}/rsvp | GET, PUT; GET /history | rsvp.read/write |
| RSVP | P/rsvp/resolve, P/rsvp/respond | POST (conditional) | scoped revocable token only |
| Gifts | E/gifts | GET, POST; GET /{giftId}; GET /{giftId}/history | gifts.read/submit/history |
| Gifts | E/gifts/{giftId}/resubmit | POST | gifts.submit; version and state |
| Verification | E/gifts/{giftId}/decisions | POST | gifts.verify; no self-review by default |
| Correction | E/gifts/{giftId}/corrections | GET, POST; POST /{correctionId}/decision | gifts.correct.request/approve |
| Categories | E/gift-categories | GET, POST; PATCH /{id} | gifts.categories.manage |
| Collection | E/collection-sessions | GET, POST; GET /{id}; POST /{id}/open, close, reopen | collection.manage |
| Collection | E/collection-sessions/{id}/assignments | GET, POST; DELETE /{assignmentId} | collection.assign |
| Verification | E/review-queue | GET | gifts.verify |
| Reporting | E/dashboard | GET | dashboard.read with field-level permissions |
| Reporting | E/reports/summary | GET | reports.read |
| Reporting | E/reports/exports | POST; GET /{jobId}; POST /{jobId}/download | reports.export + current access |
| Notifications | P/notifications | GET; POST /{id}/read; POST /read-all | self |
| Notifications | P/me/notification-preferences | GET, PATCH | self |
| Files | E/files | POST /upload-intents; POST /{id}/complete; POST /{id}/download; DELETE /{id} | resource-level file authorization |
| Audit | E/audit-logs | GET | audit.read.event |
| Audit | P/admin/audit-logs | GET | audit.read.platform; private data policy |
| Settings | P/admin/settings | GET, PATCH | settings.platform.manage |
| Operations | /health/live, /health/ready, /metrics | GET on each service | private monitoring identity |

#### WG-S3-03 event details and settings (review)

The Gateway and Event service independently enforce the catalogue permissions for each request. Both resources use `{data, correlationId}`, private no-store responses and the current wedding version. No query parameters are accepted.

- `GET /api/v1/events/{eventId}` returns wedding metadata, status and version. `PATCH` requires `expectedVersion` and at least one change. Supported fields are nonblank `title`, nonempty `coupleNames` with nonblank entries, ISO `startsAt` with Z or offset, IANA `timezone` (default `Asia/Phnom_Penh`), and nullable `venue`, `location`, `contact`, `description`. Changing timezone alone preserves the UTC instant. Owner, status and file references cannot be assigned through this endpoint.
- `GET /api/v1/events/{eventId}/settings` returns eventId, version, allowedCurrencies and read-only D08 precisionPolicy. `PATCH` accepts e.g. `{"expectedVersion":2,"allowedCurrencies":["KHR"]}`. Currency selection is a unique nonempty subset of KHR and USD, defaulting to both. The first edit creates the local settings row. Its version records the last settings change. Precision is fixed by D08 and no arbitrary config JSON is accepted.
- Successful patches return the updated resource and increment the wedding version. A stale version or archived/cancelled wedding returns 409. Invalid updates return 422. Each update writes `event.metadata_updated` or `event.settings_updated` to the transactional outbox with actor ID and field names only. A User service outage fails closed with 503.

#### WG-S3-04 staff assignments (review)

User owns `GET/POST /api/v1/events/{eventId}/assignments` and `PATCH/DELETE /api/v1/events/{eventId}/assignments/{assignmentId}`. All require current `staff.manage` in the route event. POST accepts `userId` and `roleId`. PATCH accepts `roleId` and `expectedVersion`. DELETE accepts `expectedVersion` and optional `reason`. User checks both existing and proposed role permissions against the actor's event permissions. Staff operations cannot grant, replace or revoke OWNER, assign platform roles or replace/revoke the actor's own management assignment. Bootstrap remains internal.

After checking permissions, User calls Event's private `GET /internal/events/{eventId}/staff-state` using `EVENT_SERVICE_ORIGIN` and the internal credential. The response contains only the event ID and status. Pending or missing events return 404, as do assignment IDs outside the route event. Archived and cancelled events allow reads and reject mutations with 409. Unavailable or invalid state fails closed with 503. This is an admission check across services. It cannot serialize an in-flight grant against a subsequent archive. Deploy Event before enabling the User client.

User serializes grant retries by event. Duplicate active grants and stale versions return 409. Successful changes update the assignment, authorization version and scoped outbox in one User transaction.

#### WG-S3-05 wedding workspace (review)

The private directory at `/events` supports title search, status filtering and forward pagination. `/events/new` and `/events/{id}?edit=1` collect wall time and an IANA time zone. The BFF converts the pair to UTC and rejects skipped or ambiguous local times. The selector offers the first page and links to the full directory. Server actions verify the request origin and current session for mutations. Access tokens stay server-side.

- `GET /api/v1/events` accepts optional `q`, `status` and `after`. The authenticated actor's active assignments with `events.read` define list access. No additional platform grant is seeded. User supplies up to 100 distinct authorized IDs per internal request to `GET /internal/users/{userId}/readable-events`. Event returns up to 25 summaries with `meta.nextCursor`. The cursor uses the shared immutable event UUID because User has no wedding creation timestamp. Filtering may produce an empty page with a continuation. Pending grants have no wedding row and stay hidden.
- `POST /api/v1/events` requires `events.create` and `Idempotency-Key`. The existing owner provisioning flow accepts title, coupleNames, startsAt, optional timezone, venue, location, contact and description. A confirmed creation returns 201 with `data.eventId`. Changing a submitted draft while reusing its key returns 409.
- `GET /api/v1/events/{id}` includes `meta.canEdit`, `meta.canTransition` and `meta.archiveReady` for presentation. `POST /api/v1/events/{id}/transitions` accepts `expectedVersion`, `toStatus` and optional `reason`. User supplies active system roles. Event rechecks transition permission and role, ownership and version. Cancellation and reopening require a reason. D07 closure confirmation is unavailable, so the UI disables archiving and the API rejects archive requests with 409. Archived and cancelled metadata stays read-only.

### 6.2 Cash and physical gift submission

The protected Gifts tab links to `/events/{eventId}/gifts`, `/new` and `/{giftId}` under that directory. The web BFF limits requests to list, UUID detail, options and same-origin submission. Reads use the current session partition and event-scoped query client. The guest picker uses the existing guest search and cursor contract. Guest identity on the detail screen comes from the authorized guest endpoint.

Gateway and Gift both require `gifts.read` for GET on the gift collection or a gift UUID. The collection supports reference search (`q`), an event-scoped cursor and a page limit (default 25, maximum 100). Responses include exact decimal strings and use the effective revision for verified gifts and the latest revision for other statuses. The details view is not a correction history. GET `/gifts/options` under an event requires `gifts.submit` and returns the event's active flag, currencies, categories and assigned open sessions. Collection provides these sessions through private GET `/internal/events/{eventId}/sessions/assigned/{actorId}`. Gift repeats all admission checks on submission.

The form creates a timestamp and retry key on submission. It locks the draft while saving or after an uncertain outcome. Only a matching 201 receipt confirms success. Retry uses the same key and payload. Drafts and keys live in memory for the mounted form only. After navigating away or reloading, check the list before re-entering an unconfirmed gift.

WG-S6-01 exposes Collection management under `/api/v1/events/{eventId}/collection-sessions`. Configure Gateway with `COLLECTION_SERVICE_ORIGIN` and live Auth. Collection requires User and Event origins and the internal bearer credential. Both services check current event permissions. Collection verifies Event's private staff state. Archived and cancelled events are read-only. Reads and writes return private, non-cacheable envelopes. List endpoints accept `limit` (default 25, maximum 100) and the previous `meta.nextCursor` as `after`.

- `collection.manage` allows GET on the collection and on `/{sessionId}`. POST a name (1 to 160 trimmed characters) to create a draft at version 1. POST `expectedVersion` to `/{sessionId}/open` from draft, `/close` from open or `/reopen` from closed. Opening and reopening require an active wedding. Reopening requires a reason (1 to 500 trimmed characters) and retains active assignments.
- `collection.assign` allows GET on `/{sessionId}/assignments` for active assignments. POST `userId` and `expectedVersion` to assign or reactivate an eligible collector on a draft or open session. User must confirm active event access and `gifts.submit`. DELETE `/{sessionId}/assignments/{assignmentId}` with `expectedVersion` in the JSON body revokes access, including on a closed session.
- Successful commands return `data.session` and `data.assignment` (null for lifecycle commands). Every mutation after creation increments the session version once. Stale versions, duplicate active grants and invalid transitions return 409. Missing or out-of-scope session or assignment IDs return 404 after authorization.
- The additive Collection migration `20261215010000_collection_audit` preserves existing sessions and grants. Apply it before enabling commands. Each write commits immutable SessionChange history and a `collection.session_changed` outbox event together. Reasons remain in local history. Set `BROKER_URL` and the shared `AUDIT_SERVICE_QUEUE` to deliver pending events. If delivery fails, retain the database and retry the relay. Closing or revoking blocks subsequent admission checks. A request admitted before closure can still finish. Session closure alone cannot authorize event archive under D07.

WG-S5-05 exposes `POST /api/v1/events/{eventId}/gifts` through Gateway. Configure `GIFT_SERVICE_ORIGIN` for the private Gift service and `AUTH_SERVICE_ORIGIN` for live session verification. Gateway requires `gifts.submit` for the route event and derives the actor from the authenticated session. Gift accepts the internal credential and checks current admission as described in §8.1. No query parameters are accepted.

Success returns HTTP 201 with a private, non-cacheable `GiftSummaryDto` in `data` and the correlation ID. An identical authorized retry returns the original pending receipt. A missing or malformed key returns 400, unauthenticated requests 401, denied admission 403, changed submissions under the same key 409 (`IDEMPOTENCY_CONFLICT`), and invalid input 422. Optional categories must belong to the same wedding and match the gift type. Dependency failures return 503. Retry an uncertain result with the original key and unchanged payload.

`POST E/gifts`, header `Idempotency-Key: <client-generated-uuid>`.

```json
{"guestId":"guest-uuid","sessionId":"session-uuid","type":"CASH","amount":"100.00","currency":"USD","collectedAt":"2026-12-10T04:30:00Z","notes":""}
```

IDs above are illustrative placeholders; production requires valid UUIDs. Derive collector from authenticated principal. Check active event, guest ownership, active collection assignment where required, session status, allowed currency and precision. Server issues reference, pending state, version 1 and immutable first revision. Respond only after commit.

```json
{"data":{"id":"gift-uuid","reference":"G-000123","status":"PENDING","version":1,"type":"CASH","amount":"100.00","currency":"USD"},"correlationId":"request-id"}
```

Physical gift uses `type: PHYSICAL`, nonblank description, optional estimateAmount/estimateCurrency pair and file references. No cash amount. OTHER gift follows non-cash policy. Reject mismatched types and unexpected fields. Duplicate hints based on guest, time and amount are advisory; same person may give multiple gifts.

#### WG-S7-03 — Private gift history and event audit

The owner approved `gifts.history` on 2026-12-15 for the built-in OWNER and EVENT_ADMIN roles only. This resolves the earlier ambiguity in the `gifts.read` catalog description. Collectors and viewers retain ordinary gift reads. Custom roles cannot acquire the new permission. Deploy User migration `20261215060000_gift_history_permission` first. Disable the route before reverting service versions and preserve the permission restriction during recovery.

`GET /api/v1/events/{eventId}/gifts/{giftId}/history` checks the live permission at Gateway and Gift. Gift also requires a qualifying active system role. The no-store response includes the gift reference, current version and effective revision ID, collector and collection time. Revisions appear newest first with exact amounts or estimates, authors, timestamps, decisions, correction links and private reasons. General notes and attachment IDs are excluded. Each page reads a repeatable database snapshot. Use `limit` (default 25, maximum 100) and the returned revision ID as `cursor`. A cursor must match the gift and filters. Optional `guestId` must match the gift. The `actorId`, `from` and `to` filters match any one authoring, request or review action and return the matching revision with its decision context.

`GET /api/v1/events/{eventId}/audit-logs` retains the separate `audit.read.event` permission and cursor pair. For one gift, filter by `resourceType=Gift` and `resourceId={giftId}`. The event route supports `actorId`, `action`, `from` and `to`. Both endpoints accept ISO timestamps with timezone offsets and use an inclusive start and exclusive end. Audit returns redacted change summaries and correlation IDs. Delivery can lag the authoritative Gift history. Set Gateway's `AUDIT_SERVICE_ORIGIN` and Audit's `USER_SERVICE_ORIGIN` and internal service token. Audit denies reads when authoritative permission checks are unavailable.

### 6.3 Review and correction contracts

#### WG-S7-01 — Propose a correction to a verified gift

`POST /api/v1/events/{eventId}/gifts/{giftId}/corrections` requires a UUID `Idempotency-Key`. Gateway and Gift independently check `gifts.correct.request` for the current event. Gift checks Event state and denies archived or cancelled events. The actor comes from the authenticated request.

Send the gift's current `expectedVersion`, a nonblank `reason` (up to 500 characters), and at least one proposed field from `CreateGiftCorrectionRequest`. For example, `{"expectedVersion":4,"reason":"Recount","amount":"8.10"}` retains the approved currency. Cash accepts amount and currency. Physical and other gifts accept description and paired estimate fields. Clear an estimate with two nulls. All types accept a category ID or null. Omitted fields retain the approved values. Type, notes, attachments, guest, collector, session and collection time stay fixed. D08 validation applies to the merged revision.

Gift checks the version and effective revision together, increments the gift version and appends a revision. The approved gift remains VERIFIED with its original effective pointer and category. A partial unique index allows one PENDING correction per gift. The same transaction saves the private reason, requester, base version, both revision IDs, retry record and `gift.correction_proposed` audit event. The event excludes free text and proposed amounts. Its status describes the correction. It does not replace the verified projection.

HTTP 201 returns `GiftCorrectionReceipt` with event, gift, correction and proposal IDs, updated gift version and PENDING correction status. An authorized identical retry returns the original receipt. Conflicting keys, stale versions, unverified gifts and competing requests return 409. Invalid changes return 422, missing permission 403 and unknown event-scoped gifts 404. Apply Gift migration `20261215040000_gift_correction_requests` before enabling this route. Preserve requests on rollback and use a forward migration for schema fixes. Approval and rejection follow in WG-S7-02.

#### WG-S7-02 — Decide a correction

`POST /api/v1/events/{eventId}/gifts/{giftId}/corrections/{correctionId}/decision` requires a UUID `Idempotency-Key` and live `gifts.correct.approve` permission at Gateway and Gift. The collector, requester and proposal author cannot decide the correction. Archived and cancelled events are read-only. Supply the gift version returned by the proposal, for example `{"expectedVersion":5,"decision":"APPROVE"}`. REJECT requires a nonblank reason. Reasons are private and limited to 500 characters.

Gift requires a pending proposal against the current verified revision. Approval switches the effective revision and category together. Rejection retains both. Each increments the gift version once and links the correction to an immutable GiftDecision on the proposed revision (VERIFY or REJECT). The correction status becomes APPROVED or REJECTED. The gift stays VERIFIED. The transaction records the retry result and queues `gift.correction_approved` or `gift.correction_rejected` with the resulting effective snapshot. Consumers must replace the prior gift contribution by gift ID and version, never add the snapshot to the previous amount.

HTTP 201 returns `GiftCorrectionDecisionReceipt`, including the correction status, resulting gift version, decision ID and timestamp. A matching authorized retry returns that receipt. Invalid inputs return 422, unauthorized reviewers 403, unknown scoped targets 404 and stale versions, key conflicts or competing decisions 409. Deploy Gift migration `20261215050000_gift_correction_decisions` before enabling the route. It grants updates only to the correction status and decision link and checks the matching decision and effective gift. Preserve decision history and constraints on rollback. Use a forward migration for schema recovery.

#### WG-S7-06 — Correction and private history screens

Authorized owners and event administrators see a pending correction indicator in Gifts. Gift list metadata includes `pendingCorrectionGiftIds` only for the current page and only with live history access. The gift detail page compares the effective and proposed revisions and groups requests, decisions, reasons, actor IDs and event-local timestamps by revision. History metadata adds `categories` for the gift type, `allowedCurrencies`, `canRequest` and `canReview`. Gift computes these hints from event state, current permissions, pending status and actor independence. Every command repeats authorization.

The same-origin web route `/api/bff/corrections/{eventId}/{giftId}` reads history with an optional cursor and accepts proposals by POST. Append `/{correctionId}/decision` for a review POST. Writes require the active session partition, trusted origin, expected version and UUID idempotency key. The BFF checks the receipt scope, version and outcome before returning 200. Unconfirmed retries reuse the key and body in memory. A 409 requires refresh. History uses private no-store responses and session/event/gift query keys with zero inactive cache lifetime. Deploy Gift before Web. Roll back the UI first and retain all revisions and decisions.

#### Review and resubmission

WG-S6-02 adds two event-scoped routes under `/api/v1/events/{eventId}`. Gateway checks the live session and the current event permission `gifts.verify`. The owning services repeat permission checks through User. An active event assignment with that permission identifies an authorized reviewer. There is no additional per-gift assignment grant. Archived and cancelled weddings do not accept reviews.

- `GET /review-queue` reads pending Gift records oldest first, with the latest revision. It excludes the collector's own gifts and records they authored. It supports the gift list's `q`, `limit` and `cursor` parameters. Out-of-scope cursors fail with 400. Results use the gift summary format with decimal strings. The queue reflects authoritative gift status, so a queued request alone does not remove a gift.
- `POST /gifts/{giftId}/decisions` requires a UUID `Idempotency-Key`, positive integer `expectedVersion`, `decision` and `reason`. The shared schema accepts `VERIFY` with a nullable reason. `REJECT` and `REQUEST_CORRECTION` require a nonblank reason, up to 500 characters. Collection derives the reviewer from the validated identity. Configure its `GIFT_SERVICE_ORIGIN` to check eligibility through Gift's private `GET /events/{eventId}/review-queue/{giftId}`. This read never calls Collection. Unknown gifts return 404, self-review or insufficient permission 403, stale or nonpending records 409 and invalid bodies 422.
- Collection records an immutable QUEUED request and a `collection.review_requested` audit event. The request captures intent only. The event-scoped retry key is separate from the server-generated command ID. Apply Collection migrations `20261215020000_review_requests` and `20261215021000_event_scoped_review_keys` before enabling the handler. Preserve receipts on recovery.
- WG-S6-03 replaces the public 202 acknowledgement with **200 only after Gift confirms the decision**. Collection sends the same validated request to private `POST /internal/events/{eventId}/gifts/{giftId}/decisions` with the authenticated actor, correlation ID, service bearer and command ID as the internal idempotency key. The response contains `commandId`, `eventId`, `giftId`, `status`, `version` and `decidedAt`. Collection checks this receipt against the command before reporting success. Deploy Gift before Collection. Collection history remains an immutable record of the original request.
- Gift rechecks current reviewer permission and event state before entering the transaction. It checks the collector and latest revision author, then updates only a matching PENDING gift at the expected version. One competing update can succeed. Others receive 409. The transaction increments the version, records the decision and reviewer on the latest revision, and saves the retry record and outbox message. VERIFY sets the effective revision. REJECT and REQUEST_CORRECTION leave it unset. Only verified cash contributes an exact effective amount. The event types are `gift.verified`, `gift.rejected` and `gift.correction_requested`. Reasons stay in private history. The audit change summary includes status transition, version, decision and revision IDs.
- An unavailable service or lost response leaves the outcome unconfirmed. Retry with the same key and payload. After fresh authorization, Collection reuses its command ID and Gift returns the original committed receipt. Changing the gift, actor, version, decision or normalized reason conflicts. A saved request alone never changes financial state. Earlier queued requests require an authorized retry and are not processed automatically.

WG-S6-04 exposes `POST /api/v1/events/{eventId}/gifts/{giftId}/resubmit` through Gateway with a UUID `Idempotency-Key` and `gifts.submit`. Only the original collector may replace a submission in REQUIRES_CORRECTION. Both initial requests and retries check active membership, the active wedding, the original unarchived guest and an active assignment to the original open session. Close or revocation blocks new admissions. No delegated takeover is implemented.

- Send `expectedVersion`, the original `type` and the replacement value fields. For example, `{"expectedVersion":2,"type":"CASH","amount":"7.25","currency":"USD"}`. Physical gifts require a description. Omitted estimates mean unknown. Omitted category and notes retain the previous values. A null category clears it. The original reference, guest, session, timestamp and attachment links stay fixed.
- Gift atomically advances the expected version, appends an immutable revision, returns the gift to PENDING and queues `gift.resubmitted` with a null effective amount. Earlier revisions and reviewer decisions remain intact. The audit summary links the new revision and correction decision without copying free text. Only independent verification can make the new revision effective. Verified gifts follow the separate correction workflow. Rejection is terminal.
- HTTP 201 returns the gift ID, event ID, reference, original pending acknowledgement and new version. Identical retries return that acknowledgement even after later verification. Reload details for current status. A changed payload with the same key, stale version or ineligible state returns 409. Gift checks event and collector scope on lookup. Other collectors receive 404.
- Apply Gift migration `20261215030000_independent_gift_review` before rollout. Its insert trigger prevents a collector or revision author from verifying, rejecting or requesting correction on their own work, even with reviewer privileges. It leaves existing decisions unchanged. Preserve the history and trigger on rollback.

`POST E/gifts/{giftId}/decisions` accepts `{expectedVersion:1, decision:"VERIFY", reason:null}`. Reject or request correction requires reason. Derive reviewer from identity, never body. `POST .../corrections` accepts expectedVersion, proposed revision fields and reason. Approval endpoint accepts expectedVersion and decision. Stale versions return 409; self-review denied by default. Correction pending does not change the previous approved amount. Commands are idempotent; conflicting payloads return 409. Workflow requests are not proof of approval until Gift commits.

WG-S6-05 adds the full-width `/events/{eventId}/collection` screen. The same-origin BFF validates the session partition, route, write origin, versioned commands and response scope. Collection list metadata includes `canAssign` and `canSummarize` for display. Services recheck permissions on every request. The gift shortcut limits entry to the selected open, assigned session and fails closed if it disappears.

- `GET /api/v1/events/{eventId}/assignments/collectors` requires `collection.assign`. User returns active event collectors with `gifts.submit` as IDs and display names only. Collection validates eligibility again on assignment.
- `GET /api/v1/events/{eventId}/collection-sessions/{sessionId}/summary` requires `collection.manage` and `gifts.read`. Gift confirms session scope through Collection and reads one database snapshot. Each status/type/currency row carries a count and exact decimal cash string or null. Verified gifts use the effective revision, other statuses use the latest revision. Noncash items contribute counts only. Refresh retrieves a new snapshot. The display time records when the client received the totals.

WG-S6-06 adds `/events/{eventId}/verification` (plus optional `/{giftId}` selection) with the same-origin `/api/bff/verification/{eventId}` BFF. The BFF enforces session partition, `Origin` checks on mutations, UUID `Idempotency-Key`, strict `giftDecisionRequestSchema` validation, event-scoped queue rows (`PENDING` only), and exact `GiftDecisionReceipt` verification before returning 200.

- Pending gifts render oldest-first with reference search and cursor pagination. Archived and cancelled weddings show a read-only notice without calling the queue endpoint.
- Decisions (`VERIFY`, `REQUEST_CORRECTION`, `REJECT`) never apply optimistic verified state prior to a matching 200 receipt. Network/unknown outcomes lock the draft and retry with the same key and payload; `409` conflicts clear the lock and prompt a queue refresh.

### 6.4 Reports, imports and files

#### WG-S7-04 — Authoritative verified cash

Gift serves `GET /internal/events/{eventId}/gifts/reconciliation` privately for event reconciliation. No Gateway route or query parameters are provided. Send the internal service bearer, `x-actor-id` from the authenticated request and `x-correlation-id`. Gift checks current event membership and `reports.read` through User and confirms the wedding through Event. Missing credentials return 401, insufficient access 403, an unknown wedding after authorization 404, invalid requests 400 and unavailable dependencies 503. Responses use `private, no-store`.

The response contains `data.eventId`, `data.snapshotAt` (UTC database statement time), `data.totals` and the request correlation ID. Each currency has a verified cash count and an exact decimal string. For example, two USD gifts of 0.10 and 0.20 and no verified KHR cash yield the following rows.

```json
[
  { "currency": "KHR", "verifiedCount": 0, "verifiedTotal": "0" },
  { "currency": "USD", "verifiedCount": 2, "verifiedTotal": "0.30" }
]
```

One PostgreSQL statement sums only the effective revision of each verified cash gift in the wedding. Pending or rejected corrections leave the previous approved value in place. Approval replaces that contribution once. Estimates and all noncash gifts are excluded. Compare results by currency. Sprint 8 Reporting owns projection checkpoints and freshness checks. The statement timestamp alone cannot prove message delivery or D07 archive readiness.

#### Export and import jobs

Report export accepts format CSV/XLSX/PDF, report type, filters, date range and timezone; returns 202 and job ID. Job states QUEUED/RUNNING/SUCCEEDED/FAILED/EXPIRED. Download requires fresh authorization and an unexpired artifact. Import accepts validated fileId and policy, returns job ID and row outcome summary. File upload intent accepts owner type/id, size, MIME and checksum; returns short-lived signed upload URL and file ID. Complete verifies object metadata, validates content and releases only safe files. Where upload occurs before gift creation, use a scoped temporary upload intent and bind it on gift submission; expire abandoned objects.

### 6.5 Invitation records and delivery (WG-S9-01)

All routes below use `/api/v1/events/{eventId}/invitations`. Gateway and Invitation independently check current event membership and `invitations.manage`. Invitation verifies the event with Event Service and checks Guest Service for a matching unarchived guest on creation, edits, rotation and queueing. Archived and cancelled events are read-only. Cancellation remains possible after guest archival or reference expiry.

| Method and suffix | Accepted inputs | Result |
|---|---|---|
| GET collection | Optional guestId and after UUIDs | Newest first by createdAt and id, 25 rows, meta.nextCursor |
| GET /{id} | None | Record and latest delivery attempt |
| POST collection | guestId, optional expiresAt in UTC or null | 201 draft, one-time reference and QR |
| PATCH /{id} | expectedVersion, expiresAt in UTC or null | Change expiry while valid |
| POST /{id}/rotate-reference | expectedVersion | Replace the reference, withdraw queued work and return to draft |
| POST /{id}/cancel | expectedVersion | Revoke and cancel queued work |
| POST /{id}/send or /resend | expectedVersion, channel EMAIL | Create a queued attempt from draft or retry after a previous outcome |

Every mutation requires a UUID Idempotency-Key. Example send body `{"expectedVersion":1,"channel":"EMAIL"}`. Successful commands return 200 except creation. Responses contain data and correlationId. Write receipts contain id and version. A retry with the same actor, wedding, key and input returns the original receipt with replayed=true. Different input, a stale version, invalid transition or archived guest returns 409. Invalid request shape returns 400, invalid expiry 422, invalid identity 401, denied grants 403, missing scoped records 404 and dependency failure 503.

Only first issuance or rotation returns reference and qrRows. Render the 29 binary strings with black ones, white zeros and a four-module white margin. The QR encodes a 32-byte random base64url reference, with no guest data, URL or login capability. Store only its SHA-256 digest. If the first response is lost, recover the receipt with the same key and rotate with a new key. The internal resolver rejects expired, superseded, cross-event and revoked references. No public resolver or external RSVP route is enabled under D11.

Each command and trusted delivery outcome writes an outbox event transactionally. Attempts progress from QUEUED to SENT, DELIVERED and VIEWED. QUEUED or SENT may fail. Failed attempts remain visible in storage after resend. Late results cannot update a superseded attempt. Only the trusted processing method records outcomes. No provider is called in WG-S9-01. WG-S9-05/06 must validate delivery prerequisites before dispatch. Delivery never sets attendance or acceptance (D15).

Apply `20261218160000_invitations` once with invitation_migrator. The migration adds empty tables and indexes without modifying existing records. Generate the Prisma client and deploy Invitation with its own database, INTERNAL_SERVICE_TOKEN and User, Guest and Event service origins. Set INVITATION_SERVICE_ORIGIN in Gateway last. Roll back Gateway first, then Invitation, retaining the new tables and attempt history.

### 6.6 Staff RSVP (WG-S9-02)

Use `/api/v1/events/{eventId}/invitations/{id}/rsvp`. Gateway and Invitation check current event permissions. There is no external submission route under D11.

- GET with `rsvp.read` returns the latest response, notes, version and counts. No response means PENDING, version 0 and zero attendees. GET `/history` returns up to 25 revisions newest first, with staff identity, timestamp, response, counts and notes. Use meta.nextCursor as after. Versions are strictly ordered per invitation.
- PUT with `rsvp.write` and a UUID Idempotency-Key replaces the answer. Example `{"expectedVersion":0,"response":"ATTENDING","companionCount":2,"notes":null}`. Use the RSVP version independently of the delivery version. Notes are optional, trimmed to a maximum of 1000 characters and cleared when omitted. The receipt returns eventId, invitationId and committed version. Same-key retries with matching normalized input return the original receipt.
- Allowed answers are ATTENDING, NOT_ATTENDING and MAYBE. D15 labels are Accepted, Declined and Maybe. Companion counts use the Guest range of 0 through 50. A decline requires zero. Only confirmed attendance counts the invited guest plus companions. Maybe preserves provisional companions. These figures express intent per invitation. They do not change actual attendance, the Guest register or delivery status.
- For a paginated invitation report, add `?rsvp=ALL`, PENDING or an answer to the collection GET. Requires both invitations.manage and rsvp.read. This excludes revoked invitations, retains historical responses after expiry and omits notes. Without this filter the invitation list has no response fields.
- Invalid answers return 422. Stale versions, conflicting keys, expired or revoked invitations, archived guests and read-only weddings block writes with 409. Cross-event records are concealed. Existing answers remain readable to authorized staff after cancellation.

Migration `20261218170000_staff_rsvp` adds empty response and append-only history tables. Existing invitations need no backfill. Writes lock the scoped invitation and commit response, staff history and rsvp.submitted outbox event together. No notes or invitation secrets enter the event. Configure BROKER_URL and a matching AUDIT_SERVICE_QUEUE for Invitation and Audit. Without a broker, committed events remain queued. Apply the Invitation migration once, regenerate Prisma, deploy Audit and Invitation before Gateway. Roll back Gateway first and preserve the new tables.

### 6.7 External RSVP decision (WG-S9-03)

D11 retains staff-managed RSVP for this release. Invitation references and QR codes identify invitations only. They cannot authenticate guests, grant staff permissions, or authorize reading or changing an RSVP. Invitation messages must not advertise a public response link. Staff use the authenticated routes in section 6.6.

AT-11 is not applicable while guest self-service is excluded. The staff access regression checks are separate evidence. If the owner later approves external access, reopen D11 and AT-11 before rollout. Specify the scope and expiry of guest credentials and verify revocation, invitation isolation and privacy before enabling any guest route.

### 6.8 Private notification inbox (WG-S9-04)

Gateway verifies the session. Notification verifies the internal bearer, actor and active account with User Service. All results are private and no-store. A user ID, event ID or recipient supplied as a request parameter cannot select an inbox.

| Route under `/api/v1` | Contract |
|---|---|
| GET /notifications | Optional unread=true or false, after UUID and limit 1 through 100 (default 25). Newest first by createdAt and id. Each item contains id, eventId or null, template, fixed message, createdAt and readAt or null. meta.nextCursor continues the page. meta.unreadCount covers the entire visible inbox. |
| POST /notifications/{id}/read | Empty body. Sets readAt only once. Unknown, foreign or inaccessible IDs return 404. |
| POST /notifications/read-all | Empty body. Marks only currently visible unread messages for the authenticated account. |
| GET /me/notification-preferences | Returns channel, kind, enabled and version for each pair. Unset pairs have version 0. Initial defaults are IN_APP enabled and EMAIL disabled. |
| PATCH /me/notification-preferences | One pair per request, for example `{"channel":"IN_APP","kind":"GIFT_SUBMITTED","enabled":false,"expectedVersion":0}`. Returns the new version. Changes apply to future messages. |

All writes require a UUID Idempotency-Key. Replaying an identical command returns the stored receipt. Replaying read-all leaves later arrivals unread. Conflicting key use and stale preference versions return 409. Malformed parameters return 400, invalid preferences 422, missing authentication 401 and unavailable dependencies 503. Successful calls return 200 with data and correlationId.

Only USER_INVITATION, PASSWORD_RESET and SECURITY_ALERT are account messages. Event messages require an active assignment and the current permission for the kind. EVENT_CREATED requires events.read, INVITATION_DELIVERY requires invitations.manage, RSVP_SUBMITTED requires rsvp.read and GIFT_SUBMITTED, GIFT_VERIFIED and GIFT_REJECTED require gifts.read. Resolve each distinct wedding in the recipient's inbox in batches of eight before filtering, pagination, counts and read-state writes. Permission lookup cost grows with the number of weddings. No cross-request permission cache.

Trusted producers select recipients before enqueueing. Duplicate keys are scoped to one recipient. Stored payloads are restricted to an empty object in this version. Messages carry no guest details, references, arbitrary URLs, amounts or reset secrets. Notification preferences do not change Auth behavior. No external dispatch or event consumer runs in this step.

Apply `20261218180000_notification_inbox` once as notification_migrator, then generate Prisma. Deploy Notification with NOTIFICATION_DATABASE_URL, USER_SERVICE_ORIGIN and INTERNAL_SERVICE_TOKEN. Configure NOTIFICATION_SERVICE_ORIGIN on Gateway last. Roll back Gateway first and retain the additive tables. Delivery attempts are reserved for WG-S9-05.

### 6.9 Notification email (WG-S9-05)

Apply Notification migration `20261218190000_resend_delivery` before deploying the worker. It adds the processing lease, payload hash, failure code, unique provider ID and signed receipt table. Check for duplicate provider IDs and attempt numbers outside 1 through 6 before upgrading an existing database. Roll back by disabling both flags and reverting the services while retaining the additive schema and evidence.

Sending defaults off. Before enabling `NOTIFICATION_EMAIL_ENABLED`, verify the domain in Resend, confirm the D13 allowance and set a sending key, `EMAIL_FROM` and `RESEND_VERIFIED_DOMAIN` in Notification. Startup checks an exact domain match against this operator declaration. DNS verification and live delivery remain G4 prerequisites. Auth continues to own one-time links.

Only trusted producers can schedule an existing notification. Each attempt checks email opt-in, active recipient, event access and permission before sending fixed text. A 30-second lease protects the claim. The worker pins the payload hash and reuses the notification ID as the [Resend idempotency key](https://resend.com/docs/dashboard/emails/idempotency-keys). Retries stop after five retries or 23 hours from initial scheduling to stay inside the provider's 24-hour window. Delays are 1, 5, 15, 60 and 240 minutes, extended by longer numeric Retry-After values. A terminal failure leaves the inbox intact.

Set `RESEND_WEBHOOK_SECRET` in Notification only. After approval, enable Gateway `RESEND_WEBHOOK_ENABLED` for `POST /api/v1/webhooks/resend`. Gateway forwards raw JSON (maximum 96 KiB) and Svix headers using internal authentication. Notification follows [Resend verification](https://resend.com/docs/webhooks/verify-webhooks-requests) and [Svix signing rules](https://docs.svix.com/receiving/verifying-payloads/how-manual) with a five-minute tolerance. Invalid signatures return 401. Signed duplicate and unsupported events return 204. Receipts keep message ID, provider ID, status and time under D12's operational retention policy. Reconciliation handles early receipts and prevents older sent events from reversing delivery or bounce outcomes.

### 6.10 Notification event subscriptions (WG-S9-06)

Apply Notification migration `20261219010000_notification_receipts` first. Set `BROKER_URL` in Notification and start it before enabling the producer relays so the durable `wgms.notification.events` queue and its dead-letter queue exist. Unset the variable to pause consumption. Keep receipts and queued messages during recovery. Older inbox code cannot filter email-only records, so keep the inApp visibility filter when reverting the consumer.

| Version 1 topic | Recipient and channel policy |
| --- | --- |
| auth.invite_issued, auth.password_reset_requested | Account actor, in-app only. Auth owns the one-time email. |
| auth.refresh_reuse_detected, auth.password_reset_completed | Account actor, security alert |
| invitation.queued, invitation.sent, invitation.delivered, invitation.failed, invitation.viewed | Staff actor with invitations.manage |
| rsvp.submitted | Staff actor with rsvp.read |
| gift.submitted, gift.resubmitted, gift.verified, gift.rejected | Collector with gifts.read, including decisions made by another user |

Each message records a historical activity. Distinct event IDs do not overwrite one another or change authoritative resource state. The consumer validates scope and checks the active account and current wedding access through User. A dependency failure uses the shared bounded RabbitMQ retry and dead-letter policy. Denied recipients and disabled channels produce a receipt without a notification. Receipt insertion, preference lookup, fixed-template notification and optional first delivery attempt share one transaction. Concurrent deliveries compete on the event UUID. Replays preserve the original decision even after preference changes. The email worker rechecks eligibility before dispatch.

Existing rows remain visible by default. Email-only rows are excluded from lists, counts, cursors and read commands. Email requires both explicit opt-in and enabled dispatch at consumption time. Enabling mail later does not backfill old events. No source payload, guest information or action links are copied. This subscription covers staff notifications and account alerts. Guest delivery and the separate wedding creation publisher are outside WG-S9-06.

### 6.11 Staff invitations and personal inbox (WG-S9-07)

The protected wedding navigation exposes `/events/{id}/invitations` to members with invitations.manage. Guest lookup requires guests.read. Staff can create a draft, view its one-time reference and QR, replace the code, queue email, retry after a delivery outcome or cancel. Only a trusted delivery outcome can advance a queued attempt. A queued command does not prove provider delivery. The reference remains in component memory and disappears on dismissal or navigation. No guest-facing route is enabled.

Staff with rsvp.read can filter non-revoked invitations by response and view counts, notes and revision history. The editor additionally requires rsvp.write and uses the RSVP version separately from the delivery version. Expired and revoked invitations cannot accept new responses. Archived or cancelled weddings are read-only.

The protected `/notifications` page lists personal messages and unread counts, supports marking one or all as read and updates future delivery preferences. Auth retains control of account invitations and password reset emails.

The web handler at `/api/bff/communications/{...parts}` maps only allowlisted paths to Gateway. It validates the signed-in session partition, origin on writes, command key, inputs, response fields and scoped identifiers. Responses are private and uncached. Retries of unchanged input reuse the key while the form remains mounted. Deployment requires the existing Gateway, Invitation and Notification APIs. Roll back the web release independently without changing stored state.

### 6.12 Private upload intents (WG-S10-01)

The Gateway exposes only the two upload commands below. Both require a signed-in session, current wedding membership, `files.upload`, a UUID Idempotency-Key and the owner permission below. File verifies the internal bearer and actor, checks with User and Event and rejects archived or cancelled weddings. It repeats authorization before release. Clients cannot supply an object key, uploader or storage URL.

| Owner type | ownerId and additional check |
| --- | --- |
| EVENT | Route wedding UUID, events.update |
| GUEST | Active guest in the same wedding, guests.write |
| GIFT | Future physical gift submission key, gifts.submit. Gift retains the authoritative file links on submission. |
| REPORT | Successful, unexpired export belonging to the requester, reports.export and Reporting authorization. Production report integration remains WG-S10-03. |

1. POST `/api/v1/events/{eventId}/files/upload-intents` with ownerType, ownerId, mimeType, sizeBytes and checksum (64 hexadecimal SHA-256 characters). D12 permits JPEG, PNG, WebP and PDF from 1 through 10,485,760 bytes. A 201 response includes fileId, expiresAt, uploadUrl, uploadExpiresAt and headers. Retrying identical input while in INTENT renews only the signed URL within the original deadline. A conflicting input returns 409.
2. PUT the exact bytes directly to the [GCS V4 signed URL](https://cloud.google.com/storage/docs/access-control/signing-urls-manually) using the returned headers. The signature binds the method, random path, host, exact length, MIME type and [create-only generation precondition](https://cloud.google.com/storage/docs/xml-api/reference-headers#xgoogifgenerationmatch). The client must supply a body of known length. Do not log the URL. Local implementation defaults for review are a five-minute maximum signature, a fifteen-minute intent and a one-hour READY window for temporary gift references.
3. POST `/api/v1/events/{eventId}/files/{fileId}/complete` with an empty JSON object. File checks [object metadata and generation-specific media](https://cloud.google.com/storage/docs/json_api/v1/objects/get), length, digest and format markers. A separate trusted scanner must validate the entire file and write `verdicts/{fileId}/{generation}.json` containing generation as a string, sha256, mimeType and boolean clean. The object to scan is `uploads/{fileId}`. Only the scanner may create verdicts. No verdict means UPLOADED and 409 pending retry. A missing object also returns 409. A negative or inconsistent verdict or invalid file is quarantined (422). Dependency errors fail closed. READY returns 200 with fileId and status. The same completion key replays the receipt. A competing key cannot complete twice. Expired intents return 410.

Gift calls `POST /internal/events/{eventId}/gift-files/validate` with the internal bearer and actorId, submissionKey and 1–10 distinct fileIds. Only unexpired READY records matching all scope fields are returned. No key or URL is included. A temporary reference expiry must never delete committed gift evidence. Reconciliation, download and deletion belong to WG-S10-02/03.

**Rollout.** Apply `20261219030000_private_upload_intents` to the File database and regenerate Prisma. Require an isolated bucket with enforced public access prevention and uniform bucket-level access. The File runtime reads bucket policy, uploads and verdicts and invokes [IAM signBlob](https://cloud.google.com/iam/docs/reference/credentials/rest/v1/projects.serviceAccounts/signBlob) on a dedicated signer restricted to object creation under uploads/. Configure GCS_BUCKET, GCS_SIGNER_EMAIL and GCS_TOKEN_FILE (a mounted, externally refreshed short-lived OAuth access token). Configure private User, Event, Guest and Reporting origins as needed. Restrict upload CORS to approved origins. Verify scanner isolation, token refresh, IAM, genuine signed requests and expiry with synthetic staging data before enabling FILE_SERVICE_ORIGIN in Gateway and Gift. Roll back by disabling those origins, retaining metadata and objects and allowing outstanding signatures to expire. No automatic bucket, IAM or scanner provisioning.

### 6.13 Private downloads, deletion and cleanup (WG-S10-02)

All routes use `/api/v1/events/{eventId}/files/{fileId}`. Gateway checks the active session and wedding permission. File checks the internal bearer, current membership, resource association and grants. No public object listing or anonymous download is available.

- POST `/download` with an empty body returns a relative downloadUrl and expiresAt. The application signs the actor, wedding, file, generation and expiry with HMAC-SHA256. The proposed maximum lifetime is 60 seconds, capped by file and report expiry. Use the URL only through the authenticated Gateway. Never log signatures or copy them to analytics.
- GET `/content` with the returned query requires the same actor, files.download and the corresponding events.read, guests.read, gifts.read or reports.read grant. File rechecks the owner before and after reading the [specific GCS generation](https://cloud.google.com/storage/docs/json_api/v1/objects/get), checks the digest, size and format and returns a private, uncached attachment. Invalid signatures return 403. Expired links and deleted files return 410. A temporary gift upload is restricted to its uploader. Reporting must confirm a successful unexpired job owned by the actor. Report files expire by the earlier of the job deadline and seven days from creation.
- DELETE with a UUID Idempotency-Key requires files.delete and the owner write grant from section 6.12. Archived and cancelled weddings are read-only. A successful response records the deleting actor, time and key and immediately blocks further reads. A matching retry returns the same receipt. Conflicting requests and evidence holds return 409.

Gift validation places a hold in the same transaction that checks the complete set of file references. Expiry blocks temporary access without destroying evidence. Existing READY gift uploads are held on migration. If Gift fails after validation the hold remains until the authoritative attachment state can be reconciled. Do not release a hold solely because an upload has aged. Committed gift access and report delivery integration continue in WG-S10-03.

**Deployment.** Apply `20261219060000_file_lifecycle` and regenerate Prisma before updating File and Gateway. Supply a dedicated random FILE_DOWNLOAD_SECRET of at least 32 characters to File. Rotation invalidates older links. Leave FILE_CLEANUP_ENABLED false until storage permissions, retention and recovery are verified. Grant deletion only for the managed uploads prefix. The scanner owns verdict retention. Never apply blanket age-based bucket deletion to financial evidence.

When enabled, cleanup polls every minute, expires up to 25 due records and claims up to 25 pending removals per pass. It waits for outstanding upload intents to close before purging explicitly deleted files. [GCS deletion](https://cloud.google.com/storage/docs/json_api/v1/objects/delete) targets a specific generation with a generation precondition. Missing objects count as removed. Failures retain a five-minute retry lease. The metadata row remains for review. Provider soft-delete retention may delay physical erasure. To pause, disable cleanup. To roll back, disable the new Gateway paths first and retain holds and deletion records. Do not resume the old validation path while cleanup is running.

## 7. Authentication and authorization design

```mermaid
sequenceDiagram
  participant B as Browser
  participant W as Next.js/Auth.js
  participant A as Authentication
  participant U as User Authorization
  participant G as Gateway
  participant D as Domain service
  B->>W: Sign in over HTTPS
  W->>A: Credentials via trusted server channel
  A->>U: Validate active account
  A-->>W: Backend access token and session reference
  W-->>B: Secure HttpOnly session cookie
  B->>W: Event-scoped action
  W->>G: Access token + correlation ID
  G->>D: Validated request
  D->>U: Current permission and assignment
  U-->>D: Allow or deny
  D-->>B: Response via gateway and BFF
```

The backend is the single API token issuer (`EdDSA`/`Ed25519` + `/.well-known/jwks.json`, `ADR-002`). Auth.js manages browser session, not authoritative backend roles. Server-side token storage linked to an opaque `HttpOnly` browser session cookie (`bffSessionId`) is proved in `WG-S0-03`; `session()` exposes only safe UI identity (`id`, `name`). No token in localStorage or client-visible session payload. Secure, HttpOnly, SameSite cookies; CSRF protection on mutation routes, strict origin validation and no open redirects. Backend token claims: `sub`, `iss`, `aud`, `exp`, `iat`, `jti`, `sid`, `authzVersion`; avoid personal data. Validate allowed signing algorithm (`EdDSA`) and keys, issuer/audience/time; rotate keys with overlap. Approved `G0` lifetimes (`D04`, `ADR-002`): **10-minute access token** (`600s`), **7-day refresh token**, and **0s immediate revocation** on sensitive operations via fail-closed current account/session/permission check. Refresh tokens stored SHA-256-hashed by issuer, rotated atomically with reuse detection and family+session revocation. Serialize refresh per session to avoid parallel refresh race. Logout invalidates server-side session and backend refresh family. Password hashing Argon2id (`64 MiB`, `t=3`, `p=1`). Reset and verification tokens random, hashed, single-use, short-lived. Rate-limit credential and token endpoints; generic responses prevent account enumeration. Admin/invite-only account registration (`D03`, no open public signup).

### 7.1 Authorization algorithm

1. Validate identity, token, account/session status and route context.
2. Resolve permission from current roles; deny by default.
3. For event operation, require ownership or active assignment; exceptional platform access requires separately approved and audited policy.
4. Load resource by both eventId and resource ID. Enforce state, collector assignment, field permissions and separation of duties.
5. Perform action under authoritative service transaction; log decision and correlation ID without secret data.

Delegated admins cannot grant permissions they do not possess or platform roles. UI visibility is convenience, not a security boundary. Revoke assignments, invalidate authorization cache and check current permission for sensitive writes, downloads and exports. Cross-service identity uses independently scoped credentials (proposed short-lived service JWT or mTLS subject to deployment spike); actor context is validated, never accepted from arbitrary headers.

### 7.2 Role-permission defaults

| Permission group | Owner | Event admin | Collector | Viewer | Platform admin |
|---|---|---|---|---|---|
| Event create | Yes | No | No | No | Policy |
| Event update | Own | Delegated | No | No | Policy |
| Guest read/write | Own | Assigned | Limited lookup/register | Read | Policy |
| Invitation/RSVP | Own | Assigned | No default | Read if granted | Policy |
| Gift submit | Own | Assigned | Assigned session | No | Policy |
| Gift verify/correct | Authorized | Authorized | No | No | Policy |
| Reports/export | Own | Delegated | No default | Explicit | Policy |
| Staff manage | Own | Delegated | No | No | Policy |
| Audit read | Event | Delegated | Own if granted | Explicit | Platform scope |
| Platform roles/settings | No | No | No | No | Explicit (excludes private event data per D03) |

Apply fine-grained permissions for amounts, contact fields, history, exports and attachments. Separate collector entry screen from financial dashboard. **D03 (approved 2026-12-10):** Platform-level analytics exclude private event data; scoped aggregates and cache keys must be tested separately by role. All exceptional access has reason, expiry and audit if approved.

## 8. Financial workflows and state consistency

```mermaid
stateDiagram-v2
  [*] --> Pending
  Pending --> Verified: authorized verify
  Pending --> Rejected: reason required
  Pending --> RequiresCorrection: reason required
  RequiresCorrection --> Pending: new revision
  Verified --> Verified: approved correction replaces effective revision
```

Gift Management alone owns authoritative state. A correction has its own Pending/Approved/Rejected status; gift remains Verified with existing effective revision until approval. Rejected original submission is terminal by default; replacement workflow requires policy. Event lifecycle Draft → Upcoming → Active → Completed → Archived; cancellation/reopening requires explicit authority and reason. Active is the proposed default for live collection; pre/post-event recording policy must be approved. Collection session states Draft/Open/Closed, controlled reopen. Invitations track delivery separately from RSVP response Pending/Attending/Not Attending/Maybe.

```mermaid
sequenceDiagram
  participant C as Collector
  participant G as Gift service
  participant DB as Gift database
  participant O as Outbox relay
  participant R as Reporting
  C->>G: Submit gift + idempotency key
  G->>DB: Atomic gift/revision/idempotency/outbox
  DB-->>G: Commit
  G-->>C: Pending reference
  O->>DB: Lease committed event
  O->>R: Deliver event (via durable transport)
  R->>R: Inbox dedupe + projection update
```

### 8.1 Transaction algorithm

WG-S5-03 implements [GiftSubmission.submit](../apps/gift-service/src/submission.ts) as an internal command. WG-S5-04 connects [submissionAccess](../apps/gift-service/src/submission-access.ts) before every attempt, including acknowledgement replay. WG-S5-05 exposes this command through the [Gift controller](../apps/gift-service/src/gift.controller.ts) and Gateway. WG-S5-07 accepts up to ten distinct file IDs for a physical gift. New links require current `files.upload` access. [Gift](../apps/gift-service/src/file-references.ts) posts the actor, submission key and file IDs to the private File endpoint `POST /internal/events/{eventId}/gift-files/validate` with the internal bearer token. Each requested ID must have exactly one unexpired READY gift intent matching the event, actor, submission key and D12 size and MIME limits. Leave `FILE_SERVICE_ORIGIN` unset until Sprint 10 implements private upload, scanning, binding and cleanup. New attachments fail closed with 503 when verification is unavailable. Invalid references return 422. Submissions without attachments do not call File.

Gift commits immutable links with the gift, first revision, idempotency record and `gift.submitted` outbox row. Sorted file IDs participate in the request hash. Authorized retries of a committed submission reuse its receipt without revalidating temporary intents. With `BROKER_URL` configured, the [relay](../apps/gift-service/src/gift-relay.ts) binds `gift.#` to the durable `AUDIT_SERVICE_QUEUE` before publishing. Otherwise records remain pending. Audit deduplicates by source event ID, attributes the submission to its collector and records only gift type, pending status and optional attachment count in the change summary.

Gift checks the active account and current event permission `gifts.submit` with User. It then calls three private bearer-authenticated GET routes under `/internal/events/{eventId}` using the respective service origins. Event returns the ID, lifecycle status and currencies at `/gift-state`. Guest provides the existing `/guests/{guestId}` reference. Collection returns matched event, session and actor IDs with `admitted: true` at `/sessions/{sessionId}/collectors/{actorId}` only for an OPEN session already started and an ACTIVE assignment. Collection checks both in one database statement. Unmatched grants return 404. No Gateway route exposes these checks.

Gift requires an ACTIVE wedding, unarchived guest and exact identity matches. Denials stop the command before its transaction. Missing configuration, timeouts and malformed responses fail closed. Set `COLLECTION_SERVICE_ORIGIN` alongside the User, Guest and Event origins and the internal service token. Apply the Collection migration before enabling admission. WG-S6-01 adds session management. The admission check does not drain in-flight operations (D07).

The command reserves a UUID key scoped to the event and `gift.submit` operation. It hashes an ordered set of validated fields using SHA-256, including canonical decimal strings, UTC timestamps, normalized IDs and notes. PostgreSQL resolves concurrent reservations with a unique index and conflict skip. A fresh read at READ COMMITTED retrieves the winner. Same actor and hash return the original pending acknowledgement, including the server-issued `G-<gift UUID>` reference. A different actor or valid changed payload produces a conflict. There is no automatic expiry or key recycling. Write conflicts retry at most twice with fresh access checks.

Validate current scope and state, canonicalize validated payload and hash it. Begin transaction; reserve unique idempotency key or load existing record. Same actor/scope/payload returns original committed result after current authorization; mismatched payload or actor fails. Insert gift, revision, audit-safe domain event and idempotency result together. On uniqueness race, retry reading committed record. On failure roll back all writes. Persist keys for approved retry window; never silently reuse expired keys within operational reconciliation window. Review uses conditional version update, immutable decision insert, pointer update and outbox in one transaction. Handle serialization/deadlock retries with bounded backoff. Do not hold DB transactions open across network calls.

Cross-service event closure, assignment revocation and guest archival races need explicit semantics: current authorization and lifecycle checks are admission decisions, not distributed atomic transactions. **D07 (approved 2026-12-10):** Retain active authorized collection session and assignment for S5 submission; closing protocol blocks new admissions, drains accepted operations and reconciles before final archive with an authoritative per-event write gate in Gift; default event timezone is `Asia/Phnom_Penh` and event owner or delegated event admin may reopen/cancel with audit reason. **D08 (approved 2026-12-10):** Keep Gift-owned atomic writes, exact decimal strings, one effective approved revision, transactional outbox, and prior approved value intact until replacement commits; **KHR uses 0 decimals (max `400,000,000 KHR`), USD uses 2 decimals (max `100,000.00 USD`), and self-review is denied (no exception)**. Design and test exact race handling before production; do not claim cross-database atomicity.

### 8.2 Reporting calculation

WG-S8-01 uses the existing Reporting inbox and the durable queue `wgms.reporting.events` when `BROKER_URL` is set. Each checkpoint tracks the highest applied aggregate version for one gift or guest. Its eventId identifies the wedding. Inbox eventId identifies the message. Checkpoint time alone cannot establish completeness. See [projection rebuild and recovery](WG-S8-01-rebuild.md).

Verified cash total for event/currency = sum of effective approved cash revisions only. Pending/rejected unapproved submissions separately counted. Physical estimates separately grouped by currency, unknown count displayed. Example: USD 100 + USD 50, KHR 200000, pending USD 20, physical estimate USD 30 gives verified USD 150 and KHR 200000. Approve correction from USD 50 to USD 60: USD 160; original history unchanged. Use PostgreSQL numeric aggregation and decimal library operations, not floats. Preserve currency and formatting through CSV/XLSX/PDF. For Excel, ensure exact values beyond spreadsheet numeric precision are exported as text. No implicit conversion.

### 8.3 Event report summary (WG-S8-02)

`GET /api/v1/events/{eventId}/reports/summary` requires current event access and `reports.read` at Gateway and Reporting. Responses are private and uncached. The Gateway sets the internal bearer and actor. Reporting uses the existing service origins for User, Gift, Event and Guest. Configure `REPORTING_SERVICE_ORIGIN` at Gateway.

- The route selects the wedding. Optional filters are `categoryId` (gift), `guestCategoryId`, `collectorId`, `guestId`, `type`, `status`, `currency` and `q` (literal case-insensitive substring of the projected gift category name). Inclusive `from` and `to` use YYYY-MM-DD in the wedding timezone returned by Event's private gift-state endpoint.
- `groupBy` selects event (default), category, guestCategory, collector, guest or date. For guest category requests, Guest checks `reports.read` on private `GET /internal/events/{eventId}/guests/report/categories` and returns only guest and category IDs for the wedding, including archived guests. The mapping reflects the read time. Gift category IDs come from projected revisions. No names or contacts are needed for guest grouping.
- The response includes applied filters, timezone, verified count across all filtered rows, and a page of groups split by status, type and currency. `dimension` holds the selected ID or local date. `verifiedAmount` sums only verified cash. Noncash rows expose `estimateAmount` separately and count missing estimates. Money uses exact decimal strings. `limit` defaults to 50 (maximum 100). `offset` starts at zero. Use `nextOffset` until null. Each request reads a new snapshot.
- `reconciliation` always compares **event-wide** projected and authoritative verified cash counts and totals per currency. The Gift snapshot and the local repeatable-read transaction are separate observations. A mismatch yields `STALE`. Matching cash yields `UNCONFIRMED` because the latest gift checkpoint cannot establish complete delivery. `freshness` includes the check time and last applied gift time (nullable). Neither state authorizes a final export. Unavailable or invalid reconciliation fails closed with 503.

### 8.4 Asynchronous summary exports (WG-S8-03)

Use the event-scoped base path `/api/v1/events/{eventId}/reports/exports`. Gateway and Reporting require current `reports.read` and `reports.export` for every request. Jobs belong to the requesting actor within the wedding. Other requesters receive 404 even when they have export permission.

| Method and relative path | Request | Result |
|---|---|---|
| POST at base | UUID `Idempotency-Key` and JSON body below | 202 with job metadata. Retry the same request with the same key. A changed request returns 409. |
| GET `/{jobId}` | No query | 200 with job metadata |
| POST `/{jobId}/download` | No query | 200 private attachment after fresh authorization. Missing, incomplete and expired files return 404. |

```json
{"reportType":"SUMMARY","format":"XLSX","timezone":"Asia/Phnom_Penh","filters":{"status":"VERIFIED","groupBy":"date"}}
```

Formats are CSV, XLSX and PDF. Use the event timezone and section 8.3 filters without limit or offset. Invalid job inputs return 422. Responses wrap jobId, eventId, format, status, createdAt, snapshotAt, expiresAt and errorCode in data alongside correlationId. Access failures return 401 or 403. A missing dependency returns 503.

Reporting claims QUEUED jobs with a five-minute lease, recovers abandoned RUNNING jobs, and rechecks access before generation. The private Gift reconciliation request sets `x-report-watermark: 1` to obtain a SHA-256 digest of ordered gift IDs and versions in the same statement as cash totals. A pending correction retains its base version. Reporting compares this digest with all projected gift versions and checks event-wide cash counts and amounts within its repeatable-read snapshot. The version digest detects missing versions, including noncash gifts. It does not validate individual field contents or provide an atomic snapshot across services.

The worker commits SUCCEEDED, the immutable filtered snapshot, private artifact and generation outbox event together. Download records its own outbox event. FAILED jobs expose ACCESS_REVOKED, TIMEZONE_CHANGED, STALE_REPORT or GENERATION_FAILED. Resolve the cause and submit a new key to retry. Poll the original job after an ambiguous network response. Never log filters or report contents.

The D10 development/test implementation keeps file bytes in Reporting's private ExportArtifact table. Each download checks expiry. The worker removes expired bytes and marks jobs EXPIRED after seven days. Financial snapshots and audit history remain intact. Production routes return 503 pending the S10 private File adapter and G4 checks. PDF uses ASCII escapes for non-Latin filter literals. CSV and XLSX preserve Unicode. Generation currently buffers the full filtered result in memory.

Apply Reporting migration `20261218020000_report_exports` and regenerate Prisma before starting the worker. Deploy Gift support before Reporting and Gateway. To roll back, pause export creation, stop workers and revert the applications. Preserve the additive tables, outstanding jobs, snapshots and outbox for forward recovery. Keep expiry enforcement active before resuming downloads.

### 8.5 Report page and browser API (WG-S8-04)

Open Reports from a wedding at `/events/{id}/reports`. The tab requires `reports.read`. Export controls additionally require `reports.export`. The page reads summary results in groups of 12 and refreshes every minute while active. It shows the check time, event timezone, most recent gift update and reconciliation warning. Click a group ID to narrow the report. Print page includes the displayed rows, applied filters and totals. An export covers all rows matching the applied filters. Export progress belongs to the current view and resets when filters change or the user leaves.

The summary includes `verifiedCash.USD` and `verifiedCash.KHR` as exact strings calculated with the same filters and repeatable-read transaction as verifiedCount. These values cover all matching pages. The separate reconciliation check remains event-wide. Deploy Reporting before the updated Web client.

The private Web routes under `/api/bff/reports/{eventId}` allow GET access, GET summary and the three exports operations from section 8.4. The BFF verifies the session and cache partition, checks mutation origins and forwards only approved paths and inputs. Downloads use a fresh POST through Gateway, an allowlisted file type and a temporary browser object URL. No bearer credentials or storage URLs are returned. Stale cash totals disable new export requests. Production artifact delivery remains subject to section 8.4.

### 8.6 Event dashboard (WG-S8-05)

`GET /api/v1/events/{eventId}/dashboard` requires active event access and `dashboard.read` at Gateway and Reporting. Every request resolves current grants. Responses use private no-store and there is no shared result cache. The response wraps data and correlationId. Data includes eventId, timezone, checkedAt and filters. Optional ISO dates from and to are inclusive collection dates in the event timezone. Unknown or reversed filters fail with 400. Event status requires `events.read`. For the cross-event selector, count distinct IDs and UPCOMING statuses across all pages of the existing authorized event directory. Do not extrapolate from one page.

- With `guests.read`, the private Guest endpoint `GET /internal/events/{eventId}/guests/dashboard/counts` rechecks both grants. The guests section counts active profiles once each, independent of collection dates. Registered excludes archived profiles. Confirmed and pendingRsvps use ACCEPTED and PENDING expected attendance respectively. MAYBE and DECLINED contribute only to registered. These are register counts pending Sprint 9 RSVP integration.
- With `gifts.read`, gifts counts each projected record once across all statuses. Cash and physical count their respective types. OTHER contributes to records. Awaiting verification counts PENDING only. Verified counts all VERIFIED types. Trend uses the same definitions per populated local day in chronological order.
- Only with additional `reports.read` do the overview and daily rows include verifiedCash, using exact effective VERIFIED CASH sums as separate USD and KHR strings. Estimates never enter these totals. Restricted fields are omitted.
- Recent collections show up to five latest collection timestamps with type, ID and current status. Recent activity shows up to five distinct gifts by latest projection application time, with ID and current status. All gift sections share one repeatable-read snapshot. Freshness is UNCONFIRMED even when lastGiftAppliedAt is present. Use the report summary for reconciliation.

Deploy Guest before Reporting and expose Gateway last. Roll back in reverse order. No schema or configuration changes.

### 8.7 Dashboard views (WG-S8-06)

The protected `/dashboard` uses `GET /api/bff/events/overview` to walk the authorized event directory, deduplicate IDs and count upcoming weddings by status. The initial selection prioritizes active weddings, then upcoming weddings by start date. Users can select another wedding even if their first selection denies dashboard access.

`GET /api/bff/events/{id}?view=dashboard` checks the session partition, forwards to section 8.6 and validates the returned wedding and guest scope. Queries are private, keyed by session and wedding, and discarded on unmount. Changing the wedding resets the trend metric. Restricted sections are omitted. A delayed-data warning accompanies projected totals.

The daily table pairs date row headers and exact text values with decorative bars. Users choose gift count or one permitted currency. Each series scales independently using integer minor units. Recent activity uses projection update times, while collections use collection times in the wedding timezone. Deploy Web after section 8.6. Rolling back Web restores the previous dashboard.

## 9. Event-driven communication

**Broker selection (`D06`, `ADR-003`, approved 2026-12-10):** **RabbitMQ (AMQP 0-9-1)** over private network with durable topic exchange (`wgms.domain.events`), dot-delimited routing keys (e.g., `gift.verified`, `gift.correction_approved`), publisher confirms, durable queues, and DLX/DLQ (`*.dlq`), paired with PostgreSQL `OutboxEvent` and `InboxEvent`. Redis/BullMQ is optional for background export rendering jobs only, never financial truth. Require durable at-least-once delivery, acknowledgments, retry/dead-letter policy, monitoring and replay. A development transport is not production evidence. Outbox relay leases records, publishes and marks published after broker confirmation; duplicate delivery is expected. Consumer commits inbox dedupe and mutation before acknowledging. Envelope:

```json
{"eventId":"uuid","eventType":"GiftVerified","schemaVersion":1,"aggregateId":"uuid","aggregateVersion":2,"eventIdScope":"wedding-uuid","occurredAt":"2026-12-10T04:30:00Z","correlationId":"request-id","payload":{}}
```

`eventId` identifies message; `eventIdScope` identifies wedding, avoiding overloaded names. Payload allowlist, no raw tokens, passwords or unnecessary contacts. Gift events for reporting carry authorized projection snapshot (giftId, event scope, version, status, effective amount/currency, type, dates and dimension IDs). Secure transport, restricted topic permissions, minimal retention. Audit events carry actor and redacted changes; financial history stays in Gift. Out-of-order messages: ignore older snapshot versions, detect gaps where history is required, reconcile from source. Never discard an audit event solely because a newer aggregate version exists.

| Event | Producer | Consumers |
|---|---|---|
| UserCreated, RoleChanged, AssignmentChanged | User | Auth, audit, notification |
| WeddingEventCreated, EventStatusChanged | Event | Reporting, audit, notification |
| GuestCreated, GuestUpdated, GuestArchived | Guest | Reporting, audit |
| InvitationSent, RSVPSubmitted | Invitation | Reporting, notification, audit |
| GiftSubmitted, GiftVerified, GiftRejected, GiftCorrectionRequested, GiftCorrected | Gift | Reporting, audit, notification, collection |
| CollectionSessionChanged | Collection | Audit, reporting |
| ReportGenerated, ExportDownloaded | Reporting | Audit, notification |
| FileStatusChanged | File | Owning service, audit |
| SecurityActivityRecorded | Authentication | Audit, authorized alerts |

For retryable failures use bounded exponential backoff with jitter; permanent failures route to dead-letter queue and alert. Replay requires authorization and idempotency. Never use Redis as authoritative financial store. Reconcile report projections against source totals and watermark; show freshness and block final authoritative export if reconciliation cannot complete. Define cross-domain dimension policy (current versus historical guest category) explicitly before release; proposed final reports snapshot dimensions at generation time.

### 9.1 Audit recovery under WG-S7-05

The outbox relay updates only unpublished rows with its exact lease expiry. A stale completion cannot clear a newer lease. Mandatory, persistent publishes require a positive per-message confirm without a routing return. Failed or ambiguous sends retain the outbox event ID for retry with capped exponential backoff and jitter.

Audit claims the inbox key and creates the audit entry in one transaction. Only an existing inbox claim counts as a duplicate. The consumer acknowledges after commit or confirmed handoff. Transient failures retry directly on the same subscriber queue with backoff and jitter, up to three processing attempts per delivery chain by default. Malformed JSON and exhausted retries go through the durable dead-letter exchange. A failed handoff leaves the original available for broker redelivery. Duplicate deliveries remain possible across crashes. See the [single-event recovery procedure](WG-S7-05-recovery.md) before authorized replay.

## 10. Frontend architecture and UI/UX

Next.js App Router is proposed; server components for layout and initial safe data, client components for interactive forms/table filters. BFF routes are server-only and allowlisted, not unrestricted proxy. TanStack Query keys include event scope and identity; clear cache on logout, role changes and event switch. No optimistic verified totals or successful gift acknowledgement before commit. Zod forms mirror API constraints but server validation authoritative. Store draft input only in memory by default; no sensitive persistent browser storage. Use skeletons, empty/error/denied states, retry and accessible announcements. Mobile collection uses large tap targets, sticky submit action and minimal fields.

Wedding details and selector options use a route-local, in-memory TanStack Query client. Keys include an opaque partition derived from the session, actor and authorization version, the selected event UUID (or null), resource and filters. The directory remains server-rendered with uncached reads. The BFF accepts GET requests for `/api/bff/events/options` and `/api/bff/events/{uuid}`, checks the current session and partition, and forwards cancellation to the gateway. The partition grants no permissions. The gateway and services still authorize reads.

Switching weddings or signing out cancels pending queries and clears the client. A new route or partition gets a fresh client. Session loss or partition mismatch (401 or 409) hides private content and prompts a reload. Details must match the requested UUID before rendering. Restoring a page from the browser back/forward cache triggers a reload.

### 10.1 Navigation and routes

| Route | Screen | Key interaction |
|---|---|---|
| `/`, `/login` | Redirect / sign-in | Authorized dashboard or sign-in; no marketing page |
| `/forgot-password`, `/reset-password`, `/verify-email` | Account flows | Safe validation and feedback |
| `/dashboard` | Cross-event authorized overview | Event selector, upcoming events |
| `/events`, `/events/new` | Event list/create | Search, status filters, create |
| `/events/[id]` | Event overview | Details, lifecycle, staff, settings |
| `/events/[id]/guests` | Guest list | Search, filters, add/edit/import/export |
| `/events/[id]/guests/[guestId]` | Guest detail | Contact, attendance, gift history by permission |
| `/events/[id]/groups` | Guest groups/categories | Membership management |
| `/events/[id]/invitations` | Invitations | Create, send, QR, delivery status |
| `/events/[id]/rsvp` | RSVP | Response filters, companion counts |
| `/events/[id]/gifts` | Gifts | Type/status filters, history |
| `/events/[id]/gifts/new` | Gift entry | Cash/physical/other conditional form |
| `/events/[id]/gifts/[giftId]` | Gift detail | Revisions, decisions, attachments |
| `/events/[id]/collection` | Sessions | Staff assignment, session state, fast entry |
| `/events/[id]/verification` | Review queue | Verify/reject/correct, reason, stale version handling |
| `/events/[id]/reports` | Financial reports | Separate currency cards, filters, export jobs |
| `/events/[id]/audit` | Event audit | Authorized filters |
| `/notifications` | Inbox | Read/unread, safe links |
| `/admin/users`, `/admin/roles` | Administration | User status, roles, permissions |
| `/admin/audit`, `/admin/settings` | Platform administration | Policy-scoped audit and configuration |
| `/settings` | Preferences | Theme, language, notification preferences |
| `/rsvp` | Conditional guest response | Scoped token; no general event browsing |

### 10.2 Design system

Proposed palette: burgundy #741F3D, champagne #F1E3CF, soft gold #B48A48, warm white #FCFAF7, charcoal #25232A. Use semantic tokens for surface, text, border, primary, success, warning, danger and focus. Gold/champagne decorative only unless contrast tested. Dark theme uses independently tested semantic tokens. Use legible sans-serif with Khmer-capable fallback; full Khmer/English localization future unless approved. Typography hierarchy: page title 24–28px, section title 18–20px, body 14–16px. Spacing 4px base, 8–24px component gaps. Target WCAG 2.2 AA; keyboard focus, labels, error association, non-color status cues, semantic tables and reduced motion. Proposed mobile breakpoint below 768px; use content-driven layout and test actual devices.

### 10.3 Dashboard wireframe

```text
+------------------+-------------------------------------------+
| WGMS             | Event selector       Notifications  User |
| Dashboard        | Dashboard / Event overview                |
| Events           | Verified USD | Verified KHR | Pending    |
| Guests           | Guest counts | RSVP counts  | Physical   |
| Gifts            | Gift trend (currency filter)              |
| Collection       | Recent activity / Pending review          |
| Reports          | Data refreshed at ...                     |
+------------------+-------------------------------------------+
```

Hide unauthorized metrics, not merely disabled links. Chart currency selector prevents mixed-unit sums. Mobile sidebar becomes drawer; cards stack; tables horizontal scroll or labeled card views. Reports show applied filters, timezone and freshness. Export buttons reflect permissions and job state.

### 10.4 Collection wireframe and interaction

```text
Event: Selected wedding / Session: Open
[Search guest by name or phone]
Selected guest: Name / category
[Cash] [Physical] [Other]
Currency [USD v]    Amount [________]
Notes [____________________________]
[Submit gift]
Pending confirmation / reference / retry status
```

Generate idempotency key when form submission begins; retain it for identical retry after timeout. If payload changes, require new key; if previous outcome unknown, first reconcile by retrying original request. Disable accidental repeated clicks while pending but do not rely on UI for dedupe. On durable acknowledgement show reference and Pending status. Clear form only after acknowledgement; retain search context for next guest. No offline success claim. Verification detail displays original/proposed values side by side, status, reviewer and reason; stale version requires reload.

## 11. Security, privacy and threat model

| Threat | Control / verification |
|---|---|
| Cross-event IDOR | Event-scoped queries, composite constraints, negative tests across reads/writes/exports |
| Privilege escalation | Current permission checks, delegation limits, audit, revoke tests |
| Session/token theft | HttpOnly cookies, CSRF, secure server token storage, rotation and revocation |
| Credential attacks | Argon2id, rate limits, generic errors, secure resets |
| Injection/XSS | DTO allowlists, parameterized Prisma, safe rendering, CSP and headers |
| Duplicate or altered gifts | Transactional idempotency, version checks, immutable revisions, reconciliation |
| Malicious upload | Size/type allowlist, content verification, quarantine and private bucket |
| Export leakage | Reauthorize job and download, short-lived signed URLs, retention and spreadsheet injection mitigation |
| Sensitive telemetry | Redaction, access controls, no guest names/gift amounts/tokens in analytics |
| Service impersonation | Private networking, scoped service credentials, validated actor context |
| Dependency compromise | Lockfile, review, vulnerability/secret scans, controlled updates |
| Resource exhaustion | Pagination, quotas, rate limits, queue backpressure, timeouts |

Use HTTPS, restrictive CORS (BFF means no broad browser access to gateway), security headers, validated redirects, least privilege DB credentials (`ADR-001`: separate logical DBs per persistent service with split `NOCREATEDB` migrator vs DML-only runtime roles) and GCS IAM. Audit logs append-oriented with controlled access and `7-year` financial/audit retention (`90-day` operational notification log retention); redact secrets and unnecessary personal data. Log correlation ID, actor, action, resource, event scope and safe change information. Financial revisions retain necessary values under restricted access; do not duplicate full amounts into general logs. Avoid real guest data in development. **D12 (approved 2026-12-10):** Sensitive export downloads expire after `7 days` and require fresh authorization through the application on each new download request rather than relying on unrevoked bearer signed URLs; uploads are capped at `10 MB` (`JPEG`, `PNG`, `WEBP`, `PDF`). **D10 (approved 2026-12-10):** Early file/mail adapter contracts and private synthetic fixtures support S2/S4/S8 ahead of S9/S10, with real provider integration tested before G4; CSV guest import uses **partial-success** (`name` required, `phone`/`email` optional). Notification email delivery retries up to `5` times with bounded backoff. Validate webhook signatures, replay protection, dedupe and provider-specific event semantics before enabling Resend callbacks.

## 12. File, notification and settings design

File lifecycle: INTENT → UPLOADED → QUARANTINED/READY → DELETED/EXPIRED. Use private bucket, random object keys, no user filename in public path; verify content type, size and checksum at completion, scan before making available. Proposed size/type limits require approval; no executable uploads. Owner service validates association and current scope. Clean orphan objects with scheduled reconciliation, never remove referenced evidence silently.

Notifications are asynchronous and never roll back a successful gift. Template identifiers with safe parameters, user/channel preferences, deduplication key and retry history. In-app notifications are scoped to recipient and event; links reauthorize on open. Security alerts and password reset may override optional marketing-like preferences only under approved policy. Email contains minimal information; no gift totals or private guest details by default. Delivery status distinct from RSVP. Resend domain setup and webhook behavior require provider validation.

Settings ownership: platform settings in User service, event settings in Event, user preferences in User, notification preferences in Notification, allowed upload policy in File, credential/security configuration in Auth/deployment secrets. UI may aggregate views but writes route to authoritative owner. Validate and audit configuration changes. Currency precision changes must not reinterpret historical monetary values. Store timezone per event; date filters use explicit local boundaries converted to UTC.

## 13. Deployment and operations

```mermaid
flowchart LR
  U[Browser] --> DNS[Cloudflare DNS / approved security settings]
  DNS --> V[Vercel Next.js BFF]
  V --> G[Railway gateway HTTPS]
  G --> P[Private Railway service network]
  P --> DB[(PostgreSQL logical databases)]
  P --> Q[Durable broker / jobs]
  P --> S[Private GCS]
  P --> M[Resend]
  V --> O[Sentry]
  P --> O
  V --> A[Privacy-configured Umami]
```

Separate development, staging and production projects, databases, buckets, domains, credentials and signing keys. Vercel preview must never use production data. Gateway is the only public backend ingress; authenticate BFF and user requests. Railway private services use service identities and network restrictions. Cloudflare DNS/TLS/WAF configuration depends on verified hosting compatibility; avoid unsupported proxy assumptions. GCS private bucket with least privilege identity. Resend verified sending domain and SPF/DKIM/DMARC policy. Sentry release tagging and scrubbed errors; Umami excludes sensitive route parameters and financial/guest data.

### 13.1 Environment configuration

| Variable class | Example names | Scope |
|---|---|---|
| Web | AUTH_SECRET, API_GATEWAY_URL | server only |
| API identity | JWT_ISSUER, JWT_AUDIENCE, JWT_SIGNING_KEY / JWKS_URL | issuer signs; validators public keys |
| Persistence | DATABASE_URL | unique per owning service |
| Transport | BROKER_URL, REDIS_URL (optional) | relevant service only |
| Storage | GCS_BUCKET, GCP credential reference | file service only |
| Mail | RESEND_API_KEY, EMAIL_FROM | notification service only |
| Telemetry | SENTRY_DSN, RELEASE_ID, UMAMI config | scoped; scrubbed |
| Runtime | NODE_ENV, PORT, SERVICE_NAME, LOG_LEVEL | per service |

Names are proposed; validate config on startup, document `.env.example` without secrets. Rotate credentials, do not log config values. No production keys in local development or AI prompts.

### 13.2 CI/CD and migration sequence

PR: lint, typecheck, unit tests, service integration tests, API contract compatibility, dependency/secret scans, build, review. Merge: immutable artifacts, staging deploy, per-service migration job, smoke and E2E. Production: approval, backup verification, expand-compatible migration, deploy consumers before new event formats, deploy services and gateway/web in compatible order, monitor and smoke. Rollback application only if schema remains compatible; destructive changes require separate reviewed contract phase and forward-recovery plan. Avoid automatic migration on every replica startup. Git branches and conventional commits follow proposal. Keep deployment evidence and release notes.

### 13.3 Monitoring and recovery

Liveness checks process, readiness checks required dependencies with bounded timeout; no secrets in health responses. Metrics: p95 latency, error rates, DB pool saturation, queue lag, outbox age, dead letters, failed reviews, report reconciliation difference, file failures, email attempts. Alert owners and severity thresholds approved before launch. Correlation IDs propagate browser/BFF/gateway/service/event. Trace redaction and sampling. PostgreSQL backups plus restore exercises; coordinate service restores and replay events/checkpoints to reconcile cross-service consistency. Proposed RPO 24h/RTO 4h as PRD, assess tighter wedding-day needs. Document manual collection contingency: uniquely numbered paper entries, currency and collector recorded, controlled import/reconciliation after restoration, reviewer approval. Not offline synchronization. Run incident playbooks for outage, data mismatch, unauthorized access, queue backlog and credential compromise.

## 14. Non-functional implementation and tests

| PRD target | Design and verification |
|---|---|
| NFR-01 isolation | Deny-by-default guards, event IDs, negative API tests |
| NFR-02 money | Decimal fixtures, concurrency and reconciliation |
| NFR-03 latency | Indexed queries, bounded pages, load tests; proposed p95 reads <500ms and gift submission <1s at agreed workload |
| NFR-04 reliability | Retry, circuit breaking, health checks, outage drills; availability TBD |
| NFR-05 recovery | Restore exercise; proposed RPO/RTO as above |
| NFR-06 accessibility | WCAG 2.2 AA target; keyboard and screen reader tests |
| NFR-07 compatibility | Desktop/tablet/mobile; browser support matrix TBD |
| NFR-08 maintainability | Strict TS, contracts, review, independent migrations |
| NFR-09 scalability | Independent deployments, async exports, load profiling |
| NFR-10 privacy | Redaction, retention approval, private storage |
| NFR-11 observability | Metrics, traces, alerts and operational exercises |
| NFR-12 deployment | Staging, CI, rollback/recovery rehearsal |

Use Jest, Supertest, Playwright, Postman, OWASP ZAP and k6 as proposed tools. Test real PostgreSQL semantics in integration tests; mocks alone cannot establish transaction integrity. Contract tests for service calls/events and provider adapter failure behavior. E2E fixtures include two owners/events, collector, reviewer, viewer and platform admin with no private access. Run concurrency tests for identical idempotency keys, conflicting payloads, simultaneous reviews, correction approval, event closing race and report replay. Test expired/revoked sessions, cross-event lists/counts/downloads, role escalation, token replay, unsafe uploads, spreadsheet injection, signed URL expiry, failed notification and projection lag. Accessibility: labels, focus order, error announcements, contrast, keyboard-only and mobile touch. Performance workload and thresholds finalized with stakeholders; no benchmark result claimed.

