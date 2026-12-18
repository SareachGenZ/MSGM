# Wedding Gift Management System (WGMS)
## Complete Development Plan & Implementation Roadmap

**Version:** 1.0 — Gate G0 approved (2026-12-10 — Dim Sareach)  
**Repository:** `Docs/Plan.md`  
**Baselines:** `Docs/PROJECT_PROPOSAL.md`, `Docs/PRD.md`, `Docs/Design.md` (v1.0)  
**Methodology:** Agile SDLC | **Architecture:** Independently deployable microservices  
**Status:** Sprint 0 and Gate `G0` approved (`2026-12-10`, Dim Sareach); Sprint 1 (`WG-S1-01`) unlocked; no application code or production deployment yet.

## 1. Executive summary and delivery objectives

Deliver the private, authenticated WGMS through tested vertical increments, starting with identity and event isolation, followed by guest administration, gift collection, verification, reporting, and operational readiness. All 24 PRD modules remain in the first-release scope. P0 and P1 designate sequencing rather than optional scope. The completed release must support separate KHR and USD totals, cash and physical gifts, auditable corrections, responsive staff workflows, and secure multi-event administration.

The implementation plan preserves Next.js, Auth.js, NestJS, TypeScript, PostgreSQL, Prisma, Tailwind CSS, shadcn/ui, pnpm, GitHub, Google Antigravity, Vercel, Railway, Cloudflare, Google Cloud Storage, Resend, Sentry and Umami. No public marketing page, payment processing, currency conversion, marketplace, or offline synchronization is introduced. Guest self-service RSVP remains conditional; staff-managed RSVP is required regardless.

The plan uses proposed two-week sprints as planning units, not an approved delivery promise. Under `WG-S0-02` (2026-12-10), Dim Sareach is assigned as Product Owner, Technical Lead, QA & Security Reviewer, and Operations Owner at **20 hours/week** (solo developer, no budget committed yet). Provider plans, target workload capacity, and launch dates remain open pending `WG-S0-06` (`D13`). The sequence must be re-estimated after S0 technical spikes. `Docs/Task.md` and root `AGENT.md` are active baselines synchronized with this plan.

## 2. Baseline and change control

| Baseline | Governs | Handling |
|---|---|---|
| PROJECT_PROPOSAL.md | Vision, scope, technology, methodology | Product owner approves scope changes |
| PRD.md | FR-01–24, BR-01–12, AC-M01–24, AT-01–22, NFR-01–12 | Update requirement and acceptance traceability |
| Design.md | Services, data ownership, APIs, workflows, infrastructure | Technical lead approves architecture changes |
| Plan.md | Sequencing, dependencies, milestones and gates | Replan against capacity and evidence |
| `Docs/Task.md` | Implementation tasks and tracking | Link each task to requirement, design and test |
| `AGENT.md` (root) | AI-assisted development constraints | Follow before autonomous changes |

If baselines disagree, record the conflict, propose a resolution and obtain approval before implementing affected behavior. Do not silently redefine requirements. Use ADRs for significant decisions, GitHub issues for work, pull requests for reviewed changes and a release evidence register for results. Changes involving money, access control, privacy or retention require explicit review.

## 3. Delivery organization and Agile workflow

| Responsibility | Accountable role (proposed) |
|---|---|
| Product scope, priorities, UAT | Product owner / wedding operations representative |
| Architecture, contracts, design decisions | Technical lead |
| Backend, migrations, service integration | Backend engineer(s) |
| Frontend, responsive workflows, accessibility | Frontend engineer(s) |
| Test planning and verification | QA engineer / reviewer |
| Infrastructure, backups, monitoring, releases | DevOps / operations owner |
| Threat review and privacy decisions | Security / privacy reviewer |

Roles may be combined if capacity is limited; financial and security changes still need independent review where practical. No specific people or staffing commitments are assumed.

Sprint planning: review approved requirements, choose capacity-sized vertical stories, record acceptance criteria, dependencies and test evidence. Daily coordination: identify blockers, integration failures and changes to estimates. Mid-sprint: integrate small reviewed PRs rather than holding a large merge. Sprint review: demonstrate working software in a non-production environment against acceptance criteria. Retrospective: record improvements, owners and follow-up. Replenish the backlog after each review; unfinished work remains visible and is not counted as done.

Use GitHub issues and milestones, with statuses Backlog → Ready → In Progress → Review → Testing → Done. Blocked work carries a reason and owner. A story is ready when its scope, permission rules, dependency contracts, validation, acceptance tests and unresolved decisions are clear. No coding task may declare itself done merely because an AI generated code.

## 4. Delivery milestones and critical path

| Milestone | Proposed sprint(s) | Outcome | Gate |
|---|---|---|---|
| M0 | S0 | Approved baseline and risk spikes | G0 |
| M1 | S1–S2 | Repository, CI, local services, authentication and roles | G1 |
| M2 | S3–S4 | Event administration and guest workflows | G2 |
| M3 | S5–S7 | Cash/physical gifts, collection, verification and corrections | G3 |
| M4 | S8–S10 | Reporting, invitations, RSVP, notifications, dashboard, settings and files | G4 |
| M5 | S11–S12 | Integrated security, performance, accessibility and recovery testing | G5 |
| M6 | S13 | Production deployment, UAT approval and handover | G6 |
| M7 | Post-release | Monitoring, support and improvement | G7 |

Fourteen proposed two-week planning units (S0–S13) correspond to a nominal 28-week reference sequence if performed serially at that cadence. This is not an effort estimate or committed schedule. Independent work can overlap after contracts stabilize; limited staffing or unresolved spikes can extend it. Do not promise a wedding-day launch before UAT, recovery and security gates pass.

```mermaid
flowchart TD
  A[Approved scope and technical spikes] --> B[Repository and contracts]
  B --> C[Identity and authorization]
  C --> D[Wedding events and assignments]
  D --> E[Guests and groups]
  E --> F[Gift and collection contracts]
  F --> G[Verification and corrections]
  G --> H[Reporting and reconciliation]
  E --> I[Invitations and RSVP]
  B --> J[File and notification adapters]
  J --> I
  J --> F
  H --> K[Integrated readiness]
  I --> K
  K --> L[Approved production release]
```

The critical path runs through identity, event assignments, guests, gifts, verification, authoritative reconciliation, integrated testing and release approval. Reporting cannot certify financial totals before gift state and correction rules are stable. File and notification adapters can be developed earlier behind reviewed contracts; basic audit and monitoring start at foundation, not at release.

## 5. Sprint implementation plan

### S0 — Initiation, approval and technical feasibility

**Gate:** G0  
**Dependencies:** Baseline documents; stakeholder access  
**Traceability:** FR-01, FR-23, FR-24; NFR-01,04,05,12

Implementation activities:

- Review all FR/BR/NFR and identify contradictions.
- Confirm scope and approval owners.
- Spike Auth.js browser session to NestJS-issued token lifecycle and revocation.
- Spike PostgreSQL service separation and Prisma migrations.
- Evaluate durable broker and outbox delivery including duplicate events.
- Verify provider compatibility, quotas, network topology and backup options.
- Record workload, currency precision, privacy and RSVP decisions or blockers.

**Deliverables:** ADR register, reviewed architecture, compatibility evidence, initial backlog and cost model.

**Exit criteria:** No unresolved security-critical architecture assumption; unresolved noncritical decisions explicitly tracked; no production secrets used.

### S1 — Repository, local orchestration and shared contracts

**Gate:** G1 prerequisite  
**Dependencies:** S0 architecture direction  
**Traceability:** FR-18, FR-23, FR-24; NFR-08,11,12

Implementation activities:

- Initialize GitHub pnpm monorepo and strict TypeScript.
- Scaffold web, gateway and eleven service entry points.
- Configure local Docker PostgreSQL and broker selected by ADR.
- Create distinct service credentials and Prisma migration ownership.
- Establish shared contracts, validation, UI and observability packages.
- Implement gateway correlation IDs, error envelope, health endpoints and CI.
- Create synthetic fixtures and audit event envelope.

**Deliverables:** Reproducible local startup, CI baseline, migration commands, service templates, initial audit and telemetry.

**Exit criteria:** Clean clone installs and builds; each service starts independently; no cross-service DB write access; secret scan and contract checks pass.

### S2 — Identity, users, roles and protected application shell

**Gate:** G1  
**Dependencies:** S1 contracts and identity spike  
**Traceability:** FR-01,02,21,23; AC-M01,02,21,23

Implementation activities:

- Implement Auth service credentials, Argon2id, email verification/reset, session lifecycle and JWT issuance.
- Implement User service profiles, role/permission assignments and deactivation.
- Implement Auth.js BFF with server-side token handling.
- Enforce gateway and service guards.
- Add login, account recovery, users and permissions screens.
- Record authentication and permission audit events.
- Test negative paths and revocation.

**Deliverables:** Protected app shell, account administration, permission matrix, auth contract and automated tests.

**Exit criteria:** AT-01 and AT-15 identity/isolation prerequisites tested with synthetic resources; role escalation, token expiry, revocation, CSRF and rate limiting checked; no private tokens exposed to browser.

### S3 — Wedding events, details and event-level assignments

**Gate:** G2 prerequisite  
**Dependencies:** S2 authenticated identity  
**Traceability:** FR-04,05; AC-M04,05

Implementation activities:

- Implement event lifecycle, owner assignment provisioning and reconciliation.
- Event metadata, timezone and settings.
- Enforce permissions on every event operation.
- Create event list, details, create/edit, archive controls and event selector.
- Clear cached event data on context change.
- Audit transitions and assignments.

**Deliverables:** Multi-event CRUD, event settings, assignment APIs and lifecycle tests.

**Exit criteria:** Owner A cannot access owner B event; incomplete assignment provisioning is not visible; archived event restrictions; AT-22 cache isolation.

### S4 — Guest administration, categories and groups

**Gate:** G2  
**Dependencies:** S3 event and assignment API  
**Traceability:** FR-06,07; AC-M06,07

Implementation activities:

- Implement guest records, event-scoped search, categories and groups.
- Duplicate hints.
- Attendance data and archival.
- CSV preview, validation and approved import policy.
- Authorized guest export.
- Guest list, forms, details and group summaries.
- Test pagination, mobile search and formula escaping.

**Deliverables:** Guest service and screens, import/export flow, search index plan, test fixtures.

**Exit criteria:** Guest references validated against event; no unrelated guest leakage; AT-10 and AT-22; approved CSV policy implemented.

### S5 — Gift records, cash and physical gift submission

**Gate:** G3 prerequisite  
**Dependencies:** S4 guest identity; reviewed gift/session contracts  
**Traceability:** FR-10,11,12; AC-M10,11,12

Implementation activities:

- Implement authoritative Gift service, exact decimals and configured currencies.
- Immutable revisions, reference IDs and idempotency.
- Implement basic session creation/assignment contract with Collection service.
- Implement gift listing and entry forms for cash and physical gifts.
- Retain attachment references behind File contract.
- Validate event, guest, session, staff and state.
- Transactional outbox.
- Audit creation.

**Deliverables:** Gift submission vertical slice, monetary fixtures, idempotent API and mobile forms.

**Exit criteria:** AT-02,03,06,18; duplicate replay creates one effective record; no floating-point money; pending gifts excluded from verified totals.

### S6 — Collection sessions and verification

**Gate:** G3 prerequisite  
**Dependencies:** S5 gift authority  
**Traceability:** FR-13,14; AC-M13,14

Implementation activities:

- Complete collection sessions and staff assignments.
- Enforce open/closed state and validate concurrent transitions.
- Reviewer queue and review requests.
- Gift service commits authoritative approve/reject transition using expected version and audit/outbox.
- Implement collection overview and review UI.
- Session summaries and correction-required resubmission.

**Deliverables:** Collection and verification APIs, staff and reviewer UI, audit evidence.

**Exit criteria:** AT-04,05,14; one concurrent decision wins; collector cannot self-approve absent approved exception; unauthorized assignments denied.

### S7 — Corrections, transaction history and financial integrity

**Gate:** G3  
**Dependencies:** S6 verified gift workflow  
**Traceability:** FR-15,18; AC-M15,18; NFR-02

Implementation activities:

- Implement correction request and approval with immutable revision history.
- Preserve prior approved value until correction approval.
- Implement history filters and audit queries.
- Strengthen outbox retries, deduplication and failure recovery.
- Add authoritative per-currency reconciliation endpoint.
- Exercise event/session closure races and retry scenarios.

**Deliverables:** Correction workflow, history views, reconciliation baseline and integrity suite.

**Exit criteria:** AT-07 and Audit replay pass. Verified records cannot be silently edited or deleted. Original audit history is retained and exact totals match the authoritative ledger.

Dim Sareach approved the AT-09 schedule on 2026-12-18. Test Reporting deduplication in S8 and Notification deduplication in S9. Both remain mandatory for release. Audit replay alone does not satisfy AT-09.

### S8 — Reporting, exports and dashboard

**Gate:** G4 prerequisite  
**Dependencies:** S7 authoritative gift events  
**Traceability:** FR-03,16,22; AC-M03,16,22

Implementation activities:

- Build Reporting service projections, inbox/checkpoints, replay and reconciliation.
- Build event, category, staff and date reports.
- Separate verified/pending/rejected and physical estimates.
- Generate PDF, CSV and Excel asynchronously with authorized download.
- Show projection freshness.
- Dashboard counts and charts with permission-aware caching.

**Deliverables:** Report service, dashboard and export jobs with audit events.

**Exit criteria:** AT-06,09,13,16; report sums equal authoritative totals after reconciliation; no mixed-currency total or stale cross-event display.

### S9 — Invitations, RSVP and notification delivery

**Gate:** G4 prerequisite  
**Dependencies:** S4 guest records; adapter contracts; approved RSVP policy  
**Traceability:** FR-08,09,17; AC-M08,09,17

Implementation activities:

- Implement invitation references, QR, delivery status and cancellation.
- Staff-managed RSVP and attendance counts.
- If approved implement scoped external token flow with expiry and revocation.
- Implement Notification service preferences, in-app and Resend email, verified webhooks and bounded retries.
- Connect authentication emails and gift workflow events.
- Build invitation/RSVP screens.

**Deliverables:** Invitation and RSVP flows, email adapter, notification center and delivery tests.

**Exit criteria:** AT-08,11 (conditional),09; provider outage does not roll back gift; no invitation token exposes unrelated data; staff-managed RSVP works.

### S10 — Private files, settings and extended integration

**Gate:** G4  
**Dependencies:** S8 exports and S9 notifications; GCS access  
**Traceability:** FR-19,20,24; AC-M19,20,24

Implementation activities:

- Implement File service private GCS metadata, upload validation, signed URL authorization and lifecycle.
- Integrate wedding and physical gift images and report downloads.
- Finish platform and event settings, currency/date/language preferences, notification and upload configuration.
- Complete role-aware navigation and administration.
- Integrate audit export and monitoring coverage.

**Deliverables:** Private file workflows, settings screens, full feature integration.

**Exit criteria:** AT-12,13,20,21; file access rechecked on download; private objects and telemetry redaction verified; all 24 modules demonstrated.

### S11 — Integrated testing, security and accessibility

**Gate:** G5 prerequisite  
**Dependencies:** G4 feature integration  
**Traceability:** NFR-01,02,06,07,08,10; all FR

Implementation activities:

- Run complete AC-M01–24 and AT-01–22 suite with conditional tests documented.
- Perform real PostgreSQL concurrency and event replay tests.
- Run Playwright mobile/desktop, keyboard and screen-reader critical flow checks.
- Test access control, reset/session security, unsafe uploads, input validation and dependency scans.
- Resolve defects and re-run regression.

**Deliverables:** Test register, threat review, accessibility findings, release candidate.

**Exit criteria:** All critical cases pass; no unresolved critical security defects; approved risk handling for lesser issues; no false pass for skipped cases.

### S12 — Performance, staging operations and recovery rehearsal

**Gate:** G5  
**Dependencies:** S11 stable release candidate; approved workload and recovery targets  
**Traceability:** FR-24; NFR-03,04,05,09,11,12

Implementation activities:

- Provision isolated staging.
- Configure Vercel, Railway, Cloudflare, PostgreSQL, GCS, Resend, Sentry and Umami.
- Run k6 workload tests, query profiling and queue recovery.
- Test backups and coordinated restore/replay.
- Simulate venue outage, manual numbered collection and reconciliation.
- Rehearse migrations and rollback/forward recovery.
- Approve alert thresholds and runbooks.

**Deliverables:** Load and restore evidence, staging smoke results, operational readiness checklist.

**Exit criteria:** AT-17 and NFR-03,04,05,09,11,12 assessed against approved targets; documented incident owners; no production data in staging.

### S13 — UAT, production release and handover

**Gate:** G6  
**Dependencies:** G5 and stakeholder approval  
**Traceability:** All FR, AC-M, AT and NFR

Implementation activities:

- Conduct UAT with owner, administrator, collector, reviewer and viewer.
- Validate real operational procedures using synthetic or approved data.
- Configure production accounts, secrets, DNS and verified email domain.
- Verify backup and migration compatibility.
- Deploy approved artifacts in dependency order.
- Run production smoke checks.
- Monitor and hand over support documentation.

**Deliverables:** Approved release, deployment evidence, UAT signoff, support runbook and release notes.

**Exit criteria:** All required scope accepted; operational and security approval; rollback triggers defined; no launch with unresolved critical blockers.

## 6. Workstream implementation strategy

### 6.1 Repository and development environment

Use `apps/web`, `apps/gateway` and one application directory for each of the eleven domain services specified in Design.md. Every backend service gets its own entry point, environment validation, Docker build, health endpoints, test suite and deployment configuration. Persistent services get separate Prisma configuration, credentials, migrations and seed fixtures. Shared packages contain contracts, API clients, UI primitives, validation and observability utilities, not cross-service business repositories.

Local onboarding: install approved pinned Node.js and pnpm versions; clone repository; install with frozen lockfile; copy documented example configuration; start local infrastructure; run service-specific migrations and synthetic seeds; start the gateway, services and web app; execute smoke tests. Record exact commands in README after verifying them. Never put production credentials into source, local fixtures or AI prompts. CI must reproduce the documented install and build process.

### 6.2 Backend delivery sequence

| Deployment unit | Foundation / implementation | Integration evidence |
|---|---|---|
| Gateway | S1–S2 | Routes, limits, identity checks, correlation IDs, error contract |
| Authentication | S2, email integration S9 | Token issuance, revocation, reset and verification |
| User and Authorization | S2–S3 | Role permissions, assignment isolation, disable access |
| Wedding Event | S3 | Lifecycle, provisioning and archive restrictions |
| Guest Management | S4 | Scoped search, group membership, CSV validation |
| Gift Management | S5–S7 | Decimal accuracy, authoritative state, idempotency, concurrency |
| Collection and Verification | S5–S7 | Session validation, reviewer queue and correction requests |
| Reporting | S8 | Projections, snapshots, replay and export authorization |
| Invitation and RSVP | S9 | Delivery and response state, conditional external token |
| Notification | Adapter from S2; full S9 | In-app, provider retry and delivery evidence |
| File Management | Contract S1; adapter before S8; full S10 | Private object lifecycle and signed access |
| Audit Log | Foundation S1; incremental through S10 | Append-oriented history and redaction |

Build each endpoint with request validation, permission checks, resource ownership, bounded pagination where applicable, consistent error semantics, OpenAPI documentation and tests. Do not add a cross-service database join for convenience. For required synchronous decisions use authoritative APIs with bounded timeouts and fail closed on unknown access. For side effects use outbox-backed durable events, versioned contracts and idempotent consumers. Avoid circular synchronous dependencies, particularly Gift and Collection. Require explicit service authentication and correlation identifiers on internal calls.

### 6.3 Database implementation strategy

1. Review service-owned entity models and invariants from Design.md; turn logical Prisma model specifications into executable schemas only after field and currency decisions are approved.
2. Provision independent logical databases or approved equivalent isolation with service-scoped credentials; prove that one service cannot read/write another service's private persistence.
3. Implement migration history and synthetic seed datasets separately per service. Include two events owned by separate users and permission variants for collector, reviewer, owner, viewer and platform admin.
4. Implement constraints, indexes and transactional updates for uniqueness, idempotency, version checks, effective gift revisions, outbox and inbox deduplication.
5. Exercise migrations on clean and populated staging databases; use expand/contract patterns for breaking schema changes, and run migration jobs once rather than on every replica startup.
6. Establish pooling, backups, restore testing, service-specific retention and coordinated recovery. After restoration reconcile outbox, inbox, projection checkpoints and authoritative gift totals.

Financial data is never represented with binary floating-point calculations. Use the approved decimal precision and canonical decimal strings at API boundaries. KHR and USD remain separate, and estimated physical gift value does not enter verified cash totals. Correction approval creates a new revision without destroying the previous record. Database transaction and concurrency behavior must be tested against real PostgreSQL, not mocks alone.

### 6.4 Frontend and UI/UX delivery

| Sprint | Frontend surfaces | Critical UX evidence |
|---|---|---|
| S1–S2 | Design tokens, layout, login, reset, profile, users and roles | Keyboard navigation, secure session states, responsive shell |
| S3–S4 | Event selector, event details, guest list/forms, CSV preview, groups | Event cache isolation, clear validation, pagination |
| S5–S7 | Fast guest lookup, cash/physical forms, sessions, review queue, history | Mobile entry, explicit currency, safe retry, concurrent-review conflict |
| S8 | Dashboard, reports, charts, export status | Native currency display, freshness, authorized download |
| S9 | Invitation, RSVP, notification center | Status labels, conditional RSVP privacy, delivery error visibility |
| S10 | Files, settings, administration, audit | Private upload feedback, permission-aware navigation |
| S11–S13 | Cross-page polish, accessibility, UAT | Responsive and assistive-technology tests, operational feedback |

Use the Design.md wedding-inspired palette, light/dark themes, consistent semantic statuses, shadcn/ui components, Tailwind tokens, React Hook Form and Zod. Use TanStack Query for server state and event-scoped cache keys, TanStack Table for management grids, Recharts for charts, Lucide icons for controls. Centralize API error handling and avoid browser exposure of tokens. Design loading, empty, validation, forbidden, expired-session, network failure and retry states for every critical workflow. Never rely on hidden navigation as authorization. Use a stable idempotency key for retries of the same submission; a changed payload requires a new operation. Clear event-specific queries and pending UI data when switching events.

### 6.5 Financial and event-driven consistency plan

Gift Management is the sole authority for effective verified amount and gift state. Collection and Verification owns sessions, assignments and workflow requests; it must not mutate financial state through direct database access. A collection session validation call from Gift may not call back into Gift. Gift commits approved transitions, revision, audit information and outbox record atomically as appropriate to the approved contract. Reporting consumes the event stream idempotently; stale projections are labeled, and reconciliation compares against authoritative totals. Notification and audit delivery failures are monitored and retried without rolling back a committed gift. Select a durable transport in S0 after reliability and operational analysis; Redis is not financial authority. If Redis/BullMQ is selected for jobs, define persistence, retry and failure recovery separately.

### 6.6 Security implementation across sprints

Security is a workstream from S0 rather than a final sprint. S0 reviews threat model, identity lifecycle, provider trust boundaries and privacy decisions. S1 enables secret scanning, dependency scanning, strict environment separation and redacted logging. S2 implements credential hashing, secure cookies, CSRF protection where applicable, rate limiting, JWT validation and revocation. S3–S10 implement event isolation and deny-by-default resource permissions per operation, private file handling, audit records and safe export. S11 performs cross-service negative tests, OWASP ZAP in authorized staging, dependency review and remediation. S12 verifies operational controls, secret rotation and incident playbooks. S13 requires security signoff before production.

No secrets, raw tokens, contact details or sensitive financial payloads in diagnostic telemetry. Super administrators do not have default access to private gift records under the baseline design. Any exception must follow approved policy and be audited. No test bypasses may remain active in deployed environments.

## 7. Requirements-to-sprint traceability

| Requirement | Primary sprint(s) | Module acceptance |
|---|---|---|
| FR-01 — Authentication and Authorization | S2 | AC-M01 |
| FR-02 — User Management | S2 | AC-M02 |
| FR-03 — Dashboard and Analytics | S8 | AC-M03 |
| FR-04 — Wedding Event Management | S3 | AC-M04 |
| FR-05 — Wedding Information Management | S3 | AC-M05 |
| FR-06 — Guest Management | S4 | AC-M06 |
| FR-07 — Guest Group and Category Management | S4 | AC-M07 |
| FR-08 — Invitation Management | S9 | AC-M08 |
| FR-09 — RSVP Management | S9 | AC-M09 |
| FR-10 — Gift Management | S5 | AC-M10 |
| FR-11 — Cash Gift Management | S5 | AC-M11 |
| FR-12 — Physical Gift Management | S5 | AC-M12 |
| FR-13 — Gift Collection Management | S5–6 | AC-M13 |
| FR-14 — Gift Verification and Confirmation | S6–7 | AC-M14 |
| FR-15 — Gift Transaction History | S7 | AC-M15 |
| FR-16 — Financial Summary and Reporting | S8 | AC-M16 |
| FR-17 — Notification Management | S2,9 | AC-M17 |
| FR-18 — Audit Logs and Activity Tracking | S1–10 | AC-M18 |
| FR-19 — System Settings | S3,10 | AC-M19 |
| FR-20 — File and Image Management | S1,8,10 | AC-M20 |
| FR-21 — Role and Permission Management | S2–3 | AC-M21 |
| FR-22 — Export and Document Generation | S4,8,10 | AC-M22 |
| FR-23 — Security and Access Management | S0–13 | AC-M23 |
| FR-24 — System Monitoring and Error Tracking | S1–13 | AC-M24 |

All BR-01–12 rules must be mapped to affected stories and tests from PRD section 5. No rule is retired by sequencing. Each requirement has implementation evidence, automated test identifiers, review status and UAT result recorded in the release register. Module acceptance scenarios and cross-module tests are distinct; passing one does not imply the other passed.

## 8. Testing and quality assurance plan

| Test layer | Tool / approach | Execution |
|---|---|---|
| Unit | Jest, deterministic decimal and state fixtures | Every PR |
| Integration | Jest/Supertest, real isolated PostgreSQL, provider test adapters | Affected PR and staging |
| API / contracts | OpenAPI validation, Supertest, Postman collections, event schema tests | Every contract change |
| E2E | Playwright with synthetic user roles and events | Staging and critical PRs |
| Security | Negative permission tests, dependency/secret scans, OWASP ZAP | PR checks; full authorized staging run S11 |
| Performance | k6, query profiling and queue lag metrics | S12 and major workload changes |
| Accessibility | Automated checks plus keyboard/screen reader/manual contrast review | Each UI story and S11 |
| Recovery | Isolated backup restoration, event replay and reconciliation | S12 and scheduled operational drills |
| UAT | Stakeholder scripts for real workflows, synthetic or approved records | S13 |

### 8.1 Cross-module acceptance execution

| Test | Verification evidence | First execution target |
|---|---|---|
| AT-01 | Cross-event gift read denied; no leaked fields | S5, repeat S11 |
| AT-02 | Identical retry returns same gift and one contribution | S5 |
| AT-03 | Changed payload with reused key conflicts | S5 |
| AT-04 | Concurrent reviewers yield one valid transition | S6 |
| AT-05 | Self-verification denied absent approved exception | S6 |
| AT-06 | Native currency totals and pending/physical exclusion | S5, S8 |
| AT-07 | Correction changes effective total only on approval | S7 |
| AT-08 | Email outage does not undo committed gift | S9 |
| AT-09 | Duplicate event produces one consumer effect | S7–S9 |
| AT-10 | Invalid CSV rows and spreadsheet formula injection handled | S4, S8 |
| AT-11 | Revoked external RSVP reference denied (conditional) | S9 |
| AT-12 | Expired signed URL fails; renewal requires authorization | S10 |
| AT-13 | Revoked assignment blocks export download | S8, S10 |
| AT-14 | Archived event blocks gift submission | S6 |
| AT-15 | Disabled account loses protected access per approved contract | S2 |
| AT-16 | Projection freshness and reconciliation verified | S8 |
| AT-17 | Restore meets approved RPO/RTO and integrity requirements | S12 |
| AT-18 | Network interruption and retry produce no duplicate gift | S5 |
| AT-19 | Keyboard-only critical workflow succeeds | S11 |
| AT-20 | Invalid/oversize upload rejected without public artifact | S10 |
| AT-21 | Errors and analytics redact sensitive fields | S10–S11 |
| AT-22 | Event switch during fetch never exposes previous event data | S3–S4, S11 |

Execute all applicable AT cases again at integrated readiness; record conditional AT-11 as not applicable only if external RSVP is explicitly excluded. Do not mark unexecuted cases as passing. For each test store environment, commit SHA, fixture version, expected and actual results, date, reviewer and defect references. Retest fixed issues plus affected regression cases.

### 8.2 Non-functional acceptance targets

| PRD ID | Proposed target or required evidence | Gate |
|---|---|---|
| NFR-01 | Zero unauthorized cross-event access in negative tests | G1–G5 |
| NFR-02 | Exact monetary calculations and reconciliation | G3–G5 |
| NFR-03 | Proposed p95 reads <500 ms; gift submission <1 s at approved workload, excluding external network latency | G5 |
| NFR-04 | Health, bounded retries, outage and contingency drills; availability target TBD | G5 |
| NFR-05 | Proposed RPO 24h, RTO 4h; assess tighter wedding-day needs | G5 |
| NFR-06 | WCAG 2.2 AA target for critical workflows, with documented checks | G5 |
| NFR-07 | Approved desktop/mobile browser matrix | G5 |
| NFR-08 | Strict TypeScript, review, tests, API and migration docs | All gates |
| NFR-09 | Independent scaling, pagination and async exports under approved workload | G5 |
| NFR-10 | Approved retention, private files, data minimization and redaction | G5 |
| NFR-11 | Metrics, correlation, alerts and assigned incident owners | G5 |
| NFR-12 | Environment isolation, reviewed migrations and recovery rehearsal | G5–G6 |

These are baseline proposed targets, not measurements or guarantees. Determine concurrency, peak submissions, dataset sizes, report workload, availability, file limits, network assumptions and browser versions in S0/S12. Compare observed staging results to approved thresholds. If a target is missed, investigate bottlenecks and re-test; do not redefine the target without approval.

## 9. CI/CD and GitHub delivery workflow

Use main for production-ready code, develop for integration if retained by the team, feature/*, fix/*, hotfix/* and release/* branches. Conventional commit prefixes: feat, fix, docs, refactor, test, security and chore. Protect production and integration branches; require reviewed PRs and passing checks. No direct production pushes by coding agents.

PR pipeline: install frozen dependencies; lint and typecheck; validate contracts; run unit and affected integration tests; validate Prisma migrations; scan dependencies and secrets; build affected applications; require review. Merge pipeline: build versioned artifacts tied to commit SHA, deploy to staging, run migration jobs in dependency order, perform smoke and end-to-end tests. Release pipeline: collect approval, backup evidence and compatibility check, promote reviewed artifacts, run expand-compatible migrations, deploy compatible consumers before new event producers, then gateway and frontend as appropriate; run smoke tests and monitor.

Rollback criteria include unauthorized access, duplicate effective gifts, reconciliation mismatch, sustained critical errors, failed migrations or critical workflow failure. Stop the rollout and notify incident owner. Roll back application artifacts only when compatible with migrated schema and event contracts; otherwise follow reviewed forward-recovery procedure. Do not discard committed gifts or restore blindly over newer records. Document the incident, verify authoritative amounts and resume only after approval.

## 10. Infrastructure and deployment plan

| Provider | Work to complete | Verification |
|---|---|---|
| Vercel | Next.js BFF, server-only environment, preview isolation | HTTPS, login flow, no production data in previews |
| Railway | Gateway and independent NestJS services, private networking, health checks | Restricted ingress, service authentication, restart and readiness tests |
| PostgreSQL | Service databases, roles, pools, migrations, backups | Isolation tests and restore evidence |
| Cloudflare | Domain, DNS, compatible TLS and approved WAF policy | DNS/TLS and routing smoke tests; no assumed unsupported proxy |
| Google Cloud Storage | Private bucket, scoped IAM, signed URLs, lifecycle | Upload validation and access expiry tests |
| Resend | Verified sending domain, approved SPF/DKIM/DMARC, templates | Delivery and webhook validation, retry test |
| Sentry | Frontend/backend release tagging, scrubbed errors, alerts | Synthetic errors captured without private payloads |
| Umami | Privacy-configured application usage metrics | No names, contact details, gift amounts or sensitive route parameters |
| Broker / jobs | ADR-selected durable transport, retry and dead-letter policy | Replay, deduplication, outage and backlog recovery |

Development, staging and production use separate accounts/projects or approved isolation, databases, credentials, signing keys and buckets. Production access is least privilege; credentials are rotated and managed in provider secret facilities. Validate selected provider plan limits, regional/network requirements, runtime compatibility, pricing and backup functionality before procurement. No live infrastructure has been provisioned or verified by this plan.

## 11. Google Antigravity AI-assisted development workflow

Before coding, read the proposal, PRD, Design, Plan, Task and AGENT files. Select one approved task, inspect the affected code and contracts, identify dependencies and permission boundaries, propose a small implementation approach, and identify test cases. If a requirement or security rule is ambiguous, record the blocker and request a decision rather than inventing business behavior.

Implement narrowly scoped changes on a feature branch. Generate migrations only for the owning service; never reset shared or production databases. Run targeted lint/typecheck/tests and then relevant integration checks; inspect outputs rather than claiming success. Review diff for secret exposure, permissions, cross-event leakage, incorrect money handling, unsafe logging, unexpected dependencies and unrelated changes. Update documentation and task status with actual evidence, then open a PR for human review. Do not merge or deploy without approved workflow. Do not treat agent-generated code or summaries as verification. Root `AGENT.md` specifies detailed repository rules and task execution templates.

## 12. Project risks, dependencies and mitigations

| Risk | Impact / mitigation | Proposed owner |
|---|---|---|
| Service complexity and hosting cost | S0 cost/topology spike; standardized templates and local orchestration | Technical lead / operations |
| Auth.js/NestJS integration mismatch | Proof of concept for session/token lifecycle before dependent features | Technical lead |
| Duplicate or inconsistent gifts | Idempotency, exact decimals, versioned transitions, outbox and reconciliation | Backend / QA |
| Wedding-day network interruption | Venue test, safe retries, numbered manual contingency and reviewed reconciliation; no offline sync | Operations / product |
| Data exposure | Negative tests, private storage, permission checks, telemetry redaction | Security reviewer |
| Provider outage or limits | Bounded retries, queue lag alerts, capacity validation and documented fallback | Operations |
| Late scope expansion | Baseline change review and capacity re-estimation | Product owner |
| AI-generated defects | Human review, reproducible tests, dependency scans | Technical lead / QA |
| Delayed account/domain access | Provision and verify in parallel with early development | Operations |
| Recovery gaps | Restore rehearsal, agreed objectives, coordinated replay | Operations / QA |

Track probability, impact, owner, trigger, mitigation due date and current status in the project risk register. Reassess each sprint. Escalate risks affecting financial integrity, access control or wedding-day availability immediately to the accountable owner. Required dependencies include approved domain and hosting access, test email sender, storage IAM, service credentials, representative synthetic data, decision owners and review capacity.

## 13. Budget, capacity and decision register

No confirmed budget, staffing or launch date exists. Estimate engineering, QA, architecture, operations, review and maintenance effort after S0; record optimistic/likely/pessimistic assumptions and available weekly capacity. Estimate infrastructure from frontend usage, independent backend service resources, PostgreSQL storage/compute/backups, broker or job resources, object storage and egress, email volume, monitoring retention, domain and contingency. Separate one-time setup, monthly operating expenses and labor. Verify actual provider quotations before purchase; establish cost alerts and ownership. No unverified prices or spending commitments are asserted.

| Decision | Required before | Approved G0 Baseline (2026-12-10 — Dim Sareach) |
|---|---|---|
| Team size, budget, schedule | G0 planning approval | Solo developer (`20 hrs/wk`, Dim Sareach); provisional `<= $105/mo` prod budget cap (no purchase yet); 2-week reference sprints |
| Provider topology, versions and broker | S1 | `WG-S0-06`, `ADR-001` (one PG cluster/env, logical DBs, split roles), `ADR-003` (RabbitMQ AMQP 0-9-1 + Outbox/Inbox); `Node >= 22.18.0` (`v26.15.0` verified) |
| Token lifetimes and revocation | S2 | `ADR-002`: opaque Auth.js BFF cookie + server token store, EdDSA JWKS, `10m` access / `7d` refresh TTLs, `0s` sensitive-action revocation; admin/invite-only registration (`D03`) |
| Event timezone, lifecycle and reopen authority | S3 | Default `Asia/Phnom_Penh` (per-event configurable); owner or delegated event admin reopen/cancel with audit reason (`D07`) |
| Guest required fields and CSV import policy | S4 | Guest `name` required, `phone`/`email` optional; CSV **partial-success** (`D10`) |
| Currency precision/limits, session policy, self-review exception | S5–S6 | `KHR` `0` dec (max `400,000,000`); `USD` `2` dec (max `100,000.00`); active session required; **self-review denied** (`D08`) |
| Export retention and file type/size limits | S8–S10 | `10 MB` max (`JPEG`/`PNG`/`WEBP`/`PDF`); `7-day` export expiry + fresh download authorization (`D12`) |
| External RSVP and token expiry | S9 | Staff-only RSVP retained; external guest self-service RSVP deferred (`D11`) |
| Notification retry limits, audit retention and legal obligations | S9–S12 | Max `5` email retries; `90-day` notification logs; `7-year` financial/audit retention; Resend Free `100/day` batching initially |
| Workload, availability, browser matrix and RPO/RTO | S12, provisional at S0 | `<= 5,000` guests & `<= 20` concurrent staff/event; `RPO 24h / RTO 4h`; Chrome/Safari/Edge/iOS+Android latest 2 versions (`D13`) |
| Production release and support coverage | G6 | Pre-deploy go/no-go separated from post-deploy `G6` acceptance (`D14`); independent review flagged before `G5`/`G6` |

Full Khmer/English localization remains future scope unless approved as a change; configurable language preferences stay in initial scope. Never interpret a draft recommendation as authorization to incur costs or deploy.

## 14. Release gates and Definition of Done

| Gate | Required evidence | Approval role |
|---|---|---|
| G0 | Baselines reviewed, risk spikes, critical decisions and backlog | Product owner + technical lead |
| G1 | Reproducible environment, CI, identity and authorization tests | Technical lead + security reviewer |
| G2 | Multi-event and guest workflows, isolation and import tests | Product + QA |
| G3 | Cash/physical, verification, corrections and exact reconciliation | Product + technical + QA |
| G4 | All required modules integrated; reports, exports, notifications, files and settings tested | Product + QA |
| G5 | Integrated test register, security review, performance, accessibility and recovery evidence | QA + security + operations |
| G6 | UAT signoff, production backup, migration/rollback plan, smoke tests and support ownership | Product + technical + operations + security |
| G7 | Incident review, maintenance backlog, monitoring and periodic recovery checks | Operations + product |

Story-level done: approved acceptance criteria met; reviewed code merged through required checks; server-side validation and authorization implemented; service data ownership respected; relevant automated tests pass with recorded output; docs and migration notes updated; accessibility and error states reviewed; no unresolved critical defects; task links to evidence. Release-level done: all required initial scope accepted, conditional behavior explicitly decided, critical security and financial tests pass, approved NFRs met or formally resolved without bypassing critical requirements, tested recovery and incident procedures, production smoke checks and stakeholder signoff. No gate is currently passed merely by writing this plan.

## 15. Production launch checklist

- [ ] Approve UAT, security review, release scope and measurable operational targets.
- [ ] Confirm domain, TLS, provider plans, service ingress and least-privilege credentials.
- [ ] Verify production backups and recent restore drill against approved objectives.
- [ ] Confirm migrations, compatible contracts, artifact versions and rollback/forward-recovery steps.
- [ ] Verify monitored health endpoints, alerts, on-call ownership and redacted telemetry.
- [ ] Test login, owner event access, guest lookup, gift submission, verification and authorized report using controlled smoke data.
- [ ] Reconcile native currency totals and confirm no duplicate or pending amounts enter verified totals.
- [ ] Confirm invitation/email delivery and private file access where enabled.
- [ ] Confirm manual contingency supplies and trained collection/review staff.
- [ ] Record deployment evidence, release notes, known limitations and approval.

## 16. Maintenance and continuous improvement

After release, review errors, latency, queue lag, reconciliation differences, storage/email failures, database saturation and access anomalies using approved alert policies. Assign incident severity and owner; preserve evidence and contain unauthorized access. For venue outages use numbered manual records with guest reference, currency, amount, collector and time; restrict access, enter records through authorized recovery workflow, deduplicate and obtain reviewer approval. This is manual contingency, not automated offline synchronization.

Proposed maintenance cadence: daily automated health/backup checks during active operations, weekly dependency and incident review, monthly capacity/cost and access review, periodic restore and key rotation exercises at approved intervals, and pre-event operational readiness review. Cadences require operations approval. Use future sprints for approved improvements such as full Khmer/English localization, QR check-in, seating, messaging integrations and offline synchronization; none are silently added to first release.

## 17. Documentation deliverables and handover

Maintain README onboarding and local commands; per-service OpenAPI contracts and event schema registry; ADRs; Prisma migrations and synthetic seeds; environment example files; deployment manifests; threat model; access matrix; test register; backup/restore and incident runbooks; operator guide; release notes; and known limitations. Each document has an owner, version and review status. Keep diagrams synchronized with actual deployed topology rather than treating planned diagrams as deployment evidence.

`Docs/Task.md` decomposes each sprint into task identifiers, PRD traceability, dependencies, priority, acceptance criteria, and evidence fields. Root `AGENT.md` defines coding agent rules, architectural guardrails, allowed workflows, and review expectations.

## 18. Approval and current project status

| Approver | Role / Assigned Owner | Status |
|---|---|---|
| Product owner | Dim Sareach | **Gate G0 Approved (2026-12-10)** — S0 tasks `WG-S0-01`–`08` complete |
| Technical lead | Dim Sareach | **Gate G0 Approved (2026-12-10)** — `ADR-001`–`003` approved |
| QA / security reviewer | Dim Sareach | **Gate G0 Approved (2026-12-10)** — independent review flagged for `G5`/`G6` |
| Operations owner | Dim Sareach | **Gate G0 Approved (2026-12-10)** — provisional `D13` baseline recorded (no spend committed) |

All six baseline documents (`Docs/PROJECT_PROPOSAL.md`, `Docs/PRD.md`, `Docs/Design.md`, `Docs/Plan.md`, `Docs/Task.md`, and root `AGENT.md`) plus `Docs/WG-S0-01-readiness.md`, `Docs/WG-S0-06-provider-compatibility.md`, and `Docs/architecture/ADR-001`–`003` are synchronized with **Gate `G0` passed (`2026-12-10`)**. Sprint 1 (`WG-S1-01`) is unlocked; no application code, paid infrastructure, or production deployment has been executed yet.

**Final objective:** deliver a secure, auditable and maintainable Wedding Gift Management System through incremental, evidence-based development, preserving all approved initial-release requirements and refusing to compromise financial integrity or event-level privacy for schedule convenience.
