# Wedding Gift Management System (WGMS)
## Complete Development Task Backlog and Execution Checklist

**Version:** 1.0 — Gate G0 approved (2026-12-10 — Dim Sareach)  
**Repository:** `Docs/Task.md`  
**Baselines:** `Docs/PROJECT_PROPOSAL.md`, `Docs/PRD.md`, `Docs/Design.md`, `Docs/Plan.md` v1.0, `AGENT.md` (root)  
**Status:** Sprints 0 through 9 are accepted locally. Gates `G0` through `G3` are approved. Sprint 10 is active with WG-S10-02 in review. [PR #4](https://github.com/SareachGenZ/WSGM/pull/4) merged work from WG-S3-03 through WG-S5-07 into main at `06afd85`. [PR #5](https://github.com/SareachGenZ/WSGM/pull/5) merged at `8e98b3f` after CI passed.

## 1. Execution rules

Use this backlog with Google Antigravity and GitHub Issues. Each task is a proposed work package, not a fixed effort estimate. Keep the 24 modules in scope; P0 means critical foundation and P1 means later required feature, not optional release scope. Conditional external RSVP requires explicit approval. Use the sprint references below for inherited traceability; detailed feature requirements remain in PRD.md and API names in Design.md. Do not change architecture, financial rules, access policy or provider spending without approval.

Task status: Backlog → Ready → In Progress → Review → Testing → Done; Blocked records reason, owner and next action. Every checkbox means reviewed evidence exists, not merely generated code. A task may be split into child issues without losing its original ID. Dependencies on prior sprint completion are conservative planning defaults, not mandatory serial staffing; replan approved parallel work against contracts.

**Evidence fields for every task:** issue/PR, accountable owner, commit or artifact, commands and test results, environment, reviewer, date, blockers and decision IDs. All begin TBD. Use the role suggestions in Plan.md; actual assignments remain unconfirmed.

## 2. Sprint backlog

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

Implement narrowly scoped changes on a feature branch. Generate migrations only for the owning service; never reset shared or production databases. Run targeted lint/typecheck/tests and then relevant integration checks; inspect outputs rather than claiming success. Review diff for secret exposure, permissions, cross-event leakage, incorrect money handling, unsafe logging, unexpected dependencies and unrelated changes. Update documentation and task status with actual evidence, then open a PR for human review. Do not merge or deploy without approved workflow. Do not treat agent-generated code or summaries as verification. The [root engineering guide](../AGENT.md) specifies detailed repository rules and task execution templates.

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

No confirmed budget or launch date exists. Under `WG-S0-02` (2026-12-10), solo developer capacity is **20 hours/week** with **no budget committed yet**. Estimate engineering, QA, architecture, operations, review and maintenance effort after S0; record optimistic/likely/pessimistic assumptions against this weekly capacity. Estimate infrastructure from frontend usage, independent backend service resources, PostgreSQL storage/compute/backups, broker or job resources, object storage and egress, email volume, monitoring retention, domain and contingency. Separate one-time setup, monthly operating expenses and labor. Verify actual provider quotations before purchase; establish cost alerts and ownership. No unverified prices or spending commitments are asserted.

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

`Docs/Task.md` decomposes each sprint into task identifiers, PRD traceability, dependencies, priority, acceptance criteria and evidence fields. The [root engineering guide](../AGENT.md) specifies coding agent rules, architectural guardrails, allowed workflows and review expectations.

## 18. Approval and current project status

| Approver | Role / Assigned Owner | Status |
|---|---|---|
| Product owner | Dim Sareach | **Gate G0 Approved (2026-12-10)** — S0 tasks `WG-S0-01`–`08` complete |
| Technical lead | Dim Sareach | **Gate G0 Approved (2026-12-10)** — `ADR-001`–`003` approved |
| QA / security reviewer | Dim Sareach | **Gate G0 Approved (2026-12-10)** — independent review flagged for `G5`/`G6` |
| Operations owner | Dim Sareach | **Gate G0 Approved (2026-12-10)** — provisional `D13` baseline recorded (no spend committed) |

All six baseline documents (`Docs/PROJECT_PROPOSAL.md`, `Docs/PRD.md`, `Docs/Design.md`, `Docs/Plan.md`, `Docs/Task.md`, and root `AGENT.md`) plus `Docs/WG-S0-01-readiness.md`, `Docs/WG-S0-06-provider-compatibility.md`, and `Docs/architecture/ADR-001`–`003` are synchronized with **Gate `G0` passed (`2026-12-10`)**. Sprint 1 (`WG-S1-01`) is unlocked; no application code, paid infrastructure, or production deployment has been executed yet.

**Final objective:** deliver a secure, auditable and maintainable Wedding Gift Management System through incremental, evidence-based development, preserving all approved initial-release requirements and refusing to compromise financial integrity or event-level privacy for schedule convenience.

### S0 — Initiation, approval and technical feasibility

**Gate:** G0  
**Inherited traceability:** FR-01, FR-23, FR-24; NFR-01,04,05,12
**Sprint prerequisites:** Baseline review access

- [x] **WG-S0-01 — Review baseline conflicts and scope**
  - Priority: P0; dependencies: sprint prerequisites.
  - Acceptance/evidence: Signed decision log maps all 24 modules; unresolved contradictions have owner and affected task.
  - Status: **Done — Approved 2026-12-10** by Dim Sareach (Product Owner & Technical Lead). All six baselines reviewed and synchronized with the [root engineering guide](../AGENT.md).
  - Evidence: [Readiness assessment, module map and decision log](WG-S0-01-readiness.md) (Revision 3 approved 2026-12-10). Verified 24 modules, 300 detailed FR IDs, 12 business rules, 22 cross-module cases, and 12 NFRs. `D01` (root `AGENT.md` path & doc sync) and `D02` (tracker alignment) resolved; `D03`, `D07`–`D12`, `D14`–`D16` approved in direction; `D04`–`D06` and `D13` routed to `WG-S0-03`–`WG-S0-06`.
  - Tracking: owner Dim Sareach | issue/PR N/A (`.git` not initialized) | reviewer Dim Sareach (2026-12-10) | decisions `D01`, `D02`.

- [x] **WG-S0-02 — Confirm product owner, technical lead, QA and operations responsibilities**
  - Priority: P0; dependencies: WG-S0-01.
  - Acceptance/evidence: Named approval owners and capacity assumptions recorded; no invented commitments.
  - Status: **Done — Approved 2026-12-10** by Dim Sareach.
  - Evidence: Product Owner, Technical Lead, QA & Security Reviewer, and Operations Owner all assigned to **Dim Sareach**; capacity recorded as **solo developer, 20 hours/week, no budget committed yet** in [Plan.md](Plan.md), [WG-S0-01-readiness.md](WG-S0-01-readiness.md), and §9 below. Governance note (`Plan.md` §3): combined single-person ownership requires independent financial/security review where practical before `G5`/`G6`.
  - Tracking: owner Dim Sareach | issue/PR N/A | reviewer Dim Sareach (2026-12-10) | decisions `D01`, `D13` (capacity baseline).

- [x] **WG-S0-03 — Prototype Auth.js BFF and NestJS token lifecycle**
  - Priority: P0; dependencies: WG-S0-01 (satisfied).
  - Acceptance/evidence: Synthetic login, renewal, revocation and expiry demonstrated; no browser-visible backend token.
  - Status: **Done — Spike verified (2026-12-10)** with `@auth/core@0.41.3`, NestJS 11, `jose@6.1.x`, `argon2@0.44.0`, `Node v26.15.0`, and `TypeScript 5.9.3` (`strict: true`).
  - Evidence: [ADR-002 Auth.js BFF & NestJS JWT lifecycle](architecture/ADR-002-auth-bff-jwt-lifecycle.md). Ran `pnpm.cmd run typecheck` (`tsc --noEmit`, exit `0`) and `pnpm.cmd test` (`tsx spike-test.ts`, exit `0`): verified `Argon2id` (`64 MiB/t=3/p=1` at `136ms`), `HttpOnly` opaque BFF cookie with zero browser-visible tokens or `eyJ` strings in `/api/auth/session`, EdDSA JWKS validation (`200` BFF vs `401` forged), `401` expired access token rejection, serialized concurrent refresh (`3 -> 1`), refresh reuse family revocation (`401 REFRESH_TOKEN_REUSE_DETECTED`), fail-closed `503`, and immediate `401` revocation on user disablement.
  - Tracking: owner Dim Sareach | issue/PR N/A | reviewer Dim Sareach (G0 signoff in `WG-S0-08`) | decision `D04`.

- [x] **WG-S0-04 — Prototype service-owned PostgreSQL and Prisma migrations**
  - Priority: P0; dependencies: WG-S0-01 (satisfied).
  - Acceptance/evidence: Two service credentials cannot read/write each other's schema; clean migration succeeds.
  - Status: **Done — Spike verified (2026-12-10)** against disposable PostgreSQL 16 (`postgres:16-alpine`), `Node v26.15.0`, `Prisma 6.19.3`, `pnpm 12.28.0`.
  - Evidence: [ADR-001 PostgreSQL isolation](architecture/ADR-001-postgres-isolation.md). Deployed isolated migrations (`20261210_init_gift` as `gift_migrator`, `20261210_init_collection` as `collection_migrator`), generated isolated Prisma clients, and ran `verify.mjs` (exit `0`): verified exact `Decimal(20,4)` totals (`USD=150.00`, `KHR=200000`) and confirmed PostgreSQL `42501` connection denials across databases (`gift_app` -> `wgms_collection_db`, `collection_app` -> `wgms_gift_db`, `gift_migrator` -> `wgms_collection_db`) plus `P2010` DDL denials (`CREATE TABLE`/`DROP TABLE`) on least-privilege runtime roles.
  - Tracking: owner Dim Sareach | issue/PR N/A | reviewer Dim Sareach (G0 signoff in `WG-S0-08`) | decision `D05`.

- [x] **WG-S0-05 — Evaluate durable broker and transactional outbox**
  - Priority: P0; dependencies: WG-S0-01 (satisfied), WG-S0-04 (satisfied).
  - Acceptance/evidence: Duplicate delivery, crash recovery and retry demonstrated; ADR records selection or blocker.
  - Status: **Done — Spike verified (2026-12-10)** with `rabbitmq:3-alpine`, `postgres:16-alpine`, `amqplib@0.10.x`, `pg@8.16.x`, `Node v26.15.0`.
  - Evidence: [ADR-003 Durable broker & outbox](architecture/ADR-003-durable-broker-outbox.md). Selected **RabbitMQ (AMQP 0-9-1)** paired with PostgreSQL `OutboxEvent` / `InboxEvent` (`pnpm.cmd test`, exit `0`): proved crash-after-publish recovery + duplicate delivery (`1` duplicate ignored by `InboxEvent`), out-of-order stale `v1` ignored against `v2`, bounded retries (`3` attempts), DLQ routing (`wgms.reporting.gifts.dlq`), and exact Gift-to-Reporting reconciliation (`USD=160.0000`, `KHR=200000.0000`).
  - Tracking: owner Dim Sareach | issue/PR N/A | reviewer Dim Sareach (G0 signoff in `WG-S0-08`) | decision `D06`.

- [x] **WG-S0-06 — Validate hosting, network and provider compatibility**
  - Priority: P0; dependencies: WG-S0-01 (satisfied).
  - Acceptance/evidence: Provider plan, private connectivity, quotas, backup capabilities and cost assumptions documented; no purchase.
  - Status: **Done — Compatibility assessment documented (2026-12-10)**; zero purchases made.
  - Evidence: [Provider compatibility & cost assessment](WG-S0-06-provider-compatibility.md). Verified runtime baseline (Node 22/24 LTS; Node 20 EOL on Vercel), Vercel Hobby (non-commercial) vs Pro, Railway Hobby vs Pro (`.railway.internal` private WireGuard mesh, volume backup schedules, RAM/vCPU/egress metering), Cloudflare Full (Strict) TLS & 1 free rate-limit rule, GCS Always Free/signed URL rules, Resend 100/day Free vs Pro & webhook verification, Sentry Developer Free, and Umami Hobby/self-hosted.
  - Tracking: owner Dim Sareach | issue/PR N/A | reviewer Dim Sareach (G0 signoff in `WG-S0-08`) | decisions `D05`, `D13` (provider inputs complete; budget/workload/RPO-RTO targets remain open in `WG-S0-07`/`G0`).

- [x] **WG-S0-07 — Resolve business and privacy decision register**
  - Priority: P0; dependencies: WG-S0-01 (satisfied), WG-S0-02 (satisfied).
  - Acceptance/evidence: Currency precision, review exceptions, RSVP, import, retention and workload decisions approved or explicitly blocked.
  - Status: **Done — Approved 2026-12-10** by Dim Sareach.
  - Evidence: Explicit stakeholder approvals recorded in [PRD.md](PRD.md#L1131-L1141), [Design.md](Design.md), [Plan.md](Plan.md), and §9.1 below: KHR 0 decimals (max `400,000,000`), USD 2 decimals (max `100,000.00`), self-review denied, default timezone `Asia/Phnom_Penh`, owner/delegated admin reopen/cancel, admin/invite-only registration, guest `name` required + optional `phone`/`email`, CSV partial-success, staff-only RSVP (`D11`), `10 MB` (`JPEG`/`PNG`/`WEBP`/`PDF`), `7-day` export expiry + fresh download auth, `90-day` notification logs, `7-year` financial/audit retention, max `5` email retries, and provisional `D13` baseline (`<=5,000` guests, `<=20` concurrent staff, `RPO 24h/RTO 4h`, `<= $105/mo` cap, Resend `100/day` batching, latest-2 browsers).
  - Tracking: owner Dim Sareach | issue/PR N/A | reviewer Dim Sareach (2026-12-10) | decisions `D03`, `D07`–`D16`.

- [x] **WG-S0-08 — Approve G0 and initial backlog**
  - Priority: P0; dependencies: WG-S0-02 through WG-S0-07 (all satisfied).
  - Acceptance/evidence: Product and technical signoff; security-critical uncertainties resolved; noncritical blockers recorded.
  - Status: **Done — Gate G0 Approved (2026-12-10)** by Dim Sareach (Product Owner & Technical Lead).
  - Evidence: Approved [WG-S0-01-readiness.md](WG-S0-01-readiness.md), [WG-S0-06-provider-compatibility.md](WG-S0-06-provider-compatibility.md), [ADR-001](architecture/ADR-001-postgres-isolation.md), [ADR-002](architecture/ADR-002-auth-bff-jwt-lifecycle.md) (`10m` access / `7d` refresh TTLs), [ADR-003](architecture/ADR-003-durable-broker-outbox.md) (RabbitMQ + Outbox/Inbox), `WG-S0-07` policy baseline (§9.1), and initial S1–S13 backlog. Unlocks Sprint 1 (`WG-S1-01`).
  - Tracking: owner Dim Sareach | issue/PR N/A | reviewer Dim Sareach (2026-12-10) | gate `G0`.

### S1 — Repository, local orchestration and shared contracts

**Gate:** G1 prerequisite  
**Inherited traceability:** FR-18, FR-23, FR-24; NFR-08,11,12
**Sprint prerequisites:** WG-S0-08 (satisfied)

- [x] **WG-S1-01 — Initialize GitHub pnpm monorepo and strict TypeScript**
  - Priority: P0; dependencies: sprint prerequisites (satisfied).
  - Acceptance/evidence: Clean clone installs from lockfile; lint/typecheck/build scripts documented.
  - Status: **Done — Verified (2026-12-10)** on `Node v26.15.0`, `pnpm 12.28.0`, `Git 2.56.1` (`main` branch).
  - Evidence: Initialized `.git` (`main`), `.gitignore`, `.env.example` (placeholders only), `pnpm-workspace.yaml` (`apps/*`, `packages/*`, `allowBuilds`), root `package.json`, `pnpm-lock.yaml`, `.prettierrc.json`, `.prettierignore`, `README.md`, `@wgms/typescript-config` (`base.json`, `nestjs.json`, `nextjs.json`), and `@wgms/eslint-config` (`base.mjs`, `nestjs.mjs`, `nextjs.mjs`). Verified `pnpm.cmd install --frozen-lockfile` (exit `0`), `pnpm.cmd run lint` (exit `0`), `pnpm.cmd run typecheck` (exit `0`), `pnpm.cmd run format:check` (exit `0`), `pnpm.cmd run build` (exit `0`), and `pnpm.cmd run test` (`4/4` typescript-config + `1/1` eslint-config tests, exit `0`).
  - Tracking: owner Dim Sareach | branch `main` (uncommitted local working tree) | reviewer Dim Sareach (pending commit/PR).

- [x] **WG-S1-02 — Scaffold Next.js web, gateway and eleven NestJS applications**
  - Priority: P0; dependencies: WG-S1-01 (satisfied).
  - Acceptance/evidence: Each service has independent entry point, config and health checks; no shared runtime DB client.
  - Status: **Done — Verified (2026-12-10)** across `apps/web` (`Next.js 16.5.1`, `React 19.3.1`, `Tailwind CSS 4` wedding palette tokens), `apps/gateway`, and all 11 domain NestJS services (`auth`, `user`, `event`, `guest`, `invitation`, `gift`, `collection`, `reporting`, `notification`, `file`, `audit`).
  - Evidence: Each backend app has independent `src/main.ts`, `src/app.module.ts`, Zod-validated `src/config/env.ts`, `src/health/health.controller.ts` (`/health/live`, `/health/ready`), `domain/`/`application/`/`infrastructure/` folders, `Dockerfile`, and Jest tests, with zero shared runtime DB client. Verified `pnpm.cmd install --frozen-lockfile` (exit `0`), `pnpm.cmd run lint`, `typecheck`, `build` (including `next build`), `format:check`, and `test` (`43` passed tests across all `15` packages, exit `0`), plus live HTTP `200` probes on `gateway` (`/health/live`, `/health/ready`), `gift-service` (`/health/live`, `/health/ready`), and `web` (`/api/health/live`, `/api/health/ready`, `/`).
  - Tracking: owner Dim Sareach | branch `main` | reviewer Dim Sareach.

- [x] **WG-S1-03 — Configure Docker local PostgreSQL and selected broker**
  - Priority: P0; dependencies: WG-S1-01 (satisfied).
  - Acceptance/evidence: Local startup and teardown reproducible; synthetic data only; secrets excluded from Git.
  - Status: **Done**. Dim Sareach explicitly approved the local infrastructure acceptance results on 2026-12-10.
  - Changes: [compose.yaml](../compose.yaml) runs PostgreSQL 16 and RabbitMQ 3 with local-only ports, health checks and named volumes. [.env.example](../.env.example) and [README](../README.md#local-postgresql-and-rabbitmq) cover bootstrap credentials, startup and teardown. Service provisioning remains in `WG-S1-04`.
  - Evidence: Windows Docker Desktop, Linux engine 29.10.1, Compose 5.8.1. Used project `wgms-s103-ee2f922cbb3f`, generated synthetic credentials and ephemeral loopback ports. With that project selected via `-p`, `docker compose config --quiet`, `up -d --wait --wait-timeout 120`, `ps`, RabbitMQ user authentication, `down`, and a second `up -d --wait --wait-timeout 120` all exited 0. Both services were healthy on both starts. After recreation, `exec -T postgres psql -U postgres -d postgres -c "SELECT 1"` returned 1 and `exec -T rabbitmq rabbitmq-diagnostics -q check_port_connectivity` confirmed port 5672. Final `down --volumes` removed the disposable project's containers, network and volumes (exit 0).
  - Configuration checks: `docker compose --env-file .env.example config --quiet` rejected empty bootstrap passwords (expected exit 1). `git check-ignore .env` and `prettier --check compose.yaml` passed (exit 0).
  - Tracking: owner/reviewer Dim Sareach | implementation commit `2890f78` on `main`.

- [x] **WG-S1-04 — Create service-specific Prisma schemas, credentials and migration commands**
  - Priority: P0; dependencies: WG-S1-02 and WG-S1-03 (both satisfied).
  - Acceptance/evidence: Each service migrates independently; cross-service access denied.
  - Status: **Done — Approved (2026-12-11)** by Dim Sareach (`a857d26`). Implemented ADR-001 for eleven persistent services. Each owns its Prisma 6.19.3 schema, generated client, logical database, migration history, migrator and runtime role. The baseline migration establishes permissions. Domain tables follow with their feature tasks.
  - Setup and commands: [service database workflow](../README.md#service-databases), [local provisioning](../infra/postgres/provision-local.mjs), [isolation checks](../infra/postgres/verify-local.mjs). Credentials are generated separately per role, ignored by Git and excluded from Docker build contexts.
  - Evidence: Windows, Node 26.15.0, pnpm 12.28.0 and disposable PostgreSQL 16 project `wgms-s104-46d69f1ef54a`. Two runs of `node infra/postgres/provision-local.mjs` succeeded. For each of the eleven services, `pnpm --filter @wgms/<name>-service run db:migrate` and `db:generate` exited 0. A second gift migration found no pending changes. `node infra/postgres/verify-local.mjs` exited 0: all 22 roles authenticated to their own database, had CONNECT only to their own WGMS database, and were denied a real connection to a neighboring service. Each migrator showed one completed baseline. Each runtime role lacked schema CREATE and migration ledger UPDATE. Test resources and temporary credentials were cleaned up.
  - Verification note: An initial run stopped on an overly narrow expected Prisma error code. The check now accepts the database permission-denied diagnostic as well. The complete fresh-cluster rerun passed.
  - Workspace checks: `pnpm.cmd install --offline --frozen-lockfile`, `pnpm.cmd run format:check`, `lint`, `typecheck`, `build`, and `test` all exited 0.
  - Tracking: owner/reviewer Dim Sareach | branch `feature/WG-S1-04-service-databases` (`a857d26`) | approved 2026-12-11.

- [x] **WG-S1-05 — Build shared contracts, validation, API client and UI foundations**
  - Priority: P0; dependencies: WG-S1-01 (satisfied), WG-S1-02 (satisfied).
  - Acceptance/evidence: Versioned contracts build; no shared business persistence or unreviewed contract change.
  - Status: **Done — Verified (2026-12-10)**. Created `@wgms/contracts`, `@wgms/validation`, `@wgms/api-client`, and `@wgms/ui` with zero database clients or shared business persistence.
  - Evidence: Implemented `v1` REST/event/gift/upload/currency contracts (`@wgms/contracts`), strict Zod + `BigInt` monetary validation (`KHR` 0 dec max `400000000`, `USD` 2 dec max `100000.00`, formula sanitization in `@wgms/validation`), typed `WgmsApiClient` with `x-correlation-id`/`Idempotency-Key` propagation (`@wgms/api-client`), and accessible `Button`, `Card`, `StatusBadge`, `AlertBanner`, and `MoneyDisplay` (`Unknown` for null estimates) primitives (`@wgms/ui`). Verified `pnpm.cmd install --offline`, `build`, `lint`, `typecheck`, `format:check`, and `test` across all `19` packages (`55` tests passed: `2` contracts, `6` validation, `2` api-client, `2` ui, `4` typescript-config, `1` eslint-config, `2` gateway, `33` domain services, `3` web; exit `0`).
  - Tracking: owner Dim Sareach | branch `feature/WG-S1-04-service-databases` (preserved alongside uncommitted `WG-S1-04` review work) | reviewer Dim Sareach.

- [x] **WG-S1-06 — Implement gateway routing, error envelope, correlation IDs and private metrics**
  - Priority: P0; dependencies: WG-S1-02 (satisfied), WG-S1-05 (satisfied).
  - Acceptance/evidence: Invalid payload returns documented error; correlation ID propagates without sensitive data.
  - Status: **Done — Approved (2026-12-11)** by Dim Sareach (`3394978`). The gateway routes the private GET `/api/v1/health/auth/ready` probe to the configured auth service and exposes aggregate counters at GET `/metrics`. Both require the configured monitoring bearer token. Business routes follow their owning feature tasks.
  - Evidence: Windows, Node 26.15.0, pnpm 12.28.0. Gateway `pnpm.cmd --filter @wgms/gateway run build`, `run lint`, `run typecheck`, `pnpm.cmd exec prettier --check apps/gateway/src` and `pnpm.cmd --filter @wgms/gateway exec jest --runInBand` passed (3 tests). Loopback HTTP coverage verifies correlation forwarding, credential isolation, sanitized malformed JSON and private counters. The initial integration run caught loopback URL rejection, corrected before rerun.
  - Tracking: owner/reviewer Dim Sareach | branch `feature/WG-S1-06-gateway` (`3394978`) | approved 2026-12-11.

- [x] **WG-S1-07 — Establish audit event envelope, outbox/inbox primitives and synthetic fixtures**
  - Priority: P0; dependencies: WG-S1-04 (satisfied), WG-S1-05 (satisfied).
  - Acceptance/evidence: Event IDs and versions persist; replay fixture deduplicates; no secrets in event payload.
  - Status: **Done — Approved (2026-12-11)** by Dim Sareach. Created `@wgms/observability` (`packages/observability`) with `buildDomainEventEnvelope`, `buildAuditEventEnvelope`, `redactSensitiveData` (recursive secret/token/optional-PII redaction), `createOutboxRecordInput`, `computeOutboxBackoffMs`, `isNewerAggregateVersion`, and deterministic synthetic two-owner/five-role fixtures (`createSyntheticWgmsFixtures`). Added service-owned `20261211000000_outbox_inbox_audit` Prisma migrations in `gift-service` (`OutboxEvent`), `reporting-service` (`InboxEvent`), and `audit-service` (`AuditEntry` with `REVOKE UPDATE, DELETE` for `audit_app` + `InboxEvent`), plus [WG-S1-07 PostgreSQL verification](../infra/postgres/verify-s1-07.mjs).
  - Evidence: Windows, Node `26.15.0`, pnpm `12.28.0`. Workspace `format:check`, `build`, `lint`, `typecheck`, and `test` exited `0` across all `20` packages (including `3/3` Jest tests in `@wgms/observability`). Against disposable PostgreSQL 16 (`wgms-s107-ci`), `db:provision:local`, `db:migrate`, `db:generate`, `verify-local.mjs`, and `verify-s1-07.mjs` exited `0`: verified `OutboxEvent` persistence with redacted payloads, `InboxEvent` replay deduplication, `AuditEntry` redaction + replay deduplication + PostgreSQL `UPDATE`/`DELETE` permission denial for `audit_app`, and clean container/credential teardown.
  - Tracking: owner Dim Sareach | branch `feature/WG-S1-07-outbox-audit-fixtures` | reviewer Dim Sareach (approved 2026-12-11).

- [x] **WG-S1-08 — Configure GitHub PR checks, dependency and secret scanning**
  - Status: **Done - Approved (2026-12-14)** by the project owner in this session. The failed check blocked merging, the corrected run passed and PR #1 merged at `add3c00`. This closes Sprint 1. Earlier pending items below describe prior verification attempts.
  - **Follow-up verified (2026-12-14).** Formatted the same fixture and synchronized PR #1 with main at `2b11a1d`. [Run 49145037512](https://github.com/SareachGenZ/MSGM/actions/runs/49145037512) at `2896a35` passed all 15 steps. GitHub reported `mergeable_state=clean`. SareachGenZ merged [PR #1](https://github.com/SareachGenZ/MSGM/pull/1) at `add3c00`. The formatted fixture is on main.
  - **Merge blocking verified (2026-12-14).** [PR #1](https://github.com/SareachGenZ/MSGM/pull/1) at `5116d07` against `6a0f5fa` changed only the test fixture. In [job 151176108079](https://github.com/SareachGenZ/MSGM/actions/runs/49144265745/job/151176108079), `pnpm run format:check` exited 1 on `infra/github/wg-s1-08-format-probe.json` as intended. GitHub reported `mergeable=true` (no Git conflicts) and `mergeable_state=blocked` after the required job failed.
  - **Enforcement verified on SareachGenZ/MSGM (2026-12-14).** GitHub's effective rules for `main` confirmed [ruleset 29422271](https://github.com/SareachGenZ/MSGM/rules/29422271) requires a pull request, an up-to-date branch and `WGMS verification` from GitHub Actions (15368). Deletion and force pushes are blocked. [Run 49142863247](https://github.com/SareachGenZ/MSGM/actions/runs/49142863247) passed on `6a0f5fa`. Both runs were pushes and no PRs existed. Remaining evidence for Dim Sareach to review is a failed check blocking a PR merge.
  - **Hosted checks passed on SareachGenZ/MSGM (2026-12-14).** [Run 49142600787](https://github.com/SareachGenZ/MSGM/actions/runs/49142600787) at `3b90552` on main passed all 15 steps on Ubuntu 24.04, including Gitleaks, frozen install, disposable PostgreSQL migrations and isolation, formatting, build, lint, typecheck, tests and high-severity dependency audit. The billing failure below was on another account. Dim Sareach can import [the ruleset](../infra/github/wgms-main-protection.json) in Settings → Rulesets → New ruleset → Import a ruleset, review and create it. It targets the default branch, requires a PR and an up-to-date `WGMS verification` from GitHub Actions (app 15368), blocks deletion and force pushes, and allows solo review with zero required approvals. Activation and proof of a failed check blocking a PR remain pending.
  - **SareachGenZ/MSGM (2026-12-14).** Run the existing [WGMS verification workflow](https://github.com/SareachGenZ/MSGM/actions/workflows/pr-checks.yml) on pushes to main as well as pull requests, merge groups and manual dispatch. Verify protection separately on this repository. The DIMSAREACH ruleset below applies only to the prior repository.
  - **Branch protection verified (2026-12-14).** GitHub reports `main` protected by the active [WGMS Main Protection ruleset](https://github.com/DIMSAREACH/MGMS/rules/29421681). It requires a pull request with zero required approvals, blocks deletion and force pushes, and lists no bypass actors. Required status checks remain off. After GitHub Actions resumes, require `WGMS verification` and verify a failing check blocks merge.
  - **Local build verified, hosted acceptance deferred (2026-12-14).** The owner requested continuing local development without resolving GitHub billing. [DIMSAREACH/MGMS run 49139045316](https://github.com/DIMSAREACH/MGMS/actions/runs/49139045316) stopped before job execution. Main was unprotected. Keep CI enabled and this task open until Dim Sareach verifies the required check blocks a failing PR and records review. No release waiver.
  - Windows, Node 26.3.1, pnpm 12.28.0, `feature/WG-S2-09-audit-events` at `45167eb`. Exit 0 for `pnpm.cmd run build`, `pnpm.cmd run lint`, `pnpm.cmd run typecheck`, `pnpm.cmd run test` (85 tests), `node infra/postgres/verify-local.mjs` (11 existing service databases), `node infra/postgres/verify-s1-07.mjs` (synthetic outbox, replay, audit) and `pnpm.cmd run smoke:local` (services, gateway and web). The workflow's pinned Gitleaks image ran `git --redact --log-opts="HEAD" .` read-only and offline, exit 0, 17 commits, no leaks.
  - `pnpm.cmd run format:check` exited 1 on Windows CRLF files and untracked editor settings. The same Prettier check on tracked files exported with `git -c core.autocrlf=false checkout-index --all --prefix=<temp>/` exited 0. No bulk reformat. `pnpm.cmd audit --audit-level high` exited 1 on network access denial.
  - Owner-supplied `pnpm.cmd audit` output (2026-12-14) showed one moderate [glob advisory](https://github.com/advisories/GHSA-c6wh-w8c3-cv3g) and no high or critical findings, meeting the severity threshold. Audit exit code not supplied. Local `pnpm.cmd -r why glob` identified `glob@7.2.3` via Jest tooling. `pnpm.cmd -r why glob --prod` exited 0 with no paths. Track a compatible tooling upgrade before release. Hosted enforcement remains deferred.
  - Priority: P0; dependencies: WG-S1-01 (satisfied), WG-S1-02 (satisfied).
  - Acceptance/evidence: CI runs lint, typecheck, build, tests and scans; failed check blocks merge.
  - Workflow (2026-12-11, overrides approved and hosted check verified). [PR workflow](../.github/workflows/pr-checks.yml) defines the stable check `WGMS verification`. It runs frozen installation, service migrations and isolation verification, formatting, build, lint, typecheck, tests, redacted Gitleaks history scanning and pnpm audit. High or critical advisories fail the check.
  - Local evidence: Windows, Node 26.15.0, pnpm 12.28.0. Workspace format, build, lint, typecheck and test exited 0. Gitleaks 8.24.2 exited 0 on three commits through `3394978`. The audit exited 1 with two high advisories and one moderate advisory.
  - Remediation approved (2026-12-11): Dim Sareach approved `@prisma/config@6.19.3` overrides selecting `deepmerge-ts@8.0.0` (BSD-3-Clause, Node >=16) and `effect@3.22.1` (MIT). Frozen install, format, build, lint, typecheck and tests passed. A registry retry of `pnpm.cmd audit --audit-level high` exited 0. One moderate `glob` advisory remains in the dependency tree.
  - Compatibility evidence: The patched Prisma CLI deployed every service migration and generated all eleven clients against a fresh PostgreSQL 16 cluster. `node infra/postgres/verify-local.mjs` passed the 22-role isolation checks. Temporary database resources were removed.
  - Hosted evidence (2026-12-11): [`WGMS verification`](https://github.com/sareach249everlast-dev/MGMS/actions/runs/48698078825/job/149690341119) passed for `52eaa6f`. [PR #2](https://github.com/sareach249everlast-dev/MGMS/pull/2) and [PR #3](https://github.com/sareach249everlast-dev/MGMS/pull/3) are open. The GitHub integration returned `403` for branch-protection settings. Dim Sareach owns verification that `main` requires the check and a failure blocks merge.

  - Follow-up (2026-12-14, WG-S1-08 still In Progress) — GitHub reported main in the original repository `sareach249everlast-dev/MGMS` at `94052a5` with `protected=false`, enforcement off, no required checks and no repository rulesets. The protection administration endpoint returned 403. [PR #2 CI](https://github.com/sareach249everlast-dev/MGMS/actions/runs/48698078825) and [PR #3 CI](https://github.com/sareach249everlast-dev/MGMS/actions/runs/48706274870) passed. Both PRs were open with no submitted reviews. On Windows at `feature/WG-S2-09-audit-events` / `27fcba2`, `git merge-base --is-ancestor 52eaa6f 2a3eba5` exited 0. Review #2 first because #3 includes its commits. Dim Sareach to require `WGMS verification` on main, verify failed checks block merging and record reviewed PR outcomes. No gate change.

- [x] **WG-S1-09 — Document onboarding, environment examples and local smoke test**
  - Local onboarding follow-up (2026-12-14), `feature/local-dev-startup` from `2b11a1d`. Windows, Node 26.3.1 and pnpm 12.28.0. Added `infra/dev/`, shared the existing Sprint 2 sign-in helper in `infra/smoke/web-login.mjs`, and updated README and package scripts. After correcting native pnpm executable handling, `pnpm.cmd dev` reached readiness twice with the same local account. `pnpm.cmd dev:verify` exited 0 after restart for anonymous denial, admin authentication, protected pages and logout. All 12 backend readiness URLs, login and favicon returned 200. Production mode and occupied-port checks each exited 1 as expected. Local Docker data retained, credentials ignored by Git. No hosted deployment or approval change.
  - Priority: P0; dependencies: WG-S1-03, WG-S1-04, WG-S1-06, WG-S1-07 (satisfied), WG-S1-08 (overrides approved; local CI steps verified).
  - Acceptance/evidence: Fresh environment starts required services and passes health checks; commands recorded.
  - Status: **Done — Approved (2026-12-11)** by Dim Sareach. Recorded onboarding prerequisites, local runtime secret requirements, database verification commands, and end-to-end smoke procedure in [README.md](../README.md) and [.env.example](../.env.example). Added [`smoke:local`](../package.json) backed by [`infra/smoke/local-smoke.mjs`](../infra/smoke/local-smoke.mjs), which boots all 11 built domain services (with `.env.runtime.local` `*_DATABASE_URL` credentials in `NODE_ENV=production`), `apps/gateway`, and `apps/web` over ephemeral loopback ports with in-memory synthetic credentials.
  - Evidence (2026-12-11): Verified on a fresh disposable Docker Compose stack (`postgres:16-alpine` + `rabbitmq:3-alpine`, ephemeral ports): `docker compose config --quiet`, `docker compose up -d --wait --wait-timeout 120`, PostgreSQL `SELECT 1`, RabbitMQ `rabbitmq-diagnostics -q check_port_connectivity`, `pnpm.cmd run db:provision:local`, `pnpm.cmd --filter "@wgms/*-service" run db:migrate`, `pnpm.cmd --filter "@wgms/*-service" run db:generate`, `node infra/postgres/verify-local.mjs` (11/11 services), `node infra/postgres/verify-s1-07.mjs` (outbox/inbox/audit), and `pnpm.cmd run smoke:local` (all 11 services `/health/live` & `/health/ready` with `databaseConfigured=true`, gateway fail-closed `404` unauthenticated + `200` `/api/v1/health/auth/ready`, `/metrics`, and `x-correlation-id` propagation, plus `web` `/api/health/live`, `/api/health/ready`, and `/`) all exited `0`, followed by full container/volume/`.env.*.local` teardown. Workspace `format:check`, `build`, `lint`, `typecheck`, `test`, and `pnpm.cmd install --offline --frozen-lockfile` also exited `0`.
  - Tracking: owner Dim Sareach | branch `feature/WG-S1-07-outbox-audit-fixtures` | reviewer Dim Sareach (approved 2026-12-11).

### S2 — Identity, users, roles and protected application shell

**Gate:** G1  
**Inherited traceability:** FR-01,02,21,23; AC-M01,02,21,23
**Sprint prerequisites:** WG-S1-09

- [x] **WG-S2-01 — Implement credential store and password hashing**
  - Priority: P0; dependencies: sprint prerequisites (`WG-S1-09` Done; PR #2/#3 open on GitHub with passing `WGMS verification`).
  - Acceptance/evidence: Argon2id credential verification tested; no plaintext password persisted or logged.
  - Status: **Done — Approved (2026-12-11)** by Dim Sareach. Installed `argon2@0.44.0` (MIT, `allowBuilds` enabled) in `@wgms/auth-service` (`pnpm audit --audit-level high` exited `0`). Added service-owned `Credential` Prisma model (`userId` UQ, `passwordHash`, `verifiedAt`, `disabledAt`, `version`) and migration [`20261211100000_credential_store`](../apps/auth-service/prisma/migrations/20261211100000_credential_store/migration.sql), [`password-policy.ts`](../apps/auth-service/src/domain/credentials/password-policy.ts) (`12`–`128` chars, `ADR-002` Argon2id `64 MiB`/`t=3`/`p=1`), [`Argon2PasswordHasher`](../apps/auth-service/src/infrastructure/credentials/argon2-password.hasher.ts) (`$argon2id$` algorithm enforcement + constant-work missing-user dummy verification), [`AuthPrismaService`](../apps/auth-service/src/infrastructure/persistence/prisma.service.ts), [`PrismaCredentialStore`](../apps/auth-service/src/infrastructure/persistence/prisma-credential.store.ts), [`CredentialService`](../apps/auth-service/src/application/credentials/credential.service.ts), and [PostgreSQL `WG-S2-01` verification](../infra/postgres/verify-s2-01.mjs).
  - Evidence (2026-12-11): Windows, Node `26.15.0`, pnpm `12.28.0`. `@wgms/auth-service` tests passed (`6/6`, verifying `$argon2id$v=19$m=65536,t=3,p=1$`, salted hashes, wrong/non-Argon2id/policy rejections, disabled credentials, optimistic concurrency version conflicts, transparent rehash, and zero plaintext/hash exposure in `SafeCredentialSummary` or logs). Disposable PostgreSQL 16 (`wgms-s201-ci`) run deployed `20261211100000_credential_store` and passed `verify-local.mjs`, `verify-s1-07.mjs`, `verify-s2-01.mjs` (`Credential` persistence + Argon2id verification + `P2002` + version guard), `pnpm.cmd run build`, and `pnpm.cmd run smoke:local` (`exit 0`). Post-edit `pnpm.cmd install --offline --frozen-lockfile`, `format:check`, `lint`, `typecheck`, and `test` exited `0`.
  - Tracking: owner Dim Sareach | branch `feature/WG-S2-01-credential-store` | reviewer Dim Sareach (approved 2026-12-11).

- [x] **WG-S2-02 — Implement registration policy, email verification and password reset**
  - Priority: P0; dependencies: WG-S2-01 (satisfied).
  - Acceptance/evidence: Expiring single-use reset/verification tokens; enumeration-safe errors; adapter tested before live provider.
  - Status: **Done — Approved (2026-12-11)** by Dim Sareach. Enforced `D03` admin/invite-only registration policy (`ADMIN_INVITE_ONLY`) in [`env.ts`](../apps/auth-service/src/config/env.ts) and [`AuthAccountController`](../apps/auth-service/src/infrastructure/http/auth-account.controller.ts) (`POST /auth/register` fails closed with `403 FORBIDDEN`). Added `ActionToken` + `ActionTokenPurpose` (`EMAIL_VERIFICATION`, `PASSWORD_RESET`, `INVITE_ACTIVATION`) and migration [`20261211110000_action_tokens`](../apps/auth-service/prisma/migrations/20261211110000_action_tokens/migration.sql), atomic single-use store [`PrismaActionTokenStore`](../apps/auth-service/src/infrastructure/persistence/prisma-action-token.store.ts) (SHA-256 `tokenHash` only), [`AccountLifecycleService`](../apps/auth-service/src/application/accounts/account-lifecycle.service.ts) (enumeration-safe `POST /auth/forgot-password` + `verify-email` + `reset-password` + invite activation), and mail adapters [`SyntheticAuthMailAdapter`](../apps/auth-service/src/infrastructure/mail/synthetic-auth-mail.adapter.ts) / [`ResendAuthMailAdapter`](../apps/auth-service/src/infrastructure/mail/resend-auth-mail.adapter.ts).
  - Evidence (2026-12-11): Windows, Node `26.15.0`, pnpm `12.28.0`. `@wgms/auth-service` tests passed (`3` suites, `8/8` tests: verified `ResendAuthMailAdapter` against a local `127.0.0.1` HTTP server before live provider calls, `403` disabled public signup, identical `202` forgot-password & identical `400` expired/forged reset errors, concurrent single-use `verify-email`, weak-password `422` preservation, failed-mail rollback, and zero token/email/password exposure in logs). Disposable PostgreSQL 16 (`wgms-s202-ci`) run deployed `20261211110000_action_tokens` and passed `verify-local.mjs`, `verify-s1-07.mjs`, `verify-s2-01.mjs`, `verify-s2-02.mjs` (concurrent single-use `ActionToken` consumption, expiry, `P2002`), `pnpm.cmd run build`, and `pnpm.cmd run smoke:local` (`exit 0`). Post-edit `pnpm.cmd install --offline --frozen-lockfile`, `format:check`, `lint`, `typecheck`, and `test` exited `0`.
  - Tracking: owner Dim Sareach | branch `feature/WG-S2-02-registration-reset` | reviewer Dim Sareach (approved 2026-12-11).

- [x] **WG-S2-03 — Implement token issuance, session expiry, rotation and revocation**
  - Priority: P0; dependencies: WG-S2-01 (satisfied).
  - Acceptance/evidence: JWT claims validated; revoked/expired sessions fail under approved contract; replay tested.
  - Status: **Done — Approved (2026-12-11)** by Dim Sareach. Installed `jose@5.10.0` (MIT, `pnpm audit --audit-level high` exited `0`) in `@wgms/auth-service`. Added `Session` Prisma model (`userId`, `refreshTokenHash` UQ, `familyId`, `generation`, `expiresAt`, `revokedAt`, `rotatedFromId`) and migration [`20261211120000_sessions_and_revocation`](../apps/auth-service/prisma/migrations/20261211120000_sessions_and_revocation/migration.sql), [`EdDsaTokenService`](../apps/auth-service/src/infrastructure/tokens/eddsa-token.service.ts) (EdDSA/`Ed25519` JWT `10m` access / `7d` refresh TTLs, PII-free claims `{ sub, iss, aud, exp, iat, jti, sid, authzVersion }`, overlap key support, `/.well-known/jwks.json`), [`PrismaSessionStore`](../apps/auth-service/src/infrastructure/persistence/prisma-session.store.ts), [`TokenSessionService`](../apps/auth-service/src/application/sessions/token-session.service.ts), [`AuthSessionController`](../apps/auth-service/src/infrastructure/http/auth-session.controller.ts) (`POST /auth/login`, `/auth/refresh`, `/auth/logout`, `GET /auth/sessions`, `DELETE /auth/sessions/:sessionId`), password-reset session revocation hook in [`AccountLifecycleService`](../apps/auth-service/src/application/accounts/account-lifecycle.service.ts), and `/.well-known/jwks.json` validation in [`local-smoke.mjs`](../infra/smoke/local-smoke.mjs).
  - Evidence (2026-12-11): Windows, Node `26.15.0`, pnpm `12.28.0`. `@wgms/auth-service` Jest suites passed (`4` suites, `10/10` tests: EdDSA/JWKS overlap verification, rejection of forged/expired tokens and PII claims, enumeration-safe login `401`, atomic generation-2 refresh rotation, generation-1 replay triggering `401 REFRESH_TOKEN_REUSE_DETECTED` and family revocation, logout/session-revocation `401`, stale `authzVersion` `401`, cross-user `DELETE` `404`, and zero token/password exposure in logs). Disposable PostgreSQL 16 (`wgms-s203-ci`) run deployed `20261211120000_sessions_and_revocation` and passed `verify-local.mjs`, `verify-s1-07.mjs`, `verify-s2-01.mjs`, `verify-s2-02.mjs`, `verify-s2-03.mjs` (atomic rotation + replay family revocation), `pnpm.cmd run build`, and `pnpm.cmd run smoke:local` (`exit 0`). Post-edit `pnpm.cmd install --offline --frozen-lockfile`, `format:check`, `lint`, `typecheck`, and `test` exited `0`.
  - Tracking: owner Dim Sareach | branch `feature/WG-S2-03-jwt-session-rotation` | reviewer Dim Sareach (approved 2026-12-11).

- [x] **WG-S2-04 — Implement User service profiles and activation/deactivation**
  - Priority: P0; dependencies: WG-S2-01 (satisfied).
  - Acceptance/evidence: Disabled users lose access under revocation contract; profile fields validated.
  - Status: **Done — Approved (2026-12-11)** by Dim Sareach. Implemented `User`, `UserPreference` (`en`/`km`, `light`/`dark`/`system`, validated IANA timezone defaulting to `Asia/Phnom_Penh`), `UserStatus` (`INVITED`, `ACTIVE`, `DISABLED`), and `OutboxEvent` in [`apps/user-service/prisma/schema.prisma`](../apps/user-service/prisma/schema.prisma) and [`20261211130000_user_profiles`](../apps/user-service/prisma/migrations/20261211130000_user_profiles/migration.sql). Added strict Zod profile/preference validation and domain errors in [`user.entity.ts`](../apps/user-service/src/domain/users/user.entity.ts), [`PrismaUserStore`](../apps/user-service/src/infrastructure/persistence/prisma-user.store.ts) (atomic `authzVersion` + `version` bumps and transactional outbox writes), [`UserManagementService`](../apps/user-service/src/application/users/user-management.service.ts), and fail-closed [`MeController` / `UsersController` / `InternalUsersController`](../apps/user-service/src/infrastructure/http/user.controllers.ts) (`/me`, `/me/preferences`, `/users`, `/users/:id/activate`, `/users/:id/deactivate`, hidden `/internal/users/*`). Wired optional private HTTP directory lookup [`HttpUserAccountLookupAdapter`](../apps/auth-service/src/infrastructure/directory/http-user-account-lookup.adapter.ts) in `auth-service` (`USER_SERVICE_ORIGIN` + `INTERNAL_SERVICE_TOKEN`, fail-closed on upstream errors) and added [`verify-s2-04.mjs`](../infra/postgres/verify-s2-04.mjs).
  - Evidence (2026-12-11): Windows, Node `26.15.0`, pnpm `12.28.0`. `@wgms/user-service` (`2` suites, `4/4` tests) and `@wgms/auth-service` (`5` suites, `11/11` tests) passed: verified field validation (`Asia/Phnom_Penh` default, invalid timezone/control-char/unexpected-field `422`), deny-by-default (`401`/`403`/hidden `404`), `409` duplicate/stale-version conflicts, self-deactivation block (`422`), immediate `/me` `401` lockout + `authzVersion` increment upon deactivation, reactivation restore, `HttpUserAccountLookupAdapter` live HTTP status/fail-closed `503` checks, and transactional `OutboxEvent` emission. Disposable PostgreSQL 16 (`wgms-s204-ci`) run deployed `20261211130000_user_profiles` and passed `verify-local.mjs`, `verify-s1-07.mjs`, `verify-s2-01.mjs`–`verify-s2-04.mjs`, `pnpm.cmd run build`, and `pnpm.cmd run smoke:local` (`exit 0`). Post-edit `pnpm.cmd install --offline --frozen-lockfile`, `format:check`, `lint`, `typecheck`, and `test` exited `0`.
  - Tracking: owner Dim Sareach | branch `feature/WG-S2-04-user-profiles` | reviewer Dim Sareach (approved 2026-12-11).

- [x] **WG-S2-05 — Implement role/permission catalogue and delegated assignments**
  - Priority: P0; dependencies: WG-S2-04 (satisfied).
  - Acceptance/evidence: Permission changes enforce delegation ceiling; no role escalation; audit emitted.
  - Status: **Done — Approved (2026-12-11)** by Dim Sareach. Added `RoleScope` (`PLATFORM`, `EVENT`), `EventAssignmentStatus` (`ACTIVE`, `REVOKED`), `Role`, `Permission`, `RolePermission`, `PlatformRole`, and `EventAssignment` models to [`apps/user-service/prisma/schema.prisma`](../apps/user-service/prisma/schema.prisma) and created [`20261211140000_rbac_catalogue_assignments/migration.sql`](../apps/user-service/prisma/migrations/20261211140000_rbac_catalogue_assignments/migration.sql) with idempotent canonical `Design.md` §7.2 seed data (`PLATFORM_ADMIN` excluding private event permissions per `D03`, `OWNER`, `EVENT_ADMIN`, `COLLECTOR`, `VIEWER`, and 34 scoped permissions). Added [`rbac.entity.ts`](../apps/user-service/src/domain/rbac/rbac.entity.ts), [`PrismaRbacStore`](../apps/user-service/src/infrastructure/persistence/prisma-rbac.store.ts), [`RbacService`](../apps/user-service/src/application/rbac/rbac.service.ts) (authoritative DB role resolution, strict delegation ceiling checks, scope separation, immutable system roles, transactional `authzVersion` increments, and `rbac.*` `OutboxEvent` emission), [`RolesController` / `EventAssignmentsController` / `InternalRbacController`](../apps/user-service/src/infrastructure/http/rbac.controllers.ts), and [`verify-s2-05.mjs`](../infra/postgres/verify-s2-05.mjs).
  - Evidence (2026-12-11): Windows, Node `26.15.0`, pnpm `12.28.0`. `@wgms/user-service` Jest suites passed (`3` suites, `5/5` tests: verified `403` delegation ceiling blocks on custom role escalation and `EVENT_ADMIN` attempting to assign `OWNER` or `PLATFORM_ADMIN`, `422` cross-scope permission rejection, `403` system role immutability, `D03` isolation blocking `PLATFORM_ADMIN` from event assignments, cross-event `403` isolation, `authzVersion` increment & immediate revocation on assignment `DELETE`, and `rbac.*` outbox audit emission). Disposable PostgreSQL 16 (`wgms-s205-ci`) run deployed `20261211140000_rbac_catalogue_assignments` and passed `verify-local.mjs`, `verify-s1-07.mjs`, `verify-s2-01.mjs`–`verify-s2-05.mjs`, `pnpm.cmd run build`, and `pnpm.cmd run smoke:local` (`exit 0`). Post-edit `pnpm.cmd install --offline --frozen-lockfile`, `format:check`, `lint`, `typecheck`, and `test` exited `0`.
  - Tracking: owner Dim Sareach | branch `feature/WG-S2-05-rbac-assignments` | reviewer Dim Sareach (approved 2026-12-11).

- [x] **WG-S2-06 — Implement gateway and service authorization guards**
  - Priority: P0; dependencies: WG-S2-03 (satisfied), WG-S2-05 (satisfied).
  - Acceptance/evidence: Direct service access and cross-scope ID requests denied; deny by default.
  - Status: **Done — Approved (2026-12-11)** by Dim Sareach. Implemented shared [`@wgms/authz`](../packages/authz/src/index.ts) (`EdDsaJwtVerifier`, `extractBearerToken`, `verifyInternalServiceBearer`, `stripSpoofedIdentityHeaders`, `fetchAuthoritativePermissions`, and `authorizeServiceRequest` enforcing Design §7.1 active-account/`authzVersion`/cross-scope ID/`D03` checks and fail-closed `503`), private [`InternalAuthSessionController`](../apps/auth-service/src/infrastructure/http/auth-session.controller.ts) (`GET /internal/sessions/verify` concealed behind `INTERNAL_SERVICE_TOKEN` `404`), authoritative RBAC resolution and constant-time service-token guards in [`UsersController`](../apps/user-service/src/infrastructure/http/user.controllers.ts) and [`RolesController` / `EventAssignmentsController` / `InternalRbacController`](../apps/user-service/src/infrastructure/http/rbac.controllers.ts) (removing `x-actor-permissions` header trust), default-deny perimeter [`GatewayProxyService`](../apps/gateway/src/proxy/gateway-proxy.service.ts) and [`GatewayProxyController`](../apps/gateway/src/proxy/gateway-proxy.controller.ts) (`/api/v1/*` catch-all after JSON parsing, concealing `/internal/*` as `404`, enforcing EdDSA JWT + session verification + RBAC + cross-scope body/query ID checks and header sanitization before proxying), and [`verify-s2-06.mjs`](../infra/postgres/verify-s2-06.mjs).
  - Evidence (2026-12-11): Windows, Node `26.15.0`, pnpm `12.28.0`. Workspace suites passed: `@wgms/authz` (`1` suite, `2/2` tests), `gateway` (`3` suites, `11/11` tests in [`gateway-proxy.spec.ts`](../apps/gateway/src/proxy/gateway-proxy.spec.ts) & existing gateway specs verifying `401` unauthenticated/spoofed/forged/PII/revoked/deactivated/stale-`authzVersion`, concealed `404` on `/internal/*`, `403` on unauthorized platform & cross-event/body/query ID mismatches + `D03` isolation, and fail-closed `503` on upstream outage), `@wgms/user-service` (`3` suites, `5/5` tests confirming `401` direct access & `403` spoofed `x-actor-permissions`), and `@wgms/auth-service` (`5` suites, `11/11` tests). Disposable PostgreSQL 16 + RabbitMQ (`wgms-s206-ci`) run deployed all migrations and passed `verify-local.mjs`, `verify-s1-07.mjs`, `verify-s2-01.mjs`–`verify-s2-06.mjs` (real DB + `auth-service` + `user-service` + `gateway` login/RBAC/cross-event/body-mismatch/logout/deactivation flow), and `pnpm.cmd run smoke:local` (`exit 0`). Post-edit `pnpm.cmd install --offline --frozen-lockfile`, `format:check`, `build`, `lint`, `typecheck`, and `test` exited `0`.
  - Tracking: owner Dim Sareach | branch `feature/WG-S2-06-gateway-service-guards` | reviewer Dim Sareach (approved 2026-12-11).

- [x] **WG-S2-07 — Implement Auth.js BFF and protected application shell**
  - Priority: P0; dependencies: WG-S2-03 (satisfied), WG-S2-06 (satisfied).
  - Acceptance/evidence: Secure cookie and CSRF controls; no access token in client storage; session failure redirects safely.
  - Status: **Done — Approved (2026-12-11)** by Dim Sareach. Installed `next-auth@5.0.0-beta.32` (`@auth/core@0.41.3`) in `@wgms/web` (`pnpm audit --audit-level high` exited `0`) and linked `@wgms/api-client`, `@wgms/contracts`, and `@wgms/ui`. Implemented server-only Auth.js BFF in [`auth.ts`](../apps/web/src/auth.ts) and [`[...nextauth]/route.ts`](../apps/web/src/app/api/auth/%5B...nextauth%5D/route.ts) (opaque `bffSessionId` inside encrypted `HttpOnly` `SameSite=Lax` cookie, `Secure` in production HTTPS; `session()` exposes only `{ id, name }`), server token custody + AES-256-GCM KV option + single-flight serialized refresh lock in [`bff-token-store.ts`](../apps/web/src/lib/auth/bff-token-store.ts), [`gateway-auth-client.ts`](../apps/web/src/lib/auth/gateway-auth-client.ts), [`security.ts`](../apps/web/src/lib/auth/security.ts) (open-redirect sanitizer & strict same-origin mutation CSRF checks), [`bff-session.ts`](../apps/web/src/lib/auth/bff-session.ts), allowlisted [`/api/bff/me`](../apps/web/src/app/api/bff/me/route.ts) (`GET`/`PATCH`) & [`/api/bff/logout`](../apps/web/src/app/api/bff/logout/route.ts) (`POST`), Edge request gate & security headers in [`proxy.ts`](../apps/web/src/proxy.ts), `GET /me/permissions` in [`user.controllers.ts`](../apps/user-service/src/infrastructure/http/user.controllers.ts) + [`gateway-proxy.service.ts`](../apps/gateway/src/proxy/gateway-proxy.service.ts), and WCAG/theme-token protected shell UI ([`app-shell.tsx`](../apps/web/src/components/shell/app-shell.tsx), [`nav-config.ts`](../apps/web/src/components/shell/nav-config.ts), [`login-form.tsx`](../apps/web/src/components/auth/login-form.tsx), `/`, `/login`, `/dashboard`, `/events`, `/notifications`, `/settings`, `/admin/users`, `/admin/roles`).
  - Evidence (2026-12-11): Windows, Node `26.15.0`, pnpm `12.28.0`. Workspace suites passed: `@wgms/web` (`2` suites, `6/6` tests in [`env.spec.ts`](../apps/web/src/lib/env.spec.ts) & [`bff-auth.spec.ts`](../apps/web/src/lib/auth/bff-auth.spec.ts) proving open-redirect sanitization, cross-origin CSRF `403`, AES-256-GCM encrypted KV custody, `3 -> 1` single-flight refresh serialization, immediate revocation cleanup, fail-closed `503`, and dynamic admin nav hiding), `@wgms/user-service` (`3` suites, `5/5`), and `gateway` (`3` suites, `11/11`). Disposable PostgreSQL 16 + RabbitMQ (`wgms-s207-ci`) run deployed all migrations and passed `verify-local.mjs`, `verify-s1-07.mjs`, `verify-s2-01.mjs`–`verify-s2-07.mjs` (full real HTTP credentials sign-in through Next.js BFF -> Gateway -> Auth/User service, `HttpOnly` cookie, zero `accessToken`/`refreshToken`/`bffSessionId`/`eyJ` in `/api/auth/session` or SSR HTML, `/dashboard` `200`, non-admin `/admin/users` `Access denied`, CSRF `403`, logout revocation + `307` redirect), `pnpm.cmd run smoke:local` (`exit 0`, verifying `/ -> /login` + `/login` `200`), and `pnpm.cmd audit --audit-level high` (`0` high/critical, `1` moderate). Post-edit `pnpm.cmd install --offline --frozen-lockfile`, `format:check`, `build`, `lint`, `typecheck`, and `test` exited `0`.
  - Review rerun (2026-12-11): Windows, Node `26.15.0`, pnpm `12.28.0`. `pnpm.cmd run format:check`, `lint`, `typecheck`, `build`, `test`, and `git diff --check` exited `0`. Build and tests required a rerun with worker access after `spawn EPERM` in the sandbox. On a disposable loopback PostgreSQL 16 and RabbitMQ stack, `node infra/postgres/provision-local.mjs`, `pnpm.cmd --filter '@wgms/*-service' run db:migrate`, `node infra/postgres/verify-local.mjs`, `node infra/postgres/verify-s2-07.mjs`, and `pnpm.cmd run smoke:local` exited `0`. The disposable stack and its generated credentials were removed.
  - Review correction (ADR-002/D04, 2026-12-11): The BFF now requires HTTPS shared KV on Vercel and for production configurations outside loopback. The Redis adapter atomically claims the encrypted session before rotation and publishes new tokens only while it owns that claim. An interrupted refresh expires the claim and requires sign-in. Logout during rotation prevents the delayed write from restoring the session.
  - Verification (Windows, Node 26.15.0, pnpm 12.28.0): `pnpm.cmd --filter @wgms/web exec jest --runInBand` passed all seven tests, including concurrent refreshes from independent worker runtimes. A local integration run used two production-mode Next.js processes, Redis 7 behind a loopback HTTP adapter, and a synthetic gateway. Both concurrent requests to `/api/bff/me` returned 200 after one issuer rotation. Logout won a concurrent write, and an interrupted refresh expired without another issuer call. The existing `node infra/postgres/verify-s2-07.mjs` and `pnpm.cmd run smoke:local` also passed on fresh PostgreSQL 16 and RabbitMQ.
  - After the correction, `pnpm.cmd run format:check`, `lint`, `typecheck`, `build`, and `git diff --check` exited 0. The first workspace test run failed in auth-service while lint and typecheck were running. A full `pnpm.cmd run test` rerun exited 0, including all eleven auth-service tests.
  - Tracking: owner Dim Sareach | branch `feature/WG-S2-07-authjs-bff-shell` | reviewer Dim Sareach (approved 2026-12-11).

- [x] **WG-S2-08 — Build login, recovery, account and user/role screens**
  - Priority: P0; dependencies: WG-S2-02, WG-S2-04, WG-S2-05, WG-S2-07.
  - Acceptance/evidence: Forms have accessible labels, loading/error states and permission-aware actions.
  - Status: **Done — Approved (2026-12-11)** by Dim Sareach. Implemented recovery routes ([forgot-password](../apps/web/src/app/forgot-password/page.tsx), [reset-password](../apps/web/src/app/reset-password/page.tsx), [verify-email](../apps/web/src/app/verify-email/page.tsx), [`RecoveryForm`](../apps/web/src/components/auth/recovery-form.tsx)) with `no-referrer`, URL fragment/query token stripping, and `no-store` headers in [`proxy.ts`](../apps/web/src/proxy.ts); linked recovery from [`LoginForm`](../apps/web/src/components/auth/login-form.tsx); implemented validated Server Actions and BFF gateway wrapper in [`actions.ts`](../apps/web/src/lib/account/actions.ts) and [`gateway.ts`](../apps/web/src/lib/account/gateway.ts) (same-origin CSRF checks, `expectedVersion` optimistic concurrency, permission gates, generic recovery messages); built accessible profile/preferences/active-session revoke controls on [`settings/page.tsx`](../apps/web/src/app/(protected)/settings/page.tsx) (applying `data-theme` in [`layout.tsx`](../apps/web/src/app/(protected)/layout.tsx)), directory filtering/pagination/creation/activation/deactivation/platform-role assignment on [`admin/users/page.tsx`](../apps/web/src/app/(protected)/admin/users/page.tsx), role creation/editing/permission assignment on [`admin/roles/page.tsx`](../apps/web/src/app/(protected)/admin/roles/page.tsx), shared accessible inputs/fieldsets/focus styles in [`AccountForm`](../apps/web/src/components/account/account-form.tsx), [`fields.tsx`](../apps/web/src/components/account/fields.tsx), [`error.tsx`](../apps/web/src/app/(protected)/error.tsx), and [`globals.css`](../apps/web/src/app/globals.css), plus unit suite [`actions.spec.ts`](../apps/web/src/lib/account/actions.spec.ts) and PostgreSQL E2E script [`verify-s2-08.mjs`](../infra/postgres/verify-s2-08.mjs).
  - Evidence (2026-12-11): Windows, Node `26.15.0`, pnpm `12.28.0`. Fixed Prettier formatting and 2 `@typescript-eslint/no-non-null-assertion` lint errors in [`actions.spec.ts`](../apps/web/src/lib/account/actions.spec.ts) and added `no-store` cache headers for recovery paths in [`proxy.ts`](../apps/web/src/proxy.ts). Workspace `format:check`, `lint`, `typecheck`, `build` (all 22 packages including `next build`), and `test` (`@wgms/web`: 3 suites, `11/11` tests passing across `env.spec.ts`, `actions.spec.ts`, `bff-auth.spec.ts`) all exited `0`. Disposable PostgreSQL 16 + RabbitMQ (`wgms-s208-ci`) run deployed all migrations and passed `verify-local.mjs`, `verify-s1-07.mjs`, `verify-s2-07.mjs`, `verify-s2-08.mjs` (`/login`, `/forgot-password`, `/reset-password`, `/verify-email` `200` + `no-store`; member `/settings` `200` + `/admin/roles` `Access denied`; `PLATFORM_ADMIN` `/admin/users` + `/admin/roles` `200` with zero `eyJ` leaks in SSR HTML), and `smoke:local` (`exit 0`), followed by container/credential teardown.
  - Tracking: owner Dim Sareach | branch `feature/WG-S2-07-authjs-bff-shell` | reviewer Dim Sareach (approved 2026-12-11).

- [x] **WG-S2-09 — Persist authentication and permission audit events**
  - Priority: P0; dependencies: WG-S2-03, WG-S2-05.
  - Acceptance/evidence: Actor, action, timestamp and correlation recorded; tokens and passwords redacted.
  - Status: **Done — Approved (2026-12-11)** by Dim Sareach. Implemented `@wgms/observability` RabbitMQ topology (`wgms.domain.events` / `wgms.domain.dlx` / bounded retry + DLQ + `OutboxEvent` relay via `FOR UPDATE SKIP LOCKED` with `amqplib@2.4.3`), `auth-service` (`OutboxEvent` schema + migration `20261211150000_auth_outbox`, login/refresh/reuse/logout/revoke/verification/invite/reset/blocked-signup audit emission), `user-service` (`UserOutboxRelay` with `actorUserId`), `audit-service` (idempotent `InboxEvent` deduplication, append-only `AuditEntry` persistence with recursive secret/PII redaction, internal + authorized `/admin/audit-logs` & `/events/:eventId/audit-logs` D03 endpoints), and `gateway` `/admin/audit-logs` & `/events/:eventId/audit-logs` proxy routes. Verified via `pnpm.cmd run build` (22 packages exit `0`), `pnpm.cmd run test` (`@wgms/observability` `4/4`, `@wgms/auth-service` `11/11`, `@wgms/user-service` `5/5`, `@wgms/audit-service` `4/4`, `@wgms/gateway` `12/12`), `pnpm.cmd run lint`, `pnpm.cmd run typecheck`, `pnpm.cmd run format:check`, and disposable Docker PostgreSQL 16 + RabbitMQ 3 verification (`verify-local.mjs`, `verify-s1-07.mjs`, `infra/postgres/verify-s2-09.mjs`, `smoke:local`).
  - Tracking: owner Dim Sareach | branch `feature/WG-S2-09-audit-events` | test evidence `infra/postgres/verify-s2-09.mjs` + workspace tests | reviewer Dim Sareach (approved 2026-12-11).

- [x] **WG-S2-10 — Run identity integration and negative security tests**
  - Priority: P0; dependencies: WG-S2-06, WG-S2-07, WG-S2-08, WG-S2-09.
  - Acceptance/evidence: AC-M01,02,21,23 and AT-15 pass; AT-01 prerequisites verified with synthetic resources.
  - Status: **Done — Approved (2026-12-11)** by Dim Sareach. Implemented full Sprint 2 negative security and identity integration suite in [`verify-s2-10.mjs`](../infra/postgres/verify-s2-10.mjs) using deterministic synthetic resources (`createSyntheticWgmsFixtures()` covering two isolated events `eventA`/`eventB` and five roles `PLATFORM_ADMIN`, `OWNER`, `EVENT_ADMIN`, `COLLECTOR`, `VIEWER`) plus [`gateway-proxy.spec.ts`](../apps/gateway/src/proxy/gateway-proxy.spec.ts) `D03` audit route tests. Executed complete clean-slate disposable Docker PostgreSQL 16 + RabbitMQ 3 verification across `verify-local.mjs`, `verify-s1-07.mjs`, `verify-s2-01.mjs`–`verify-s2-10.mjs`, and `smoke:local` (all exit `0`): `AT-01 prerequisites`, `AC-M01` (signup block, enumeration-safe login, refresh rotation + reuse family revocation, single-use reset token, forged JWT `401`), `AC-M02` + `AT-15` (0s immediate deactivation lockout across `/api/v1/me`, `/api/bff/me`, and `/dashboard`, cross-event isolation), `AC-M21` (delegation ceiling `403`, `D03` platform/event isolation, immediate assignment revocation `authzVersion` invalidation), and `AC-M23` (direct service boundary fail-closed `401`/`404`, spoofed header overwrite, BFF CSRF `403`, open-redirect guard, and redacted RabbitMQ `AuditEntry` persistence).
  - Tracking: owner Dim Sareach | branch `feature/WG-S2-09-audit-events` | test evidence `infra/postgres/verify-s2-10.mjs` + `verify-s2-01`..`09` + workspace suite | reviewer Dim Sareach (approved 2026-12-11).

- [x] **WG-S2-11 — Approve G1**
  - Priority: P0; dependencies: WG-S2-10.
  - Acceptance/evidence: Technical and security reviewers approve CI, environment, identity and authorization evidence.
  - Status: **Done — Approved (2026-12-11)** by Dim Sareach. Gate `G1` identity, session, BFF cookie/CSRF, RBAC isolation (`D03`/`D04`), RabbitMQ audit persistence/redaction, negative security suite (`verify-s2-01`–`verify-s2-10`), `format:check`, `lint`, `typecheck`, `build` (`22/22`), `test` (`21/21` projects), `git diff --check`, and `pnpm.cmd audit --audit-level high` (`0` high/critical) verified and approved.
  - Tracking: owner Dim Sareach | branch `feature/WG-S2-09-audit-events` | test evidence `WG-S2-01`–`WG-S2-10` verification suite | reviewer Dim Sareach (approved 2026-12-11).

### S3 — Wedding events, details and event-level assignments

**Gate:** G2 prerequisite  
**Inherited traceability:** FR-04,05; AC-M04,05
**Sprint prerequisites:** WG-S2-11

- [x] **WG-S3-01 — Implement Wedding Event schema and lifecycle transitions**
  - Priority: P0; dependencies: sprint prerequisites.
  - Acceptance/evidence: Valid transition matrix enforced; archive and reopen audited; invalid transitions denied.
  - Review (2026-12-14) — `feature/WG-S3-01-event-lifecycle` from `6a0f5fa`. FR-04, AC-M04, BR-09, AT-14, D07. Event-service owns the new additive migration, internal lifecycle command, version checks, append-only history and transactional outbox. No public route, grant changes or deployment. Event admins still require explicit events.transition permission, excluded by the seeded role. Confirm delegation policy before API integration. Owner provisioning follows in WG-S3-02. The live authorization adapter, closure gate and relay are not connected in this slice.
  - Windows, Node 26.3.1, pnpm 12.28.0 — `pnpm.cmd --filter @wgms/event-service run build`, `lint`, `typecheck` and `test` (46/46), plus `node apps/event-service/node_modules/prisma/build/index.js migrate deploy --schema apps/event-service/prisma/schema.prisma` and `node infra/postgres/verify-s3-01.mjs` on disposable PostgreSQL 16 with WGMS_TEST_EVENT_URL. Accepted by project owner in session 2026-12-14 after PR #2 (2b11a1d). Keep history intact and use a forward migration for recovery.

- [x] **WG-S3-02 — Implement owner provisioning and assignment reconciliation**
  - Priority: P0; dependencies: WG-S3-01.
  - Acceptance/evidence: Partial assignment failure leaves event inaccessible until safe reconciliation.
  - Review (2026-12-14) — `feature/WG-S3-02-owner-provisioning`, based on merged WG-S3-01 and local launcher `aec6809`. FR-04, AC-M04, NFR-04. Event migration `20261214020000_owner_provisioning`, staged creation, owner confirmation, retry and atomic outbox. User bootstrap rejects conflicts and revoked grants. The launcher runs one recovery pass. No new external endpoint or role grants. Preserve pending records on rollback and recover forward.
  - Windows, Node 26.3.1, pnpm 12.28.0. `pnpm.cmd --filter @wgms/event-service --filter @wgms/user-service run` with build, lint, typecheck and test exited 0 (54 Event and 5 User tests). Disposable PostgreSQL 16, both service migration chains and `node infra/postgres/verify-s3-01.mjs`, `node infra/postgres/verify-s3-02.mjs` exited 0. Verified unavailability, lost acknowledgment, conflicting and concurrent retries, deactivation and revocation. Accepted by project owner in session 2026-12-14 after PR #3 (6258973), CI run 49148702085. WG-S3-03 authorized.

- [x] **WG-S3-03 — Implement event settings, timezone and wedding metadata APIs**
  - Priority: P0; dependencies: WG-S3-01, WG-S3-02.
  - Acceptance/evidence: Explicit timezone and validated metadata; event scope enforced on every request.
  - Review (2026-12-14) — `feature/WG-S3-03-event-settings` from `6258973`. FR-04/05, AC-M04/05, D03/D07/D08. Gateway and Event GET/PATCH details and settings, User authorization, versioned updates and atomic outbox. See Design §6.1. Additive migration `20261214030000_event_settings`. Preserve settings and recover forward. File linking and outbox delivery remain separate. Approved by the project owner in session on 2026-12-14. PR pending.
  - Windows, Node 26.15.0, pnpm 12.28.0. `pnpm.cmd --filter @wgms/event-service --filter @wgms/gateway run` with `build`, `lint`, `typecheck`, `test --runInBand` exited 0 (69 Event and 13 Gateway tests). Initial lint failed on test assertions, corrected. Sandbox denied Jest workers, in-band passed. `pnpm.cmd run format:check` exited 1 on Windows line endings. `pnpm.cmd exec prettier --check "**/*.{ts,tsx,js,mjs,json,yml,yaml}" --end-of-line auto` exited 0.
  - Disposable loopback PostgreSQL 16 with separate runtime and migration roles. For each of event and user, `node apps/<service>-service/node_modules/prisma/build/index.js migrate deploy --schema apps/<service>-service/prisma/schema.prisma` exited 0. With WGMS_TEST_EVENT_URL and WGMS_TEST_USER_URL, `node infra/postgres/verify-s3-01.mjs`, `node infra/postgres/verify-s3-02.mjs` and `node infra/postgres/verify-s3-03.mjs` exited 0. Verified real Event/User HTTP authorization, cross-event denial, revocation, dependency outage, UTC persistence, archive restrictions, concurrency and audit rollback.

- [x] **WG-S3-04 — Implement staff assignment APIs and delegation tests**
  - Priority: P0; dependencies: WG-S3-02.
  - Acceptance/evidence: Owner/admin assign only permitted event roles; cross-event references rejected.
  - Review (2026-12-14) — `feature/WG-S3-04-staff-assignments` from `6258973` with accepted WG-S3-03 changes still local. FR-04-11, FR-21-02/03, AC-M04/21, BR-09, D03. Extended the WG-S2-05 User assignment APIs and added a private Event state check. See Design §6.1 for rollout order and the in-flight archive limitation. No new migration or permission grants. Approved by the project owner in session on 2026-12-14. PR pending.
  - Windows, Node 26.15.0, pnpm 12.28.0. `pnpm.cmd --filter @wgms/event-service --filter @wgms/user-service run` with `build`, `lint`, `typecheck` exited 0. `pnpm.cmd --filter @wgms/event-service --filter @wgms/user-service --filter @wgms/gateway run test --runInBand` exited 0 (69 Event, 5 User, 13 Gateway).
  - Disposable PostgreSQL 16 with separate roles, Event and User migration chains applied. `node infra/postgres/verify-s3-01.mjs` through `node infra/postgres/verify-s3-04.mjs` exited 0 with WGMS_TEST_EVENT_URL and WGMS_TEST_USER_URL. Covered cross-event assignment IDs, duplicate grants, audit attribution, stale versions, revocation, pending events, archive/cancellation and service outage. Added WG-S3-04 check to PR workflow. Syntax checked the two adapted Sprint 2 scripts and tested their isolated state fixture. Full Sprint 2 suites and hosted CI not rerun. WG-S3-05 authorized.

- [x] **WG-S3-05 — Build event list, create/edit, details, selector and archive controls**
  - Priority: P0; dependencies: WG-S3-03, WG-S3-04.
  - Acceptance/evidence: Responsive event workflow; permission checks and archive read-only behavior reflected.
  - Review (2026-12-14) — `feature/WG-S3-05-event-ui` from `6258973`, including local WG-S3-03/04 changes. FR-04/05, AC-M04/05, BR-09, D03, D07. Private web directory, selector, details, editor and lifecycle controls. Gateway routes to existing Event provisioning and lifecycle commands with User permissions. See Design §6.1. No new migration. D07 requires Gift closure confirmation before archive, so archive remains disabled and returns 409 until that integration exists. Approved by the project owner in session on 2026-12-14. PR pending. WG-S3-06 authorized.
  - Windows, Node 26.15.0, pnpm 12.28.0. Owner approved `pnpm.cmd --filter @wgms/web add react-hook-form@7 @tanstack/react-table@8` (7.93.0 and 8.21.3, MIT, compatible with React 19). `pnpm.cmd audit --audit-level high` exited 0 with one moderate advisory. Web, Event, User, Gateway and authz builds, typecheck, lint and `run test --runInBand` exited 0 (19 + 69 + 5 + 14 + 2 tests). Corrected a type-only import and reran the Next build with worker permission after sandbox EPERM. Changed-file Prettier and `git diff --check` passed.
  - Disposable PostgreSQL 16, separate runtime and migrator roles. `node infra/postgres/verify-s3-01.mjs` through `node infra/postgres/verify-s3-04.mjs` exited 0, including `verify-s3-05.mjs` via the live two-service fixture in 03. Covered list isolation, revocation, idempotency, transitions and blocked archive. Local headless Chrome against the production web build and loopback Auth, User, Event and Gateway passed synthetic login, create, edit, filters, selection, lifecycle and 375px layout checks after correcting a first-focus selector timeout. A second run with a corrected synthetic version number confirmed the closure block, read-only archive and viewer screens, and access denial after revocation. Archived fixture setup used a simulated closure confirmation. Hosted CI pending.

- [x] **WG-S3-06 — Implement event-aware query caching and context switch cancellation**
  - Priority: P0; dependencies: WG-S3-05.
  - Acceptance/evidence: AT-22: late responses from previous event never render in new context.
  - Review (2026-12-14) — `feature/WG-S3-06-event-query-isolation` from `6258973`, including accepted local WG-S3-03 through 05 work. See Design §10 for query scope, cancellation and access changes. No migration. Approved by the project owner in session on 2026-12-14. PR and hosted CI pending.
  - Windows, Node 26.15.0, pnpm 12.28.0. Owner approved `pnpm.cmd --filter @wgms/web add @tanstack/react-query@5` (5.108.7, MIT, React 19 compatible). `pnpm.cmd audit --audit-level high` passed with one moderate advisory.
  - `pnpm.cmd --filter @wgms/web run` with `typecheck`, `lint`, `test --runInBand` (28 tests in 6 suites) and `build` passed. Changed web source passed Prettier. See `lib/events/queries.spec.ts` and `lib/events/bff.spec.ts` for repeatable isolation tests.
  - Local Chrome mobile run against production web build, gateway, Auth, User and Event services with disposable PostgreSQL 16 fixtures passed. Held A's response despite cancellation, switched via selector to B, verified abort, then released A and observed no A venue in B. Mobile width, create/edit, filtering, lifecycle, archive restrictions, viewer and revoked access checks passed.

- [x] **WG-S3-07 — Run event isolation, lifecycle and provisioning tests**
  - Priority: P0; dependencies: WG-S3-02, WG-S3-03, WG-S3-04, WG-S3-06.
  - Acceptance/evidence: Owner A denied event B; AC-M04,05 pass; audit records present.
  - Review (2026-12-14) — `feature/WG-S3-07-event-verification` from `6258973`, building on local `WG-S3-03`–`06` work. Added standalone end-to-end verification in [`verify-s3-07.mjs`](../infra/postgres/verify-s3-07.mjs) (preserving `verifyOwners` export used by `verify-s3-05.mjs`) and wired it into [`.github/workflows/pr-checks.yml`](../.github/workflows/pr-checks.yml). Approved by the project owner in session on 2026-12-14; PR and hosted CI pending. WG-S4-01 authorized.
  - Windows, Node `26.15.0`, pnpm `12.28.0`. `pnpm.cmd run lint`, `pnpm.cmd run typecheck`, `pnpm.cmd run build` (all 22 packages including `@wgms/web`), and `pnpm.cmd run test` (all 21 testable packages including `@wgms/web` `28/28`, `@wgms/event-service` `69/69`, `@wgms/user-service` `5/5`, `@wgms/gateway` `14/14`, `@wgms/auth-service` `11/11`, `@wgms/audit-service` `4/4`, `@wgms/authz` `2/2`) exited `0`. `pnpm.cmd exec prettier --check infra/postgres/verify-s3-07.mjs .github/workflows/pr-checks.yml --end-of-line auto` and `git diff --check` exited `0`.
  - Disposable PostgreSQL 16 + RabbitMQ 3 (`wgms-s307-pg` on `127.0.0.1:5441`, `wgms-s307-rmq` on `127.0.0.1:5681`, separate `*_migrator` and `*_app` roles, containers removed after run): applied all `auth` (5), `user` (3), `event` (4), and `audit` (2) migrations and passed `verify-s3-01.mjs` through `verify-s3-04.mjs` (including `verify-s3-05.mjs`) plus standalone `verify-s3-07.mjs` (`exit 0`). Verified real EdDSA JWT Gateway ingress across `auth-service`, `user-service`, `event-service`, `audit-service`, and `gateway`: incomplete `OwnerProvisioning` invisibility, idempotent owner assignment & conflict `409`, `authzVersion` session refresh, `Owner A` vs `Owner B` & unassigned `PLATFORM_ADMIN` (`D03`) `403` isolation with zero private leakage, cross-scope query/body rejection, `EVENT_ADMIN`/`COLLECTOR`/`VIEWER` delegation boundaries, `AC-M05` date/timezone/currency validation & `expectedVersion` `409`, `AC-M04`/`BR-09` lifecycle transitions + `ARCHIVED`/`CANCELLED` read-only enforcement + audited reopening, `0s` assignment revocation (`401`->refresh->`403`) & deactivation (`401`), `EventStatusHistory` & redacted `OutboxEvent` records, and RabbitMQ -> `AuditEntry` persistence + `/api/v1/events/:id/audit-logs` scoping. Note: `event-service` outbox relay to RabbitMQ remains deferred per `WG-S3-03` (`OutboxEvent` and `EventStatusHistory` verified in `wgms_event_db`; `rbac.*` `AuditEntry` verified via RabbitMQ in `wgms_audit_db`).
  - Tracking: owner Dim Sareach | branch `feature/WG-S3-07-event-verification` | issue/PR pending | reviewer pending.

### S4 — Guest administration, categories and groups

**Gate:** G2  
**Inherited traceability:** FR-06,07; AC-M06,07
**Sprint prerequisites:** WG-S3-07

- [x] **WG-S4-01 — Implement event-scoped guest schema, validation and archive**
  - Priority: P0; dependencies: sprint prerequisites.
  - Acceptance/evidence: Guest references and nonblank names validated; archived records preserved.
  - Review (2026-12-14) — `feature/WG-S4-01-guest-schema` from `6258973`, building on approved in-session `WG-S3-03`–`07` changes. Added `Guest` (`D16` separate expected vs actual attendance, `[eventId, id]` composite unique, nonblank/non-negative `CHECK` constraint, `REVOKE DELETE`) and `OutboxEvent` in [`schema.prisma`](../apps/guest-service/prisma/schema.prisma) and [`20261214040000_guest_core/migration.sql`](../apps/guest-service/prisma/migrations/20261214040000_guest_core/migration.sql). Implemented strict validation & cursor pagination in [`guest-fields.ts`](../apps/guest-service/src/guest-fields.ts), [`GuestService`](../apps/guest-service/src/guest.service.ts), [`EventStateClient`](../apps/guest-service/src/event-state.client.ts), [`GuestController`](../apps/guest-service/src/guest.controller.ts), and [`InternalGuestController`](../apps/guest-service/src/internal-guest.controller.ts); wired `GUEST_SERVICE_ORIGIN` & `/events/:eventId/guests*` routing in [`gateway-proxy.service.ts`](../apps/gateway/src/proxy/gateway-proxy.service.ts), [`.env.example`](../.env.example), [`start.mjs`](../infra/dev/start.mjs), and [`.github/workflows/pr-checks.yml`](../.github/workflows/pr-checks.yml). Approved by the project owner in session on 2026-12-14; PR and hosted CI pending. WG-S4-02 authorized.
  - Windows, Node `26.15.0`, pnpm `12.28.0`. `pnpm.cmd install --offline` linked `@wgms/authz` into `@wgms/guest-service`. `pnpm.cmd run lint`, `pnpm.cmd run typecheck`, `pnpm.cmd run build` (all 22 packages), and `pnpm.cmd run test` (all 21 testable packages including `@wgms/guest-service` `2/2` suites `7/7` tests and `@wgms/gateway` `3/3` suites `15/15` tests) exited `0`. Disposable PostgreSQL 16 (`wgms-s401-pg` on `127.0.0.1:5442`, separate `*_migrator`/`*_app` roles, container removed) applied `auth`, `user`, `event`, and `guest` migrations (`20261214040000_guest_core`) and passed [`verify-s4-01.mjs`](../infra/postgres/verify-s4-01.mjs) and [`verify-s3-07.mjs`](../infra/postgres/verify-s3-07.mjs) (`exit 0`). Verified PostgreSQL `CHECK` & `REVOKE DELETE`, pending-event rejection, `D10`/`D16` validation, cross-event `404` concealment, `D03` & role isolation (`VIEWER`/`COLLECTOR`/`OWNER`), optimistic concurrency & archived read-only `409`, cursor pagination, internal reference endpoint, `BR-09` cancelled-event write denial, and PII-redacted `OutboxEvent` rows.
  - Tracking: owner Dim Sareach | branch `feature/WG-S4-01-guest-schema` | issue/PR pending | reviewer pending.

- [x] **WG-S4-02 — Implement category/group schemas and membership APIs**
  - Priority: P0; dependencies: WG-S4-01.
  - Acceptance/evidence: Cross-event membership rejected; category deletion follows approved reference policy.
  - Review (2026-12-14) — `feature/WG-S4-02-guest-categories-groups` from `6258973`, building on `WG-S4-01`. Added `GuestCategory`, `GuestGroup`, `GuestGroupMember`, composite FKs (`Guest.(eventId, categoryId) -> GuestCategory.(eventId, id) ON DELETE RESTRICT`, `GuestGroupMember.(eventId, groupId) -> GuestGroup.(eventId, id) ON DELETE CASCADE`, `GuestGroupMember.(eventId, guestId) -> Guest.(eventId, id) ON DELETE RESTRICT`), and event-scoped normalized uniqueness in [`schema.prisma`](../apps/guest-service/prisma/schema.prisma) and [`20261214050000_guest_categories_groups/migration.sql`](../apps/guest-service/prisma/migrations/20261214050000_guest_categories_groups/migration.sql). Implemented [`GuestTaxonomyService`](../apps/guest-service/src/guest-taxonomy.service.ts), [`GuestTaxonomyController`](../apps/guest-service/src/guest-taxonomy.controller.ts), shared [`guest-auth.ts`](../apps/guest-service/src/guest-auth.ts), active-category linkage in [`GuestService`](../apps/guest-service/src/guest.service.ts), Gateway `groups.manage` routes in [`gateway-proxy.service.ts`](../apps/gateway/src/proxy/gateway-proxy.service.ts), and CI entry in [`.github/workflows/pr-checks.yml`](../.github/workflows/pr-checks.yml). Approved by the project owner in session on 2026-12-14; PR and hosted CI pending. WG-S4-03 authorized.
  - Windows, Node `26.15.0`, pnpm `12.28.0`. `pnpm.cmd run lint`, `pnpm.cmd run typecheck`, `pnpm.cmd run build` (all 22 packages), and `pnpm.cmd run test` (all 21 testable packages including `@wgms/guest-service` `3/3` suites `10/10` tests and `@wgms/gateway` `3/3` suites `16/16` tests) exited `0`. Disposable PostgreSQL 16 (`wgms-s401-pg` on `127.0.0.1:5442`, separate `*_migrator`/`*_app` roles, container removed) applied all `auth`, `user`, `event`, and `guest` migrations (`20261214050000_guest_categories_groups`) and passed [`verify-s4-01.mjs`](../infra/postgres/verify-s4-01.mjs), [`verify-s4-02.mjs`](../infra/postgres/verify-s4-02.mjs), and [`verify-s3-07.mjs`](../infra/postgres/verify-s3-07.mjs) (`exit 0`). Verified `groups.manage` permission matrix, case-insensitive event-scoped uniqueness, category reference deletion `409` + archive preservation, unreferenced category deletion, composite FK cross-event blocking, archived guest membership denial, idempotent `PUT` memberships, `BR-09` cancelled-event blocking, and PII-redacted outbox events.
  - Tracking: owner Dim Sareach | branch `feature/WG-S4-02-guest-categories-groups` | issue/PR pending | reviewer pending.

- [x] **WG-S4-03 — Implement guest search, filters, pagination and duplicate hints**
  - Priority: P0; dependencies: WG-S4-01, WG-S4-02.
  - Acceptance/evidence: Indexed query bounded; hints do not forbid legitimate same-name guests.
  - Review (2026-12-14) — `feature/WG-S4-03-guest-search-duplicates` from `6258973`, building on `WG-S4-01` and `WG-S4-02`. Added additive index migration [`20261214060000_guest_search_indexes/migration.sql`](../apps/guest-service/prisma/migrations/20261214060000_guest_search_indexes/migration.sql) (`phone`, `email`, and `(eventId, archivedAt, normalizedName, id)`). Implemented allowlist filters (`q`, `categoryId`, `groupId`, `expectedAttendanceStatus`, `actualAttendanceStatus`, `includeArchived`), allowlist sorting (`createdAt_desc`, `name_asc`) with bounded `(limit <= 100)` keyset cursor pagination, category/group relation projections, and non-blocking duplicate hints (`GET /events/:eventId/guests/duplicates` plus `meta.duplicateHints` on create/update) in [`guest-fields.ts`](../apps/guest-service/src/guest-fields.ts), [`GuestService`](../apps/guest-service/src/guest.service.ts), and [`GuestController`](../apps/guest-service/src/guest.controller.ts), plus CI check in [`.github/workflows/pr-checks.yml`](../.github/workflows/pr-checks.yml). Approved by the project owner in session on 2026-12-14; PR and hosted CI pending. WG-S4-04 authorized.
  - Windows, Node `26.15.0`, pnpm `12.28.0`. `pnpm.cmd run lint`, `pnpm.cmd run typecheck`, `pnpm.cmd run build` (all 22 packages), and `pnpm.cmd run test` (all 21 testable packages including `@wgms/guest-service` `3/3` suites `11/11` tests and `@wgms/gateway` `3/3` suites `17/17` tests) exited `0`. Disposable PostgreSQL 16 (`wgms-s401-pg` on `127.0.0.1:5442`, separate `*_migrator`/`*_app` roles, container removed) applied all `auth`, `user`, `event`, and `guest` migrations (`20261214060000_guest_search_indexes`) and passed [`verify-s4-01.mjs`](../infra/postgres/verify-s4-01.mjs), [`verify-s4-02.mjs`](../infra/postgres/verify-s4-02.mjs), [`verify-s4-03.mjs`](../infra/postgres/verify-s4-03.mjs), and [`verify-s3-07.mjs`](../infra/postgres/verify-s3-07.mjs) (`exit 0`). Verified normalized name/phone/email search, combined category/group/attendance filters, cross-event `categoryId` isolation, `name_asc` cursor pagination, `422` on unexpected query/sort fields, `400` on mismatched cursors, and non-blocking same-name guest creation with advisory `duplicateHints`.
  - Tracking: owner Dim Sareach | branch `feature/WG-S4-03-guest-search-duplicates` | issue/PR pending | reviewer pending.

- [x] **WG-S4-04 — Implement CSV preview, row validation and import job**
  - Priority: P0; dependencies: WG-S4-01, WG-S4-02.
  - Acceptance/evidence: Approved partial/all-or-nothing policy applied; invalid rows reported; retries safe.
  - Review (2026-12-14) — `feature/WG-S4-04-guest-csv-import` from `6258973`, building on `WG-S4-01`–`03`. Added `GuestImport` and `GuestImportRow` models, composite `Guest.(eventId, id)` / `GuestImport.(eventId, id)` foreign keys, non-negative count invariants, and unique `(eventId, idempotencyKey)` / `(importId, rowNumber)` constraints in [`schema.prisma`](../apps/guest-service/prisma/schema.prisma) and [`20261214070000_guest_imports/migration.sql`](../apps/guest-service/prisma/migrations/20261214070000_guest_imports/migration.sql). Implemented bounded RFC 4180 CSV parsing and event-scoped row validation in [`guest-csv.ts`](../apps/guest-service/src/guest-csv.ts), early `fileId` adapter contracts (`SyntheticGuestImportFileAdapter`, `HttpGuestImportFileAdapter`) in [`import-file.adapter.ts`](../apps/guest-service/src/import-file.adapter.ts), preview (`POST /guest-imports/preview`) and atomic idempotent import execution (`PARTIAL_SUCCESS` default per `D10` + `ALL_OR_NOTHING`, `Idempotency-Key` replay/`409` conflict guard, `P2002` concurrency replay, paginated `/errors`, non-PII `OutboxEvent`) in [`GuestImportService`](../apps/guest-service/src/guest-import.service.ts) and [`GuestImportController`](../apps/guest-service/src/guest-import.controller.ts), `2mb` JSON body limits for Gateway/Guest, `guests.import` routes in [`gateway-proxy.service.ts`](../apps/gateway/src/proxy/gateway-proxy.service.ts), domain events in [`events.ts`](../packages/contracts/src/events.ts), and CI entry in [`.github/workflows/pr-checks.yml`](../.github/workflows/pr-checks.yml). Approved by the project owner in session on 2026-12-14; PR and hosted CI pending. WG-S4-05 authorized.
  - Windows, Node `26.15.0`, pnpm `12.28.0`. `pnpm.cmd run build` (all 22 packages), `pnpm.cmd run lint`, `pnpm.cmd run typecheck`, and `pnpm.cmd run test` (all 21 testable packages including `@wgms/guest-service` `4/4` suites `16/16` tests, `@wgms/gateway` `3/3` suites `18/18` tests, `@wgms/web` `6/6` suites `28/28` tests, `@wgms/auth-service` `5/5` suites `11/11` tests, `@wgms/user-service` `3/3` suites `5/5` tests) exited `0`. Disposable PostgreSQL 16 (`wgms-s401-pg` on `127.0.0.1:5442`, separate `*_migrator`/`*_app` roles, container removed) applied all `auth` (5), `user` (3), `event` (4), and `guest` (5, including `20261214070000_guest_imports`) migrations and passed [`verify-s4-01.mjs`](../infra/postgres/verify-s4-01.mjs), [`verify-s4-02.mjs`](../infra/postgres/verify-s4-02.mjs), [`verify-s4-03.mjs`](../infra/postgres/verify-s4-03.mjs), [`verify-s4-04.mjs`](../infra/postgres/verify-s4-04.mjs), and [`verify-s3-07.mjs`](../infra/postgres/verify-s3-07.mjs) (`exit 0`). Verified `guests.import` authorization, preview non-persistence, partial-success vs all-or-nothing rollback, idempotent retries and `409` payload mismatch, HTTP `fileId` adapter + cross-event `404` concealment, non-PII outbox rows, `BR-09` cancelled-event blocking, and `GuestImportRow` composite FK enforcement.
  - Tracking: owner Dim Sareach | branch `feature/WG-S4-04-guest-csv-import` | issue/PR pending | reviewer pending.

- [x] **WG-S4-05 — Implement authorized guest export and formula neutralization**
  - Priority: P0; dependencies: WG-S4-03.
  - Acceptance/evidence: Export filters and event scope enforced; spreadsheet formulas cannot execute from guest text.
  - Review (2026-12-14) — `feature/WG-S4-05-guest-export` from `6258973`, building on `WG-S4-03` and `WG-S4-04`. Linked `@wgms/validation` in [`package.json`](../apps/guest-service/package.json), [`Dockerfile`](../apps/guest-service/Dockerfile), [`jest.config.cjs`](../apps/guest-service/jest.config.cjs), and [`pnpm-lock.yaml`](../pnpm-lock.yaml) (`--frozen-lockfile` verified). Implemented `GET /events/:eventId/guests/export` with shared allowlist query filters (`q`, `categoryId`, `groupId`, `expectedAttendanceStatus`, `actualAttendanceStatus`, `includeArchived`, `sort`, `format=csv`), formula cell neutralization via `sanitizeSpreadsheetCell` + RFC 4180 CSV serialization + UTF-8 BOM + safe download headers (`content-disposition`, `x-content-type-options: nosniff`, `private, no-store`), non-PII `guest.exported` outbox events (`events.ts`), and `BR-12` dual-permission enforcement (`reports.export` + `guests.read`) across [`guest-fields.ts`](../apps/guest-service/src/guest-fields.ts), [`guest-csv.ts`](../apps/guest-service/src/guest-csv.ts), [`guest-auth.ts`](../apps/guest-service/src/guest-auth.ts), [`GuestService`](../apps/guest-service/src/guest.service.ts), [`GuestController`](../apps/guest-service/src/guest.controller.ts), and [`gateway-proxy.service.ts`](../apps/gateway/src/proxy/gateway-proxy.service.ts) (with raw byte BOM preservation), plus CI step in [`.github/workflows/pr-checks.yml`](../.github/workflows/pr-checks.yml). Approved by the project owner in session on 2026-12-14; PR and hosted CI pending. WG-S4-06 authorized.
  - Windows, Node `26.15.0`, pnpm `12.28.0`. `pnpm.cmd install --offline --frozen-lockfile`, `pnpm.cmd run build` (all 22 packages), `pnpm.cmd run lint`, `pnpm.cmd run typecheck`, `pnpm.cmd -r --workspace-concurrency=2 --if-present test` (all 21 testable packages including `@wgms/guest-service` `4/4` suites `17/17` tests, `@wgms/gateway` `3/3` suites `19/19` tests, `@wgms/web` `6/6` suites `28/28` tests, `@wgms/auth-service` `5/5` suites `11/11` tests, `@wgms/user-service` `3/3` suites `5/5` tests), and [`verify-s4-01.mjs`](../infra/postgres/verify-s4-01.mjs)–[`verify-s4-05.mjs`](../infra/postgres/verify-s4-05.mjs) + [`verify-s3-07.mjs`](../infra/postgres/verify-s3-07.mjs) against disposable PostgreSQL 16 (`wgms-s401-pg` on `127.0.0.1:5442`, separate `*_migrator`/`*_app` roles, container removed) all exited `0` (note: unthrottled parallel `pnpm.cmd run test` hit a transient 5s Jest timeout in `auth-service` `token-session.service.spec.ts` under CPU contention). Verified formula neutralization (`=`, `+`, `-`, `@`, `\t`), UTF-8 BOM Khmer preservation, cross-event filter isolation, `BR-12` `reports.export` + `guests.read` denial, `BR-09` cancelled-event read export, and non-PII `guest.exported` outbox events.
  - Tracking: owner Dim Sareach | branch `feature/WG-S4-05-guest-export` | issue/PR pending | reviewer pending.

- [x] **WG-S4-06 — Build guest list, details, forms, group views and import/export UI**
  - Priority: P0; dependencies: WG-S4-02, WG-S4-03, WG-S4-04, WG-S4-05.
  - Acceptance/evidence: Accessible mobile lookup; error rows visible; no unrelated guest data.
  - Review (2026-12-14) — `feature/WG-S4-06-guest-ui` from `6258973`, building on `WG-S4-02`–`05`. Added optional event-scoped `GET /me/permissions?eventId=` in [`user.controllers.ts`](../apps/user-service/src/infrastructure/http/user.controllers.ts) and strictly allowlisted BFF GET/export route in [`/api/bff/guests/[eventId]/[resource]/route.ts`](../apps/web/src/app/api/bff/guests/%5BeventId%5D/%5Bresource%5D/route.ts) enforcing `x-wgms-partition`, cross-event concealment, and `BR-12` export permission gating. Built event-scoped guest client models/queries/actions ([`model.ts`](../apps/web/src/lib/guests/model.ts), [`queries.ts`](../apps/web/src/lib/guests/queries.ts), [`actions.ts`](../apps/web/src/lib/guests/actions.ts)), mobile-first guest directory ([`guest-directory.tsx`](../apps/web/src/components/guests/guest-directory.tsx)), detail/edit/archive view ([`guest-detail.tsx`](../apps/web/src/components/guests/guest-detail.tsx)), RHF/Zod form with non-blocking duplicate hints and `D16` attendance split ([`guest-form.tsx`](../apps/web/src/components/guests/guest-form.tsx)), CSV preview/row-error/policy import & filter-scoped export controls ([`guest-import-export.tsx`](../apps/web/src/components/guests/guest-import-export.tsx)), categories/groups/membership views ([`guest-groups-view.tsx`](../apps/web/src/components/guests/guest-groups-view.tsx)), subnav ([`event-subnav.tsx`](../apps/web/src/components/guests/event-subnav.tsx) + [`details.tsx`](../apps/web/src/components/events/details.tsx)), and App Router pages `/events/[id]/guests`, `/events/[id]/guests/[guestId]`, and `/events/[id]/groups`. Approved by the project owner in session on 2026-12-14; PR and hosted CI pending. WG-S4-07 authorized.
  - Windows, Node `26.15.0`, pnpm `12.28.0`. `pnpm.cmd run build` (all 22 packages including `apps/web` `next build`), `pnpm.cmd run lint`, `pnpm.cmd run typecheck`, `pnpm.cmd -r --workspace-concurrency=2 --if-present test` (all 21 testable packages including `@wgms/web` `9/9` suites `37/37` tests in [`bff.spec.ts`](../apps/web/src/lib/guests/bff.spec.ts), [`queries.spec.ts`](../apps/web/src/lib/guests/queries.spec.ts), [`actions.spec.ts`](../apps/web/src/lib/guests/actions.spec.ts); `@wgms/guest-service` `4/4` suites `17/17` tests; `@wgms/gateway` `3/3` suites `19/19` tests; `@wgms/user-service` `3/3` suites `5/5` tests; `@wgms/auth-service` `5/5` suites `11/11` tests), Prettier `--end-of-line auto`, `git diff --check`, and disposable PostgreSQL 16 verification (`verify-s4-01.mjs`–`05.mjs` + `verify-s3-07.mjs`) all exited `0`.
  - Tracking: owner Dim Sareach | branch `feature/WG-S4-06-guest-ui` | issue/PR pending | reviewer pending.

- [x] **WG-S4-07 — Run guest module and isolation tests**
  - Priority: P0; dependencies: WG-S4-06.
  - Acceptance/evidence: AC-M06,07 and AT-10,22 pass; import policy evidence attached.
  - Review (2026-12-14) — `feature/WG-S4-07-guest-tests` from `6258973`, building on `WG-S4-01`–`06`. Added full-stack BFF + Gateway + domain service integration suite [`verify-s4-07.mjs`](../infra/postgres/verify-s4-07.mjs) and wired `@wgms/web` build + `verify-s4-07.mjs` into [`.github/workflows/pr-checks.yml`](../.github/workflows/pr-checks.yml). Owner review, PR and hosted CI pending.
  - Windows, Node `26.15.0`, pnpm `12.28.0`. Disposable PostgreSQL 16 (`wgms-s401-pg` on `127.0.0.1:5442`, separate `*_migrator`/`*_app` roles, container removed) deployed all `auth` (5), `user` (3), `event` (4), and `guest` (5) migrations and passed [`verify-s4-01.mjs`](../infra/postgres/verify-s4-01.mjs)–[`verify-s4-05.mjs`](../infra/postgres/verify-s4-05.mjs), [`verify-s4-07.mjs`](../infra/postgres/verify-s4-07.mjs), and [`verify-s3-07.mjs`](../infra/postgres/verify-s3-07.mjs) (`exit 0`), verifying Next.js `/events/[id]/guests`, `/guests/[guestId]`, `/groups` auth redirects, `x-wgms-partition` `409` checks, `Owner A`/`Owner B`/`COLLECTOR`/`VIEWER`/`PLATFORM_ADMIN` (`D03`) BFF permissions, `AC-M06` search + non-blocking duplicate hints, `AC-M07` group/category isolation, `AT-10` CSV preview/`D10` `PARTIAL_SUCCESS` + error rows + UTF-8 BOM formula neutralization + `BR-12` export denials, and non-PII `OutboxEvent` logs. Local headless Google Chrome (CDP over WebSocket against production Next.js + Gateway + domain services + disposable PostgreSQL 16 container `wgms-s407-chrome-pg` on `127.0.0.1:5443`, container removed) exited `0` (`PASS Chrome E2E WG-S4-07`), verifying UI login, category creation, 375px mobile viewport zero horizontal overflow (`scrollWidth <= 375`) + mobile lookup cards, non-blocking duplicate hints form submission, visible CSV preview/import error rows, and live browser `AT-22` event-switch abort/discard across `/events/[evA]/guests` -> `/events/[evB]/guests`.
  - Accepted by Dim Sareach in session on 2026-12-14. Branch `feature/WG-S4-07-guest-tests`. PR and hosted CI pending.

- [x] **WG-S4-08 — Approve G2**
  - Priority: P0; dependencies: WG-S4-07.
  - Acceptance/evidence: Product and QA approve events and guest workflows and isolation tests.
  - Approved in session on 2026-12-14 by Dim Sareach, the assigned Product and QA reviewer (WG-S0-02). Branch `feature/WG-S4-08-g2-review` at base `6258973` with local Sprint 3 and 4 work. PR and hosted CI pending.
  - WG-S3-06/07 cover provisioning, assignments, lifecycle, archived writes and isolation. WG-S4-07 covers guest and group workflows, CSV handling (AT-10) and context switching (AT-22). Live archiving remains disabled until Gift confirms closure under D07.
  - Windows local verification — `pnpm.cmd --filter @wgms/guest-service --filter @wgms/web --filter @wgms/event-service --filter @wgms/gateway --filter @wgms/user-service run test --runInBand` passed 147 tests in 23 suites (exit 0). See WG-S4-07 for prior PostgreSQL and Chrome evidence.

### S5 — Gift records, cash and physical gift submission

**Gate:** G3 prerequisite  
**Inherited traceability:** FR-10,11,12; AC-M10,11,12
**Sprint prerequisites:** WG-S4-08

- [x] **WG-S5-01 — Implement Gift service authoritative schema and immutable revisions**
  - Priority: P0; dependencies: sprint prerequisites.
  - Acceptance/evidence: Migration creates gift, revision, idempotency and outbox records; no cross-service foreign keys.
  - Accepted in session (2026-12-14) by owner Dim Sareach, branch `feature/WG-S5-01-gift-schema` from `6258973` with prior local changes. G2 approved. FR-10–12, AC-M10–12, BR-01–08, D08/D09. See Design §5.6 and [migration](../apps/gift-service/prisma/migrations/20261214080000_gift_core/migration.sql). Additive Gift tables reuse OutboxEvent. Preserve history and recover forward. PR and hosted CI pending.
  - Windows, Node 26.15.0, pnpm 12.28.0, Prisma 6.19.3. Sandbox blocked engine download and Jest worker spawn. Prisma format, validate and generate succeeded with engine access. `pnpm.cmd --filter @wgms/gift-service run` with `typecheck`, `build`, `lint` and `test --runInBand` passed (exit 0, three health/environment tests).
  - Disposable PostgreSQL 16 with separate gift_migrator and gift_app roles. From apps/gift-service, equivalent Prisma commands `prisma migrate deploy` (three migrations) and `prisma migrate diff --from-schema-datasource prisma/schema.prisma --to-schema-datamodel prisma/schema.prisma --exit-code` passed with no drift. From root, `node infra/postgres/verify-s5-01.mjs` with WGMS_TEST_GIFT_URL passed (exit 0). [Integration checks](../infra/postgres/verify-s5-01.mjs) cover scope, multiple gifts per guest, cash/estimate constraints, unique keys, immutable history, independent verification and rollback after the outbox insert. Added to PR checks. No submission API or live migration.

- [x] **WG-S5-02 — Implement currency precision and exact decimal validation**
  - Priority: P0; dependencies: WG-S5-01.
  - Acceptance/evidence: Positive allowed amounts parsed from strings; KHR/USD separate; no float or implicit conversion.
  - Accepted in session (2026-12-14) by owner Dim Sareach, branch `feature/WG-S5-02-currency-validation` from `6258973` with accepted local WG-S5-01 changes. FR-11/12, AC-M11/12 monetary input, BR-03–05, D08. Extended the existing [BigInt validator](../packages/validation/src/money.ts) and [gift schemas](../packages/validation/src/schemas.ts). No migration or new dependencies. Submission transaction and API integration follow in WG-S5-03/05. PR and hosted CI pending.
  - Windows, Node 26.15.0, pnpm 12.28.0. `pnpm.cmd --filter @wgms/validation --filter @wgms/gift-service --filter @wgms/guest-service run` with `lint`, `typecheck` and `build` passed. Same filters plus `--filter @wgms/contracts` with `run test --runInBand` passed 59 tests in 7 suites (exit 0), including 37 [validation tests](../packages/validation/src/validation.spec.ts). Compiled schema smoke check confirmed canonical USD and malformed input rejection.

- [x] **WG-S5-03 — Implement gift references and idempotent submission transaction**
  - Priority: P0; dependencies: WG-S5-01, WG-S5-02.
  - Acceptance/evidence: Same key/payload returns original ID; changed payload conflicts; crash does not duplicate gift.
  - Accepted in session (2026-12-14) by owner Dim Sareach, branch `feature/WG-S5-03-gift-submission` from `6258973` with accepted local work. FR-10–12, AC-M10, BR-01–08, D07–09, AT-02/03. See Design §8.1. Linked existing contracts and validation workspace packages offline after sandbox store-lock denial. No third-party additions or migration. Live Collection checks and HTTP API follow in WG-S5-04/05. PR and hosted CI pending.
  - Windows, Node 26.15.0, pnpm 12.28.0. `pnpm.cmd --filter @wgms/gift-service... run build`, Gift lint/typecheck and `pnpm.cmd --filter @wgms/gift-service --filter @wgms/contracts --filter @wgms/validation run test --runInBand` passed (45 tests, exit 0). Disposable PostgreSQL 16 with three migrations and no Prisma drift. `node infra/postgres/verify-s5-01.mjs` and [verify-s5-03.mjs](../infra/postgres/verify-s5-03.mjs) passed as gift_app (exit 0). Synthetic access adapter, ten concurrent attempts, fresh client after lost acknowledgement, rollback on outbox failure, authorization denial and event isolation. CI workflow includes both scripts.

- [x] **WG-S5-04 — Implement basic Collection session and assignment contract**
  - Priority: P0; dependencies: WG-S5-01.
  - Acceptance/evidence: Event, active session and collector assignment verified via service contract; failure denies mutation.
  - Accepted in session (2026-12-14) by owner Dim Sareach, branch `feature/WG-S5-04-collection-admission` from `6258973` with accepted local work. FR-10/13, AC-M10/13 admission, BR-01/06/08/09, D03/D07. See Design §8.1. Additive Collection migration `20261214090000_collection_sessions`, internal Event and Collection reads and Gift access adapter. Existing workspace authz linked offline. Preserve assignments and recover forward. Full session management remains WG-S6-01. PR and hosted CI pending.
  - Windows, Node 26.15.0, pnpm 12.28.0. Prisma validate/generate passed. `pnpm.cmd --filter @wgms/gift-service... --filter @wgms/collection-service... --filter @wgms/event-service... --filter @wgms/guest-service... --filter @wgms/user-service... run build` passed. Same five service filters without dependency expansion passed `run test --runInBand` (100 tests, 14 suites). Gift, Event and Collection lint/typecheck passed. Exit 0.
  - Disposable PostgreSQL 16 with five isolated databases and runtime roles. Collection schema diff clean. `node infra/postgres/verify-s5-03.mjs` and [verify-s5-04.mjs](../infra/postgres/verify-s5-04.mjs) passed (exit 0). Verified allowed submission and replay, cross-event denial, draft/closed sessions, revoked assignment, archived guest, missing permission, completed wedding and Collection outage. Only the accepted gift, key and outbox entry persisted. No live migration.

- [x] **WG-S5-05 — Implement gift cash/physical API and category validation**
  - Priority: P0; dependencies: WG-S5-03, WG-S5-04.
  - Acceptance/evidence: Guest/event match; physical estimate optional and currency required when present; pending default.
  - Accepted in session (2026-12-14) by owner Dim Sareach, branch `feature/WG-S5-05-gift-api` from `6258973` with accepted local changes. FR-10–12, AC-M10–12, BR-01–08, D03/D07–09, AT-02/03. See Design §6.2. Gateway and Gift POST route reuse transaction, admission and category checks. Added GIFT_SERVICE_ORIGIN to the template and local launcher. No schema, dependency or role changes. PR and hosted CI pending.
  - Windows, Node 26.15.0, pnpm 12.28.0. `pnpm.cmd --filter @wgms/gift-service... --filter @wgms/gateway... run build`, Gateway and Gift lint/typecheck, and `pnpm.cmd --filter @wgms/gateway --filter @wgms/gift-service --filter @wgms/validation --filter @wgms/contracts run test --runInBand` passed (66 tests, 7 suites, exit 0).
  - Disposable PostgreSQL 16, synthetic data, real Gateway and five domain services with a test Auth issuer and session fixture. `node infra/postgres/verify-s5-03.mjs` and `node infra/postgres/verify-s5-04.mjs` passed (exit 0). The latter runs [WG-S5-05 API checks](../infra/postgres/verify-s5-05.mjs) including identity spoofing, cross-event guest and category denials, type mismatch, absent and paired estimates, pending receipts, retries and conflicts.

- [x] **WG-S5-06 — Implement gift list, details and mobile submission forms**
  - Priority: P0; dependencies: WG-S5-05.
  - Acceptance/evidence: Cash/physical forms use appropriate validation; retry preserves key; no false success.
  - Review (2026-12-14) — owner Dim Sareach, branch `feature/WG-S5-06-gift-ui` from `6258973` with prior accepted changes. FR-10–12, AC-M10–12, BR-01–08, D03/D07–09, AT-02/03. See Design §6.2 for the read APIs, session options, UI and in-memory retry limits. Linked the existing validation workspace package offline. No external dependency, migration or grant change. Accepted by Dim Sareach in session before WG-S5-07. Merged in PR #4.
  - Windows, Node 26.15.0, pnpm 12.28.0. Builds for Gift, Collection, Gateway and API client with dependencies and `pnpm.cmd --filter @wgms/web run build` passed. Web, contracts, Gift, Collection and Gateway passed lint, typecheck and `run test --runInBand` (76 tests in 17 suites, exit 0). Fixed two lint assertions and restored parallel admission checks after an initial outage regression.
  - Disposable PostgreSQL 16 with synthetic records. `node infra/postgres/verify-s5-03.mjs` and `node infra/postgres/verify-s5-04.mjs` passed including Gateway pagination and scoped form options. `node infra/postgres/verify-s4-07.mjs` with Gift and Collection runtime URLs passed the [signed-in web checks](../infra/postgres/verify-s5-06.mjs) with real Auth and production Next.js. Local headless Chrome passed 1600px list width, 375px list/detail/form, guest lookup, lost cash acknowledgement with identical key and body on retry, no premature success, physical gift without estimate and one record per gift. Exit 0.

- [x] **WG-S5-07 — Integrate attachment reference contract and audit/outbox publishing**
  - Priority: P0; dependencies: WG-S5-05.
  - Acceptance/evidence: Invalid file reference denied; creation event committed with gift; private upload deferred to S10.
  - Review (2026-12-15) — owner and reviewer Dim Sareach. [PR #4](https://github.com/SareachGenZ/MSGM/pull/4), `579138b` merged at `06afd85`. Dim Sareach accepted WG-S5-07 in session on 2026-12-15. No submitted GitHub reviews. Hosted CI unverified. FR-10-26, FR-12, AC-M12, D06/D12, ADR-003. See Design §6.2. Gift migration `20261214100000_gift_attachments` adds immutable physical gift links. File upload remains deferred to Sprint 10.
  - Windows, pnpm 12.28.0. Restored relocated dependencies with `pnpm.cmd install --offline --frozen-lockfile --ignore-scripts`. Gift and Audit builds with dependencies passed. Gift, Audit, contracts and observability passed lint, typecheck and `run test --runInBand` (27 tests in 7 suites, exit 0).
  - Disposable PostgreSQL 16 and RabbitMQ 3, synthetic File HTTP responses. Gift and Audit migrations deployed in isolation. Gift migration diff clean. `node infra/postgres/verify-s5-07.mjs` passed invalid references, permission rejection, forced outbox rollback, replay, cross-event protection, broker retry, late Audit startup and redacted audit storage. The optional broker check uses a fresh Gift database, WGMS_TEST_GIFT_URL, WGMS_TEST_AUDIT_URL and WGMS_TEST_BROKER_URL. Regression scripts `verify-s5-03.mjs` and `verify-s5-01.mjs` passed. Exit 0.

- [x] **WG-S5-08 — Run submission, monetary and interrupted network tests**
  - Priority: P0; dependencies: WG-S5-06, WG-S5-07.
  - Acceptance/evidence: AC-M10–12 and AT-02,03,06,18 tested; pending amount excluded from verified totals.
  - Review (2026-12-15) — owner and reviewer Dim Sareach, PR TBD. Branch `feature/WG-S5-08-gift-acceptance` from `06afd85`. FR-10–12, AC-M10–12, AT-02/03/06/18, NFR-02, D07–09. [Acceptance test](../infra/postgres/verify-s5-08.mjs) added to PR checks. No application, dependency or schema change. Accepted by Dim Sareach in session on 2026-12-15. Hosted CI pending.
  - Windows, pnpm 12.28.0. Web, Gift, contracts and validation `run test --runInBand` passed (100 tests in 15 suites). Prettier check passed. Fresh disposable PostgreSQL 16, four Gift migrations, synthetic data, gift_app. Ran `node infra/postgres/verify-s5-08.mjs` and regression scripts `verify-s5-01.mjs`, `verify-s5-03.mjs`, `verify-s5-07.mjs` without broker. All exited 0.
  - Dropped a loopback HTTP response after commit, retried with the original key, checked one gift/revision/key/outbox row and one verified contribution. Changed amount returned 409. Invalid precision, zero, unsupported currency and blank item description rejected. Unknown estimate remained null. Exact verified cash totals were USD 0.30 and KHR 4,201. Pending USD 500, physical estimates and another wedding were excluded. Uses synthetic independent decisions and a test-only query over effective revisions. S6 covers live verification and S8 covers reporting. Mobile UI evidence from WG-S5-06 plus web retry tests rerun here.

### S6 — Collection sessions and verification

**Gate:** G3 prerequisite  
**Inherited traceability:** FR-13,14; AC-M13,14
**Sprint prerequisites:** WG-S5-08

- [x] **WG-S6-01 — Implement full collection session lifecycle and assignments**
  - Priority: P0; dependencies: sprint prerequisites.
  - Acceptance/evidence: Open/close/reopen transitions audited; unauthorized staff denied.
  - Review (2026-12-15) — owner and reviewer Dim Sareach, PR TBD. Branch `feature/WG-S6-01-collection-sessions` from `06afd85`, including accepted local WG-S5-08 work. FR-13-01/02, AC-M13 admission, BR-09, D07 and ADR-003. See Design §6 for session and assignment routes. Collection migration `20261215010000_collection_audit` adds history and outbox. Existing contracts and observability packages linked offline. No new external dependencies or grants to roles. Dim Sareach accepted in session on 2026-12-15. Hosted CI pending.
  - Windows, pnpm 12.28.0, Prisma 6.19.3. Collection client generation passed. Collection, Gateway, Gift, User, Event and Guest builds with dependencies passed. Collection and Gateway lint, typecheck and `run test --runInBand` passed (32 tests in 5 suites). Corrected the Event staff-state response mapping after an initial 503.
  - Disposable PostgreSQL 16 with synthetic data and separate migrator/runtime roles. Migration deploy and Collection diff passed. `node infra/postgres/verify-s5-04.mjs` runs [WG-S6-01](../infra/postgres/verify-s6-01.mjs) via the Gateway fixture with simulated Auth. Passed permission denial, cross-event IDs, assignment revocation/reactivation, concurrent open, close, controlled reopen, stale versions, immutable history and forced outbox rollback plus S5-04/05/06 regressions. Separate loopback RabbitMQ 3 check started Collection then Audit and verified all eight events with matching actors and session IDs, excluding reopen text. Exit 0. D07 event archive remains blocked pending Gift closure and reconciliation. UI follows in WG-S6-05.

- [x] **WG-S6-02 — Implement verification queue and review request workflow**
  - Priority: P0; dependencies: WG-S6-01.
  - Acceptance/evidence: Assigned reviewers see only authorized records; reason and status validated.
  - Review (2026-12-15) — owner and reviewer Dim Sareach, PR TBD. Branch `feature/WG-S6-02-review-queue` from `06afd85` with accepted local WG-S5-08 and WG-S6-01. FR-14, AC-M14 reviewer access, BR-08/09, D04/D08, ADR-003. See Design §6 for the pending queue, eligibility and two additive Collection migrations. Existing validation workspace package linked offline. No new external dependencies or role grants. Accepted by Dim Sareach in session on 2026-12-15. Hosted CI pending. WG-S6-03 supersedes the 202 response.
  - Windows, pnpm 12.28.0 and Prisma 6.19.3. Collection client generation and builds for Collection, Gift and Gateway with dependencies passed. Those services, validation and contracts passed lint, typecheck and `run test --runInBand` (88 tests in 10 suites, exit 0). Prettier passed.
  - Disposable PostgreSQL 16, synthetic fixtures, separate runtime and migrator roles. Collection migration diff clean. `node infra/postgres/verify-s5-04.mjs` ran [WG-S6-02](../infra/postgres/verify-s6-02.mjs) through the Gateway fixture with simulated Auth. Passed event and cursor isolation, self-review denial, pending-only results, version and reason validation, concurrent identical requests, conflicts for changed payloads, independent retry keys across weddings, unchanged gift state and immediate revocation. S5-04/05/06 and S6-01 regressions passed. Separate RabbitMQ 3 loopback check delivered eight session and two review events to late-starting Audit without private reasons. Exit 0. WG-S6-03 owns authoritative decisions and WG-S6-06 owns reviewer UI.

- [x] **WG-S6-03 — Implement authoritative Gift decision transaction with expected version**
  - Priority: P0; dependencies: WG-S6-02.
  - Acceptance/evidence: Concurrent decisions yield one winner; rejected/needs-correction require reason; outbox atomic.
  - Review (2026-12-15) — owner and reviewer Dim Sareach, PR TBD. Branch `feature/WG-S6-03-gift-decisions` from `06afd85` with accepted local WG-S5-08 and WG-S6-01/02. FR-14, AC-M14, AT-04/05, BR-08/09, D04/D08, ADR-003. See Design §6 for the synchronous Gift command, version guard, replay and 200 decision receipt. Reused existing Gift history, idempotency and outbox tables. No new migration or dependency. Accepted by Dim Sareach in session on 2026-12-15. Hosted CI pending.
  - Windows, pnpm 12.28.0. Gift, Collection and Gateway builds with dependencies passed. Those services, Audit, contracts and validation passed lint, typecheck and `run test --runInBand` (92 tests in 12 suites). Changed TypeScript and test files passed Prettier.
  - Disposable PostgreSQL 16, synthetic records and simulated Auth. `node infra/postgres/verify-s5-04.mjs` ran [WG-S6-03](../infra/postgres/verify-s6-03.mjs) through the S6-02 fixture. Two independent reviewers produced one 200 and one 409. Verified reason checks, direct self-review denial, version checks, identical retries, payload conflict, physical estimate exclusion, exact USD amount and rollback of status, decision and key on forced outbox failure. S5-04/05/06 and S6-01/02 regressions passed. Loopback RabbitMQ 3 delivered 18 Gift events to late-starting Audit. All six decision entries matched the reviewer, resource, event and bounded change summary. Exit 0. Earlier queued requests require authorized retry. Resubmission follows in WG-S6-04.

- [x] **WG-S6-04 — Enforce separation of duties and resubmission**
  - Priority: P0; dependencies: WG-S6-03.
  - Acceptance/evidence: Self-approval denied unless approved exception; correction-required resubmission creates history.
  - Review (2026-12-15) — owner and reviewer Dim Sareach, PR TBD. Branch `feature/WG-S6-04-gift-resubmission` from `06afd85` with accepted local WG-S5-08 and WG-S6-01 through 03. FR-13/14, AC-M13/14, BR-06/08/09, AT-04/05, D07/D08. See Design §6 for original-collector scope, API and Gift migration `20261215030000_independent_gift_review`. No new dependency or role grant. Accepted by Dim Sareach in session on 2026-12-15. Hosted CI pending.
  - Windows, pnpm 12.28.0. Gift, Gateway and Collection builds with dependencies passed. These services, Audit, validation and contracts passed lint, typecheck and `run test --runInBand` (92 tests in 12 suites). Changed TypeScript and fixture files passed Prettier.
  - Disposable PostgreSQL 16 with synthetic records. Fresh Gift deploy passed. Separately applied the new migration after seeding the previous schema with `verify-s5-01.mjs`. The existing decision remained and Prisma reported no drift. Ran `node infra/postgres/verify-s5-04.mjs` including [WG-S6-04](../infra/postgres/verify-s6-04.mjs) via Gateway with simulated Auth. Passed cash and physical revisions, wrong collector, closed session, revoked assignment and retry, stale edits, competing writes, immutable history, forced outbox rollback, latest reads, independent verification and all three self-decision denials through Gift and PostgreSQL. S5-01/03/05–08 and S6-01–03 regressions passed. Separate RabbitMQ 3 check delivered 23 Gift events including two redacted resubmissions to late-starting Audit. Exit 0.

- [x] **WG-S6-05 — Build collection session overview, staff assignments and summary**
  - Accepted locally by the project owner in session on 2026-12-15 after the review evidence below. Hosted CI pending.
  - Priority: P0; dependencies: WG-S6-01.
  - Acceptance/evidence: Session state visible; closed sessions cannot accept new gifts; totals labelled by currency/status.
  - Review (2026-12-15) — owner Dim Sareach, reviewer and PR TBD. Branch `feature/WG-S6-05-collection-ui` from `06afd85` with accepted local WG-S5-08 and WG-S6-01 through 04. FR-13, AC-M13, BR-09, D07, Design §6. Owner review and hosted CI pending. Next on acceptance is WG-S6-06. D07 archive reconciliation remains separate.
  - Web [screen](../apps/web/src/components/collection/collection.tsx), collection page/CSS, event navigation, scoped gift entry, collection model, queries and BFF. Gateway proxy, User RBAC and store, Collection session access and controller, Gift controller, reads and [summary](../apps/gift-service/src/session-summary.ts) enforce live permissions and ownership. No migration, grant or dependency added.
  - Windows, pnpm 12.28.0. Scoped `run build` passed for Gateway, User, Collection, Gift, Auth, Event, Guest, UI and dependencies, then production Web. Scoped `run lint`, `run typecheck` and `run test --runInBand` passed for Web, User, Gateway, Collection, Gift, validation and contracts (140 tests in 24 suites).
  - Disposable PostgreSQL 16, synthetic data and separate runtime roles. `node infra/postgres/verify-s5-04.mjs` with simulated Auth passed [effective revision checks](../infra/postgres/verify-s6-04.mjs). `node infra/postgres/verify-s4-07.mjs` with real local Auth and production Web passed [staff, session and summary checks](../infra/postgres/verify-s6-05.mjs), including closed-session denial, stale versions, unauthorized access, currency isolation and physical estimates. Optional `WGMS_TEST_CHROME` [browser check](../infra/postgres/verify-s6-05-browser.mjs) passed desktop and mobile widths (1600 and 375 px), full parent width, no horizontal overflow, desk selection and mobile creation. Exit 0.

- [x] **WG-S6-06 — Build reviewer queue, detail and approval/rejection forms**
  - Accepted locally by the project owner in session on 2026-12-15 after the review evidence below. Hosted CI pending.
  - Priority: P0; dependencies: WG-S6-02, WG-S6-03, WG-S6-04.
  - Acceptance/evidence: Conflict prompts refresh; no optimistic verified state before commit.
  - Review (2026-12-15) — owner Dim Sareach, reviewer and PR TBD. Branch `feature/WG-S6-06-reviewer-ui` from `06afd85` with local WG-S5-08 and WG-S6-01 through 05. FR-14, AC-M14, AT-04/05, BR-01–09, D04/D08, Design §6.3 and §10.1. Owner review and hosted CI pending.
  - Web [screen](../apps/web/src/components/verification/verification.tsx), verification [page](../apps/web/src/app/(protected)/events/[id]/verification/[[...view]]/page.tsx)/CSS, [subnav tab](../apps/web/src/components/guests/event-subnav.tsx), [verification BFF](../apps/web/src/app/api/bff/verification/[eventId]/[...parts]/route.ts), model/queries and [`WgmsApiClient.decideGift`](../packages/api-client/src/client.ts) receipt type alignment. No migration, grant or dependency added.
  - Windows, pnpm 12.28.0. Scoped `run build`, `run lint`, `run typecheck`, and `run test` passed for `@wgms/api-client`, `@wgms/web`, and dependencies (including 13 suites / 56 tests in Web covering `bff.spec.ts` and `queries.spec.ts` for idempotent retry, receipt verification, CSRF/partition guards, and 409 conflict handling). Added [full-stack check](../infra/postgres/verify-s6-06.mjs) and [browser check](../infra/postgres/verify-s6-06-browser.mjs) wired into `verify-s4-07.mjs`.
  - Follow-up (2026-12-15), same branch and base, Windows, Node 26.15.0, pnpm 12.28.0. `node infra/postgres/verify-s4-07.mjs` initially exited 1 with HTTP 503 on the first valid decision. The [fixture](../infra/postgres/verify-s4-07.mjs) now allocates the Gift port before launching Collection and supplies its loopback GIFT_SERVICE_ORIGIN. No application, schema or permission changes.
  - Reran with existing production builds, synthetic data, real local Auth, disposable PostgreSQL 16, separate runtime and migrator roles and headless Chrome via WGMS_TEST_CHROME. Prisma migrate deploy passed for Auth, User, Event, Guest, Gift and Collection. `node infra/postgres/verify-s4-07.mjs` exited 0 including WG-S5-06, WG-S6-05 and WG-S6-06. Verified access denials, retry, stale decision 409, correction, queue refresh, browser selection and commit, and layouts at 1600 and 375 px without horizontal overflow. `pnpm.cmd --filter @wgms/web run test --runInBand verification` passed 9 tests in 2 suites. `node --check infra/postgres/verify-s4-07.mjs` and `pnpm.cmd exec prettier --check infra/postgres/verify-s4-07.mjs` passed. All three exited 0.

  - Handoff (2026-12-15) for WG-S6-05 and WG-S6-06 on `feature/WG-S6-06-reviewer-ui` at `06afd85` with local changes. Windows, Node 26.15.0, pnpm 12.28.0. `pnpm.cmd --filter @wgms/web run test --runInBand collection verification` exited 0 with 12 tests in 3 suites. Only this evidence in `Docs/Task.md` changed during context restoration. Owner review and hosted CI remain pending for both tasks. After acceptance, WG-S6-07 should verify D07 closure during an in-flight submission separately from the existing closed-session denial and concurrent open checks.

- [x] **WG-S6-07 — Run verification and lifecycle tests**
  - Accepted locally by the project owner in session on 2026-12-15. Sprint 7 unlocked. Hosted CI and production D07 reconciliation remain outstanding.
  - Priority: P0; dependencies: WG-S6-05, WG-S6-06.
  - Acceptance/evidence: AC-M13,14 and AT-04,05,14 pass; closure race behavior tested against approved policy.
  - Review (2026-12-15) on `feature/WG-S6-07-lifecycle-tests` at `06afd85` with preceding local work. Owner Dim Sareach, PR and reviewer TBD. Owner acceptance and hosted CI pending. No application, permission, migration or dependency changes.
  - [Closure tests](../infra/postgres/verify-s6-07.mjs) run through [the existing CI fixture](../infra/postgres/verify-s5-04.mjs). FR-13/14, AC-M13/14, AT-04/05/14, D07/D08. Session close and event completion interleave after live admission. New submissions and retries are denied, while each admitted gift commits once with one receipt and one outbox event. Simulated Event owner access and archive readiness cover blocked archive, archived denial and audited reopening to COMPLETED. Production D07 Gift write gating, drain and reconciliation remain unverified and archive stays disabled.
  - Windows, Node 26.15.0, pnpm 12.28.0. `pnpm.cmd --filter "@wgms/gift-service..." --filter "@wgms/collection-service..." --filter "@wgms/event-service..." --filter "@wgms/user-service..." --filter "@wgms/guest-service..." --filter "@wgms/gateway..." run build` exited 0. `pnpm.cmd --filter @wgms/web run test --runInBand collection verification` passed 12 tests in 3 suites. `node --check infra/postgres/verify-s6-07.mjs` and `pnpm.cmd exec prettier --check infra/postgres/verify-s5-04.mjs infra/postgres/verify-s6-07.mjs` passed. All exited 0.
  - Disposable PostgreSQL 16, separate runtime and migrator roles, synthetic data. Prisma migrate deploy passed for Auth, User, Event, Guest, Gift and Collection. `node infra/postgres/verify-s5-04.mjs` initially exited 1 because the fixture tried to create an ACTIVE event directly. Corrected the fixture to follow DRAFT → UPCOMING → ACTIVE. Fresh run exited 0 including concurrent decisions, self-review denial, retries, summaries and closure tests. `node infra/postgres/verify-s4-07.mjs` exited 0 with existing Auth and Web builds, including session totals and reviewer conflict handling. Optional Chrome checks were not repeated. Next after acceptance is WG-S7-01.

### S7 — Corrections, transaction history and financial integrity

**Gate:** G3  
**Inherited traceability:** FR-15,18; AC-M15,18; NFR-02
**Sprint prerequisites:** WG-S6-07

- [x] **WG-S7-01 — Implement correction request and proposed immutable revision**
  - Accepted locally by the project owner in session on 2026-12-15. WG-S7-02 authorized. Hosted CI pending.
  - Priority: P0; dependencies: sprint prerequisites.
  - Acceptance/evidence: Verified original stays effective while correction pending; reason and expected revision required.
  - Review (2026-12-15). Owner Dim Sareach, reviewer and PR TBD. Branch `feature/WG-S7-01-correction-request` from `06afd85` with previous local changes. FR-15/18, AC-M15/18, BR-07/09, NFR-02, D08, ADR-003 and Design §6.3. Owner acceptance and hosted CI pending. Next after acceptance is WG-S7-02.
  - [Gift transaction](../apps/gift-service/src/corrections.ts), controller, module, permission check, Gateway, contracts and [additive migration](../apps/gift-service/prisma/migrations/20261215040000_gift_correction_requests/migration.sql). The gift's expectedVersion identifies the approved revision. The transaction retains its ID and effective values, appends the proposal and commits an audit event and retry receipt. No new role grants. Pending corrections have no decision route yet.
  - Windows, Node 26.15.0, pnpm 12.28.0. `pnpm.cmd --filter @wgms/gift-service run db:generate` initially exited 1 due to sandbox network restrictions, then exited 0 with engine access. `pnpm.cmd --filter "@wgms/gift-service..." --filter "@wgms/gateway..." run build` passed. `pnpm.cmd --filter @wgms/contracts --filter @wgms/gateway --filter @wgms/gift-service` with `run lint`, `run typecheck` and `run test --runInBand` passed (7 suites, 40 tests). Initial lint exited 1 for a non-null assertion, replaced with a required revision lookup. Final checks exited 0. `pnpm.cmd exec prettier --check apps/gift-service/src/corrections.ts apps/gift-service/src/app.module.ts apps/gift-service/src/gift.controller.ts apps/gift-service/src/submission-access.ts apps/gateway/src/proxy/gateway-proxy.service.ts packages/contracts/src/events.ts packages/contracts/src/gifts.ts infra/postgres/verify-s5-04.mjs infra/postgres/verify-s6-04.mjs infra/postgres/verify-s7-01.mjs` and `git -c core.safecrlf=false diff --check` passed.
  - Disposable PostgreSQL 16 with separate service runtime and migrator roles, six services migrated. `node infra/postgres/verify-s5-04.mjs` passed with [WG-S7-01](../infra/postgres/verify-s7-01.mjs) nested in WG-S6-04. Checked permission denial, revocation, stale and competing requests, invalid input, forced outbox rollback, duplicate retries and unchanged session summary. Verified USD 7.25 remained effective with USD 8.10 pending. Proposed KHR 10000 estimate remained separate from cash. `node infra/postgres/verify-s4-07.mjs` passed authenticated Web API regression checks using existing Auth and Web builds. Both exited 0. No production migration, live broker delivery test or browser run.

- [x] **WG-S7-02 — Implement correction approval/rejection transaction**
  - Accepted locally by the project owner in session on 2026-12-15. WG-S7-03 authorized. Hosted CI pending.
  - Priority: P0; dependencies: WG-S7-01.
  - Acceptance/evidence: Approved replacement counted exactly once; rejected proposal leaves prior value unchanged.
  - Review (2026-12-15). Owner Dim Sareach, reviewer and PR TBD. Branch `feature/WG-S7-02-correction-decisions` from `06afd85` with earlier local work. FR-15/18, AC-M15/18, AT-07, BR-07/09, D08, ADR-003, Design §6.3. Owner acceptance and hosted CI pending. Next after acceptance is WG-S7-03.
  - Gateway and Gift require `gifts.correct.approve`. [Gift transaction](../apps/gift-service/src/correction-decision.ts), controller and contracts issue a retryable receipt. [Migration](../apps/gift-service/prisma/migrations/20261215050000_gift_correction_decisions/migration.sql) links an independent immutable GiftDecision to each completed correction. The runtime role can update only status and decision ID on GiftCorrection. [Shared projection](../apps/gift-service/src/decision-projection.ts) publishes the effective snapshot via the transactional outbox. No application role changes.
  - Windows, Node 26.15.0, pnpm 12.28.0. `pnpm.cmd --filter @wgms/gift-service run db:generate`, `pnpm.cmd --filter "@wgms/gift-service..." --filter "@wgms/gateway..." run build`, and `pnpm.cmd --filter @wgms/contracts --filter @wgms/gateway --filter @wgms/gift-service` with `run lint`, `run typecheck` and `run test --runInBand` exited 0 (7 suites, 40 tests). `pnpm.cmd exec prettier --check apps/gift-service/src/corrections.ts apps/gift-service/src/app.module.ts apps/gift-service/src/gift.controller.ts apps/gift-service/src/submission-access.ts apps/gateway/src/proxy/gateway-proxy.service.ts packages/contracts/src/events.ts packages/contracts/src/gifts.ts apps/gift-service/src/decisions.ts apps/gift-service/src/decision-projection.ts apps/gift-service/src/correction-decision.ts infra/postgres/verify-s5-04.mjs infra/postgres/verify-s5-05.mjs infra/postgres/verify-s6-04.mjs infra/postgres/verify-s7-02.mjs` and `git -c core.safecrlf=false diff --check` exited 0.
  - Disposable PostgreSQL 16, synthetic records, separate service and migrator roles. Six service migrations deployed locally. `node infra/postgres/verify-s5-04.mjs` exited 0 with [WG-S7-02](../infra/postgres/verify-s7-02.mjs) using signed identities and simulated Auth. Verified self-review denial, stale versions, mismatched targets, forced outbox rollback, simultaneous approval retries, competing rejection commands and terminal decision protection. Approved USD 8.10 counted once, original USD 7.25 retained in history. Rejected KHR 10000 estimate left the existing unknown estimate effective. `node infra/postgres/verify-s4-07.mjs` exited 0 with existing Web and Auth builds. Browser and broker tests were not run. No production migration.

- [x] **WG-S7-03 — Implement gift history and event-scoped audit queries**
  - Accepted locally by the project owner in session on 2026-12-15. WG-S7-04 authorized. Hosted CI pending.
  - Priority: P0; dependencies: WG-S7-02.
  - Acceptance/evidence: Actor, decision, timestamps and revision details accessible only with permission.
  - Review (2026-12-15). Owner Dim Sareach, reviewer and PR TBD. Branch `feature/WG-S7-03-gift-history` from `06afd85` with earlier local work. FR-15/18, AC-M15/18, D04/D08, Design §6.2. The owner approved a separate `gifts.history` permission for built-in OWNER and EVENT_ADMIN only. Task acceptance and hosted CI pending. WG-S7-04 follows.
  - Deploy [User migration](../apps/user-service/prisma/migrations/20261215060000_gift_history_permission/migration.sql) first. User blocks custom grants. Gateway and [Gift history](../apps/gift-service/src/gift-history.ts) check live permission. Contracts include revision, actor, reason and decision data. Existing event Audit queries support resource ID and time filters and deny reads without authoritative authorization. Updated `.env.example`, PR checks and fixtures. The integration runner now also needs a built Audit service and `WGMS_TEST_AUDIT_URL`.
  - Windows, Node 26.15.0, pnpm 12.28.0. `pnpm.cmd --filter "@wgms/gift-service..." --filter "@wgms/gateway..." --filter "@wgms/user-service..." --filter "@wgms/audit-service..." run build` and `pnpm.cmd --filter @wgms/contracts --filter @wgms/gateway --filter @wgms/gift-service --filter @wgms/user-service --filter @wgms/audit-service` with `run lint`, `run typecheck`, `run test --runInBand` passed (49 tests in 12 suites). Prettier initially flagged a workflow line ending. After `pnpm.cmd exec prettier --write .github/workflows/pr-checks.yml`, `pnpm.cmd exec prettier --check apps/audit-service/src/domain/audit/audit-entry.entity.ts apps/audit-service/src/domain/audit/audit-store.port.ts apps/audit-service/src/application/audit/audit.service.ts apps/audit-service/src/infrastructure/http/audit.controllers.ts apps/audit-service/src/infrastructure/persistence/prisma-audit.store.ts apps/gift-service/src/gift-history.ts apps/gift-service/src/gift-reads.ts apps/gift-service/src/gift.controller.ts apps/gift-service/src/submission-access.ts apps/user-service/src/application/rbac/rbac.service.ts apps/user-service/src/application/rbac/rbac.service.spec.ts apps/gateway/src/proxy/gateway-proxy.service.ts packages/contracts/src/gifts.ts infra/postgres/verify-s5-04.mjs infra/postgres/verify-s5-05.mjs infra/postgres/verify-s7-03.mjs apps/audit-service/src/application/audit/audit.service.spec.ts .github/workflows/pr-checks.yml` and `git -c core.safecrlf=false diff --check` passed. Final exit codes 0.
  - Disposable PostgreSQL 16, seven migrated services, synthetic data and separate runtime credentials. `node infra/postgres/verify-s5-04.mjs` initially exited 1, reproduced with reduced setup output. [WG-S7-03](../infra/postgres/verify-s7-03.mjs) expected 400 for conflicting event scope. Gateway correctly returned 403 before Audit validation. Added separate 403 and 400 assertions. Fresh run exited 0 covering signed test identities with simulated Auth, live User, Gift and Audit, private reasons, exact revisions, access denial and revocation, pagination, filters and scoped redacted audit records. Used persisted outbox envelopes via private ingestion, without RabbitMQ. `node infra/postgres/verify-s4-07.mjs` exited 0 using existing Auth and Web builds. No production migration or browser run.

- [x] **WG-S7-04 — Implement authoritative per-currency reconciliation endpoint**
  - Accepted locally by the project owner in session on 2026-12-15. WG-S7-05 authorized. Hosted CI pending.
  - Priority: P0; dependencies: WG-S7-02.
  - Acceptance/evidence: Verified cash summed exactly; estimates and unverified gifts excluded; no mixed totals.
  - Review (2026-12-15). Owner Dim Sareach, reviewer and PR TBD. Branch `feature/WG-S7-04-gift-reconciliation` from `06afd85` with earlier local work. D08, BR-07, NFR-02, AT-06/07 and Design §6.4. Owner review and hosted CI pending. Next after acceptance is WG-S7-05.
  - [Gift aggregation](../apps/gift-service/src/reconciliation.ts), read service, private controller, module, access check and shared response contract. Chose a service-only endpoint with existing event `reports.read` permission for future Reporting use. No new grants, schema changes or dependencies. No Gateway exposure. Sprint 8 projection comparison and D07 archive reconciliation remain separate.
  - Windows, Node 26.15.0, pnpm 12.28.0. `pnpm.cmd --filter "@wgms/gift-service..." run build` and `pnpm.cmd --filter @wgms/contracts --filter @wgms/gift-service` with `run lint`, `run typecheck` and `run test --runInBand` passed (19 tests in 4 suites). `pnpm.cmd exec prettier --check apps/gift-service/src/app.module.ts apps/gift-service/src/reconciliation.ts apps/gift-service/src/gift-reads.ts apps/gift-service/src/gift.controller.ts apps/gift-service/src/submission-access.ts packages/contracts/src/gifts.ts infra/postgres/verify-s5-08.mjs infra/postgres/verify-s6-04.mjs infra/postgres/verify-s7-04.mjs` and `git -c core.safecrlf=false diff --check` passed. All exited 0.
  - Disposable PostgreSQL 16, seven migrated services, synthetic data. `node infra/postgres/verify-s5-08.mjs` confirmed KHR 4201 and USD 0.30 separately, zeroes, foreign event isolation, and exclusion of pending, rejected, correction-required and physical gifts. `node infra/postgres/verify-s5-04.mjs` ran [private API checks](../infra/postgres/verify-s7-04.mjs) with live User and Event and simulated Auth. Verified service and actor authorization, query rejection, no-store, correlation, USD 7.25 while pending and USD 8.10 exactly once after approval. `node infra/postgres/verify-s4-07.mjs` passed authenticated API regressions with existing Web and Auth builds. All exited 0. No production, browser or broker run.

- [x] **WG-S7-05 — Harden outbox dispatch, inbox deduplication and replay recovery**
  - Accepted locally by the project owner in session on 2026-12-15. WG-S7-06 authorized. Hosted CI pending.
  - Priority: P0; dependencies: WG-S7-02.
  - Acceptance/evidence: Crash/retry does not lose committed event or duplicate consumer effects; dead-letter handling documented.
  - Review (2026-12-15). Owner Dim Sareach, reviewer and PR TBD. Branch `feature/WG-S7-05-outbox-recovery` from `06afd85` with earlier local work. FR-18, AC-M18, NFR-04, D06, ADR-003, Design §9.1. Owner acceptance and hosted CI pending. Next after acceptance is WG-S7-06.
  - [Shared relay and consumer](../packages/observability/src/rabbitmq.ts) guard lease completion, require routed confirms, retry only the affected queue and resubscribe after connection loss. Audit now deduplicates at inbox insertion and propagates unrelated write failures. Added the [single-event replay command](../apps/audit-service/src/replay.ts), [recovery procedure](WG-S7-05-recovery.md) and a disposable RabbitMQ step in PR checks. No schema, dependency or permission changes. Preserve queue and inbox contents on rollback.
  - Windows, Node 26.15.0, pnpm 12.28.0. `pnpm.cmd --filter @wgms/observability --filter @wgms/audit-service... --filter @wgms/gift-service... --filter @wgms/collection-service... --filter @wgms/auth-service... --filter @wgms/user-service... run build` and `pnpm.cmd --filter @wgms/observability --filter @wgms/audit-service --filter @wgms/gift-service --filter @wgms/collection-service --filter @wgms/auth-service --filter @wgms/user-service` with `run lint`, `run typecheck` and `run test --runInBand` passed (52 tests in 16 suites). Initial formatting check flagged the Audit manifest line ending. After formatting, `pnpm.cmd exec prettier --check packages/observability/src/rabbitmq.ts packages/observability/src/observability.spec.ts apps/audit-service/src/replay.ts apps/audit-service/src/infrastructure/persistence/prisma-audit.store.ts apps/audit-service/src/infrastructure/messaging/audit-rabbitmq.consumer.ts .github/workflows/pr-checks.yml apps/audit-service/package.json infra/postgres/verify-s7-05.mjs` and `git -c core.safecrlf=false diff --check` passed. Final exits 0.
  - The first temporary PowerShell wrapper failed parsing before startup (exit 1). Corrected it and ran two fresh disposable PostgreSQL 16 and RabbitMQ 3 fixtures on loopback with separate service roles. [`node infra/postgres/verify-s7-05.mjs`](../infra/postgres/verify-s7-05.mjs) passed unrouted publication, competing leases, simulated crash between confirm and database completion, duplicate delivery with one Audit effect, unrelated constraint rollback, bounded retries, DLQ head mismatch and single-subscriber replay. Final run also removed the test DLQ binding and verified reconnect, rebinding and redelivery. `node infra/postgres/verify-s5-08.mjs`, `node infra/postgres/verify-s5-04.mjs` and `node infra/postgres/verify-s4-07.mjs` passed. All four exited 0. No production replay or browser run. AT-09 Reporting and Notification evidence remains outstanding.

- [x] **WG-S7-06 — Build correction request, review and transaction history UI**
  - Priority: P0; dependencies: WG-S7-03, WG-S7-04.
  - Acceptance/evidence: Original vs proposed displayed; permissions and conflict/error states tested.
  - Review (2026-12-15). Owner Dim Sareach, reviewer, issue, commit and PR TBD. Branch `feature/WG-S7-06-correction-ui` from `06afd85` with earlier local work. FR-15/18, BR-07, AC-M15/18, AT-07, D08 and Design §6.3. Owner acceptance and hosted CI pending. Next after acceptance is WG-S7-07.
  - 2026-12-18 update. [PR #5](https://github.com/SareachGenZ/WSGM/pull/5) merged implementation `8052f9f` and CI fix `de66449` into main at `8e98b3f`. [Hosted verification](https://github.com/SareachGenZ/WSGM/actions/runs/50216925447) passed migration checks, formatting, build, lint, typecheck, tests and dependency audit. Dim Sareach accepted WG-S7-06 in session and authorized WG-S7-07.
  - [Gift details](../apps/web/src/components/gifts/gift-history.tsx) compare verified and proposed values, support independent decisions and page through private revisions. Added the [correction form](../apps/web/src/components/gifts/correction-form.tsx), same-origin BFF, shared command validation and scoped Gift metadata for actions and pending indicators. No migration, dependency or role changes.
  - Windows, Node 26.15.0, pnpm 12.28.0. `pnpm.cmd --filter @wgms/gift-service... run build`, `pnpm.cmd --filter @wgms/web run build` and `pnpm.cmd --filter @wgms/web --filter @wgms/validation --filter @wgms/gift-service` with `run lint`, `run typecheck` and `run test --runInBand` passed (113 tests in 18 suites). Initial web build hit worker spawn EPERM (exit 1). Typecheck found an optional page access (exit 2). Guarded it and rebuilt with worker permission. `pnpm.cmd exec prettier --check "apps/web/src/components/gifts/{gifts,gift-history,correction-form}.tsx" "apps/web/src/lib/gifts/history.ts" "apps/web/src/app/api/bff/corrections/**/*.ts" "apps/gift-service/src/{corrections,correction-decision,submission-access,gift-history}.ts" "packages/validation/src/schemas.ts" "infra/postgres/verify-{s4-07,s6-06,s6-06-browser,s7-06,s7-06-browser}.mjs" apps/gift-service/src/gift-reads.ts apps/web/src/lib/gifts/model.ts apps/web/src/lib/gifts/history.spec.ts` and `git -c core.safecrlf=false diff --check` passed. Final exits 0.
  - On disposable loopback PostgreSQL 16 with migrated service databases and `WGMS_TEST_CHROME` set, `node infra/postgres/verify-s4-07.mjs` ran the [correction checks](../infra/postgres/verify-s7-06.mjs) and [Chrome flow](../infra/postgres/verify-s7-06-browser.mjs). First run timed out clicking a fieldset-disabled button (exit 1). Waited for CSS enabled state and reran on a fresh fixture (exit 0). Verified private history, cursor, restricted list indicator, denied roles and other event, self-review denial, rejection, stale versions, idempotent replay and USD precision. Chrome checked cash comparison at 375 and 1600 px, simulated conflict and lost response, then independent approval. Non-cash corrections were not exercised in Chrome.

- [x] **WG-S7-07 — Run integrity, race and replay tests**
  - Priority: P0; dependencies: WG-S7-05, WG-S7-06.
  - Acceptance/evidence: AC-M15/18 and AT-07 pass. Assess session and event closure races and duplicate Audit delivery. See the approved AT-09 schedule above.
  - Accepted locally under the revised scope by Dim Sareach on 2026-12-18. Test commit `904ec0a`, PR TBD. Branch `feature/WG-S7-07-integrity-tests` from `8e98b3f`. FR-15/18, AC-M15/18, AT-07/09, D06/D07, ADR-003. No changes to runtime logic, roles, migrations or dependencies.
  - [Correction replay checks](../infra/postgres/verify-s7-07.mjs) run inside the existing Gift history fixture. Race first deliveries of approval and rejection before their proposals, replay the stream, check one inbox claim and unchanged audit evidence per decision, and verify the Audit runtime role lacks update and delete access.
  - Windows, Node 26.3.1, pnpm 12.28.0. Disposable PostgreSQL 16 and RabbitMQ 3. `pnpm.cmd install --frozen-lockfile --prefer-offline` and `pnpm.cmd -r --if-present run db:migrate` passed. Initial `pnpm.cmd -r --if-present run db:generate` exited 1. Retried with `pnpm.cmd -r --workspace-concurrency=2 --if-present run db:generate` and recreated the fixture. `pnpm.cmd --filter @wgms/gift-service... --filter @wgms/collection-service... --filter @wgms/audit-service... --filter @wgms/user-service... --filter @wgms/event-service... --filter @wgms/guest-service... --filter @wgms/gateway... run build` passed.
  - `node infra/postgres/verify-s7-05.mjs` and `node infra/postgres/verify-s5-04.mjs` passed including broker retry, dead-letter replay, correction races, exact totals, private history, audit redaction and duplicate delivery. Session close and event completion denied new submissions while one admitted write finished once. Archive readiness simulated only. Test containers and volumes removed. `node_modules/.bin/prettier.cmd --check infra/postgres/verify-s7-03.mjs infra/postgres/verify-s7-07.mjs` passed after normalizing line endings. Final exits 0. Hosted CI pending.
  - AT-09 remains open for Reporting (WG-S8-01) and Notification (WG-S9-04/06/08). Both require evidence of one effect per duplicate event.

- [x] **WG-S7-08 — Approve G3**
  - Priority: P0; dependencies: WG-S7-07.
  - Acceptance/evidence: Product, technical and QA approve exact reconciliation, audit and critical gift workflows.
  - Dim Sareach approved G3 in session on 2026-12-18 for Product, Technical and QA and authorized WG-S8-01. Evidence in `904ec0a` and `e9915f7`. AT-09 remains required for release.
  - WG-S5-08 verified USD 0.30 and KHR 4,201 separately, excluding pending cash, physical estimates and another event. Retrying a lost acknowledgement committed one gift. WG-S6-07 covered competing reviewers, self-review denial and closure races.
  - WG-S7-07 verified USD 7.25 pending correction and USD 8.10 once approved, retained the original revision and checked replay against append-only Audit entries. Production archive remains disabled pending D07 drain and reconciliation checks. Archive readiness was simulated.
  - Windows, Node 26.3.1, pnpm 12.28.0. `pnpm.cmd --filter @wgms/gift-service --filter @wgms/collection-service --filter @wgms/audit-service --filter @wgms/observability run test --runInBand` passed (exit 0). Hosted CI for `904ec0a` pending.

### S8 — Reporting, exports and dashboard

**Gate:** G4 prerequisite  
**Inherited traceability:** FR-03,16,22; AC-M03,16,22
**Sprint prerequisites:** WG-S7-08

- [x] **WG-S8-01 — Implement Reporting projection schemas and inbox/checkpoints**
  - Priority: P1; dependencies: sprint prerequisites.
  - Acceptance/evidence: For AT-09, duplicate delivery changes the Reporting projection only once. Test out-of-order delivery and document projection rebuild.
  - Review (2026-12-18). Owner Dim Sareach, reviewer and PR TBD. Branch `feature/WG-S8-01-reporting-projections` from `e9915f7`. FR-03/16/22, AC-M03/16/22, AT-09, D06/08/09, ADR-001/003. Additive Reporting migration `20261218010000_reporting_projections`. See [rebuild procedure](WG-S8-01-rebuild.md). Reuses three local workspace packages. No external version changes, new access grants or public API.
  - Windows, Node 26.3.1, pnpm 12.28.0. Offline install attempts exited 1 due to missing registry metadata. `pnpm.cmd install --frozen-lockfile --prefer-offline` passed. Prisma 6.19.3 format, migration diff and generate passed. `pnpm.cmd --filter @wgms/reporting-service...` with `run build` and `pnpm.cmd --filter @wgms/reporting-service` with `run lint`, `run typecheck`, `run test --runInBand` passed (14 tests, 2 suites).
  - Disposable PostgreSQL 16 and RabbitMQ 3 on loopback. `pnpm.cmd -r --if-present run db:migrate`, `node infra/postgres/verify-s7-05.mjs` and [`node infra/postgres/verify-s8-01.mjs`](../infra/postgres/verify-s8-01.mjs) passed (exit 0). Tested duplicate and older messages, rollback, conflicting wedding scope, archived guest ordering and broker delivery. Synthetic snapshots only. Guest relay, full Guest dimensions and historical backfill remain unavailable. Dim Sareach accepted `7f1149e` locally and authorized WG-S8-02 on 2026-12-18. Hosted CI pending.

- [x] **WG-S8-02 — Implement report summaries, filters and freshness**
  - Priority: P1; dependencies: WG-S8-01.
  - Acceptance/evidence: Event/category/staff/date filters; separate currency/status/physical estimates; reconciliation compares authority.
  - Review (2026-12-18). Owner Dim Sareach, reviewer and PR TBD. Branch `feature/WG-S8-02-report-summaries` from `7f1149e`. FR-16, AC-M16, AT-06, D07/08/09. See Design section 8.3. Gateway and Reporting check existing reports.read. Event provides timezone and Guest supplies current guest category IDs. No new grants, external dependencies or migrations.
  - Windows, Node 26.3.1, pnpm 12.28.0. `pnpm.cmd install --frozen-lockfile --prefer-offline` linked workspace authz. Initial build and typecheck failed on Prisma groupBy inference. Switched to parameterized PostgreSQL aggregation. `pnpm.cmd --filter @wgms/reporting-service --filter @wgms/gateway --filter @wgms/event-service --filter @wgms/guest-service` with `run build`, `run lint`, `run typecheck`, `run test --runInBand` passed (130 tests, 14 suites).
  - Disposable PostgreSQL 16 and RabbitMQ 3. `pnpm.cmd -r --if-present run db:migrate`, `node infra/postgres/verify-s8-01.mjs` and `node infra/postgres/verify-s5-04.mjs` with WGMS_TEST_REPORTING_URL passed (exit 0). [Gateway checks](../infra/postgres/verify-s8-02.mjs) use synthetic Gift events, simulated Auth and real authorization, revocation, filters, pagination, estimate separation and stale detection. Matching cash cannot prove full delivery. Dim Sareach accepted `b233d45` and authorized WG-S8-03 in session on 2026-12-18. Historical backfill and hosted CI remain pending.

- [x] **WG-S8-03 — Implement authorized asynchronous export jobs**
  - Priority: P1; dependencies: WG-S8-02.
  - Acceptance/evidence: PDF/CSV/XLSX snapshot includes filters, currency, status and timestamp; download rechecks assignment.
  - Review (2026-12-18). Owner Dim Sareach, reviewer and PR TBD. Branch `feature/WG-S8-03-report-exports` from `b233d45`. FR-16/18/22, AC-M16/22, AT-13, D06/09/10/12. See Design section 8.4 for API, migration and recovery. No new packages or roles. Production File adapter pending S10. No production changes.
  - Windows, Node 26.3.1, pnpm 12.28.0. Prisma format, schema diff and generate passed. `pnpm.cmd --filter @wgms/gift-service --filter @wgms/gateway --filter @wgms/reporting-service` with `run build`, `run lint`, `run typecheck` and `run test --runInBand` passed (65 tests, 10 suites). Lint initially rejected two non-null assertions in the new renderer tests (exit 1). Fixed and reran lint and tests. Independent csv, openpyxl and PyMuPDF readers verified 123 synthetic rows, including a five-page PDF.
  - Two fresh disposable PostgreSQL 16 and RabbitMQ 3 runs. `pnpm.cmd -r --if-present run db:migrate`, `node infra/postgres/verify-s8-01.mjs`, and `node infra/postgres/verify-s5-04.mjs` with WGMS_TEST_REPORTING_URL passed. [Export checks](../infra/postgres/verify-s8-03.mjs) covered all three formats through Gateway, duplicate and conflicting requests, request ownership, assignment revocation, expiry, snapshot grants, worker recovery, audit outbox creation and stale noncash rejection with matching cash. Simulated Auth and synthetic data. Final exits 0. Dim Sareach accepted `2b25695` locally and authorized WG-S8-04 in session on 2026-12-18. Hosted CI pending.

- [x] **WG-S8-04 — Build report views and export job UI**
  - Priority: P1; dependencies: WG-S8-02, WG-S8-03.
  - Acceptance/evidence: Loading/stale/error states, pagination and print view; revoked access prevents download.
  - Review (2026-12-18). Owner Dim Sareach, reviewer and PR TBD. Branch `feature/WG-S8-04-report-ui` from `2b25695`. FR-16/22, AC-M16/22, AT-06/13, D08/09/10/12. See Design section 8.5. Web uses existing permissions and private Gateway routes. Reporting adds filtered per-currency sums for the cards. No migration, dependency or role changes.
  - Windows, Node 26.3.1, pnpm 12.28.0, Next 16.5.1. `pnpm.cmd --filter @wgms/api-client... --filter @wgms/ui... run build`, `pnpm.cmd --filter @wgms/reporting-service --filter @wgms/auth-service... run build` and `pnpm.cmd --filter @wgms/web run build` passed. `pnpm.cmd --filter @wgms/web --filter @wgms/reporting-service` with `run lint`, `run typecheck` and `run test --runInBand` passed (93 tests, 19 suites). The Prettier command wrapper initially failed on parenthesized paths. Invoked the installed Prettier CLI with Node instead.
  - [Signed-in checks](../infra/postgres/verify-s8-04.mjs) via `node infra/postgres/verify-s4-07.mjs` with synthetic accounts, disposable PostgreSQL 16 and RabbitMQ 3, WGMS_TEST_REPORTING_URL and WGMS_TEST_CHROME. Verified private cache partition, CSRF denial, viewer download denial, XLSX bytes and Chrome at 375 and 1600 pixels. Covered stale to refreshed data, filters, CSV job polling and print media. Final disposable run included `pnpm.cmd -r --if-present run db:migrate`, `node infra/postgres/verify-s8-01.mjs`, `node infra/postgres/verify-s5-04.mjs` and the signed-in checks. All exited 0, including filtered totals, pagination and revoked assignment denial. D10 local artifacts only. Dim Sareach accepted `d03d242` and authorized WG-S8-05 on 2026-12-18. Production storage and hosted CI pending.

- [x] **WG-S8-05 — Implement dashboard API and permission-filtered metrics**
  - Priority: P1; dependencies: WG-S8-01, WG-S8-02.
  - Acceptance/evidence: Restricted totals omitted; counts defined; event cache scoped.
  - Review (2026-12-18). Owner Dim Sareach, reviewer and PR TBD. Branch `feature/WG-S8-05-dashboard-api` from `d03d242`. FR-03, AC-M03, D03. See Design section 8.6. Gateway, Guest and Reporting only. Per-request grants, no shared cache, active guest profiles and projected gifts. Cross-event counts use the existing paged event directory in WG-S8-06. No migration, dependency, grant or environment changes.
  - Windows, Node 26.3.1 and pnpm 12.28.0. `pnpm.cmd --filter @wgms/gateway --filter @wgms/guest-service --filter @wgms/reporting-service` with `run build`, `run lint`, `run typecheck` and `run test --runInBand` exited 0 (65 tests in 11 suites).
  - Disposable PostgreSQL 16 and RabbitMQ 3 with synthetic data. `pnpm.cmd -r --if-present run db:migrate`, `node infra/postgres/verify-s8-01.mjs` and `node infra/postgres/verify-s5-04.mjs` exited 0. [Dashboard checks](../infra/postgres/verify-s8-05.mjs) and [summary checks](../infra/postgres/verify-s8-02.mjs) cover no-store, scope, revocation, date boundaries, USD/KHR, counts and empty results. Narrower grants use a simulated authorization result with real projections. Dim Sareach accepted `e74cc20` and authorized WG-S8-06 on 2026-12-18. Hosted CI pending.

- [x] **WG-S8-06 — Build dashboard cards, charts and recent activity views**
  - Priority: P1; dependencies: WG-S8-05.
  - Acceptance/evidence: Accessible charts and text equivalents; no mixed-currency chart totals.
  - Review (2026-12-18). Owner Dim Sareach, reviewer and PR TBD. Branch `feature/WG-S8-06-dashboard-ui` from `e74cc20`. FR-03, AC-M03, D03, D08. See Design section 8.7. Web dashboard and private web routes. No migration, configuration, role or dependency changes.
  - Windows, Node 26.3.1, pnpm 12.28.0, Next 16.5.1. `pnpm.cmd --filter @wgms/web` with `run build`, `run lint`, `run typecheck` and `run test --runInBand` passed (71 tests, 16 suites). Initial lint rejected non-null assertions in tests. Replaced them with explicit guards. Existing Node module-type warnings remain.
  - Started Docker Desktop after the engine was unavailable. Disposable PostgreSQL 16 and RabbitMQ 3, synthetic sessions, WGMS_TEST_REPORTING_URL and WGMS_TEST_CHROME. Initial Chrome run could not find daily rows. Switched to explicit view=dashboard and rebuilt. Final `pnpm.cmd -r --if-present run db:migrate` and `node infra/postgres/verify-s4-07.mjs` exited 0. [Signed-in checks](../infra/postgres/verify-s8-04.mjs) cover viewer, collector, partition, no-store, 375/1600 px Chrome layout and USD/KHR selection with text values. Dim Sareach accepted `72e362f` and authorized WG-S8-07 on 2026-12-18. Hosted CI pending.

- [x] **WG-S8-07 — Run reporting, export and projection tests**
  - Priority: P1 (release required); dependencies: WG-S8-04, WG-S8-06.
  - Acceptance/evidence: AC-M03,16,22 and AT-06,09,13,16 pass; reports reconcile to authority.
  - Review (2026-12-18). Owner Dim Sareach, reviewer and PR TBD. Branch `feature/WG-S8-07-reporting-regression` from `72e362f`. Test fixtures and evidence only. No application, permission, dependency, migration or environment changes.
  - Windows, Node 26.3.1, pnpm 12.28.0, Next 16.5.1. `pnpm.cmd --filter @wgms/web --filter @wgms/reporting-service --filter @wgms/gateway --filter @wgms/guest-service --filter @wgms/gift-service` with `run build`, `run lint`, `run typecheck` and `run test --runInBand` exited 0 (153 tests, 30 suites). Existing Node module-type warnings remain.
  - Disposable PostgreSQL 16 and RabbitMQ 3 with synthetic accounts, separate runtime roles and loopback WGMS_TEST URLs. `pnpm.cmd -r --if-present run db:migrate`, `node infra/postgres/verify-s8-01.mjs`, `node infra/postgres/verify-s5-04.mjs` and `node infra/postgres/verify-s4-07.mjs` (without and with WGMS_TEST_CHROME) exited 0. AT-09 Reporting covered duplicate delivery, rollback, broker redelivery, version ordering and isolation. AT-13 denied revoked generation and download. CSV, XLSX and PDF, stale rejection, expiry and cross-event denial passed.
  - [Mixed cash regression](../infra/postgres/verify-s8-07.mjs) for AC-M03/16/22, AT-06/16. Delayed report warned before replay. Two deliveries of the wedding outbox left one verified cash gift per currency. Dashboard, filtered summary, XLSX snapshot and Gift authority agreed on KHR 41200 and USD 12.50 (USD 23.50 after Chrome correction). Pending USD 99.99 and physical estimate USD 100.00 excluded. Verified snapshot rows matched the report. Chrome passed 375/1600 px checks.
  - Dim Sareach accepted `47b1820` and Sprint 8 locally on 2026-12-18 and authorized WG-S9-01. Hosted CI pending. AT-09 notification evidence remains due in S9 per the approved split. Production artifact verification remains due in S10. G4 stays open.

### S9 — Invitations, RSVP and notification delivery

**Gate:** G4 prerequisite  
**Inherited traceability:** FR-08,09,17; AC-M08,09,17
**Sprint prerequisites:** WG-S4-08, WG-S8-07

- [x] **WG-S9-01 — Implement invitation records, references, QR and delivery lifecycle**
  - Priority: P1; dependencies: sprint prerequisites.
  - Acceptance/evidence: Unguessable revocable reference; delivery state separate from RSVP; guest/event validated.
  - Review (2026-12-18). Owner Dim Sareach, reviewer and PR TBD. Branch `feature/WG-S9-01-invitations` from `47b1820`. FR-08, AC-M08, D03/11/15, G4 prerequisite. Design section 6.5 covers Gateway and Invitation contracts, migration, deployment and rollback. Reuses private workspace @wgms/authz for role checks. No new external library or permission. Email queues only. Trusted delivery outcomes simulated in tests. No RSVP writes, public resolver, provider calls or real invitations.
  - Windows, Node 26.3.1, pnpm 12.28.0, Prisma 6.19.3. Initial offline install failed on the store lock and uncached metadata. `pnpm.cmd --filter @wgms/invitation-service install --ignore-scripts --frozen-lockfile` passed after registry checks. `pnpm.cmd --filter @wgms/invitation-service run db:generate` and `pnpm.cmd --filter @wgms/invitation-service --filter @wgms/gateway` with `run build`, `run lint`, `run typecheck` and `run test --runInBand` exited 0 (27 tests, 5 suites).
  - Initial fixed-mask QR test had an OpenCV decode miss. After selecting among eight masks, 50 random matrices matched Python qrcode byte mode 3-L and decoded with OpenCV 4.11 at one of three scales. A deterministic mask 4 fixture is in reference.spec.ts.
  - Two disposable PostgreSQL 16 and RabbitMQ 3 runs with synthetic users and service-specific loopback roles. `pnpm.cmd -r --if-present run db:migrate` and `node infra/postgres/verify-s4-07.mjs` with WGMS_TEST_INVITATION_URL exited 0. [Invitation checks](../infra/postgres/verify-s9-01.mjs) cover scope, role denials, concurrent idempotency, stale writes, reference rotation, expiry, failure, resend, late outcomes, outbox and cancellation. Final run included Gift, Collection and Reporting. PR workflow updated. Dim Sareach accepted `6467399` and authorized WG-S9-02 on 2026-12-18. Hosted CI pending.
  - Docker registry reset on first build and a separate base-image probe failed to pull. Retry revealed an OpenSSL detection warning. Added OpenSSL and CA certificates to the shared Node 22 image. Final `docker build -f apps/invitation-service/Dockerfile -t wgms-invitation:s901-local .` exited 0. `docker run --rm -i --network none wgms-invitation:s901-local node --input-type=module` with local module imports and a deliberately unreachable loopback address exited 0 after Prisma returned the expected P1001. Database integration was exercised by the host processes above.

- [x] **WG-S9-02 — Implement staff-managed RSVP and history**
  - Priority: P1; dependencies: WG-S9-01.
  - Acceptance/evidence: Attendance and companion counts validated; authorized updates audited.
  - Review (2026-12-18). Owner Dim Sareach, reviewer and PR TBD. Branch `feature/WG-S9-02-staff-rsvp` from `6467399`. FR-09, AC-M09, D03/11/15/16. Design section 6.6 documents staff routes, report filters, migration and rollback. RSVP intent remains separate from actual attendance and delivery. Uses Guest companion limits, zero companions for declines and no public RSVP. UI scheduled for WG-S9-07.
  - Windows, Node 26.3.1, pnpm 12.28.0, Prisma 6.19.3. In Invitation, `node node_modules/prisma/build/index.js format`, `migrate diff` against the preceding schema and `generate` passed. Gateway and Invitation passed 35 tests. Review found Audit lacked the RSVP binding. Linked the existing private @wgms/observability workspace package for the relay. Offline install lacked cached metadata. `pnpm.cmd --filter @wgms/invitation-service install --ignore-scripts --frozen-lockfile` exited 0 after policy checks.
  - Final `pnpm.cmd --filter @wgms/invitation-service --filter @wgms/audit-service --filter @wgms/gateway` with `run build`, `run lint`, `run typecheck` and `run test --runInBand` exited 0 (39 tests, 8 suites). Existing no-console warning at apps/audit-service/src/replay.ts line 21.
  - [Signed-in checks](../infra/postgres/verify-s9-02.mjs) with synthetic users, separate service roles, disposable loopback PostgreSQL 16 and RabbitMQ 3. `pnpm.cmd -r --if-present run db:migrate` and `node infra/postgres/verify-s4-07.mjs` exited 0. Verified write scope, pending filters, validation, concurrent retries, stale edits, restricted history, cancellation and independent delivery. Final run with WGMS_TEST_INVITATION_URL, WGMS_TEST_AUDIT_URL and WGMS_TEST_BROKER_URL verified one central audit entry per revision without private notes. Guest, Gift, Collection and Reporting regression checks passed. PR workflow updated. Dim Sareach accepted `8f10d20` and authorized the WG-S9-03 policy check on 2026-12-18. Hosted CI pending.

- [x] **WG-S9-03 — Resolve external RSVP policy and implement only if approved**
  - Priority: P1; dependencies: WG-S9-01, WG-S9-02.
  - Acceptance/evidence: Approved scoped token expiry/revocation tested or conditional feature recorded not applicable; staff RSVP remains.
  - Review (2026-12-18). Owner Dim Sareach, reviewer and PR TBD. Branch `feature/WG-S9-03-rsvp-policy` from `8f10d20`. D11 remains in force. External RSVP is excluded from this release and AT-11 is not applicable. No guest routes, public tokens, changes to roles, runtime code or migrations. See Design section 6.7.
  - Windows, Node 26.3.1, pnpm 12.28.0, disposable PostgreSQL 16 and RabbitMQ 3 on loopback. `pnpm.cmd -r --if-present run db:migrate` and `node infra/postgres/verify-s4-07.mjs` exited 0 with service-specific test URLs, Invitation, Audit and broker enabled. [Staff access checks](../infra/postgres/verify-s9-02.mjs) confirmed HTTP 401 for anonymous requests and active or cancelled references offered as bearer credentials on GET response, GET history and PUT response. No response data, private notes, guest ID, sibling invitation ID or reference disclosed. Staff reads and updates, retained history and one audit record per revision passed.
  - Initial formatting command expanded a single filename incorrectly. Restored unrelated line endings after checking Git blob hashes and original sizes. `node node_modules/prettier/bin/prettier.cjs --check infra/postgres/verify-s9-02.mjs` exited 0. Dim Sareach accepted `839149b` and authorized WG-S9-04 on 2026-12-18. Hosted CI pending.

- [x] **WG-S9-04 — Implement Notification schema, preferences and inbox**
  - Priority: P1; dependencies: sprint prerequisites.
  - Acceptance/evidence: Recipient-scoped read state; no unauthorized notification contents.
  - Review (2026-12-18). Owner Dim Sareach, reviewer and PR TBD. Branch `feature/WG-S9-04-notification-inbox` from `839149b`. FR-17, recipient privacy portion of AC-M17, D03. Design section 6.8 covers the Notification migration, Gateway API and rollback. Uses existing private @wgms/authz. No new external dependency or role. In-app defaults on, email defaults off. No real notifications or external email. Provider, event consumers and UI remain WG-S9-05/06/07.
  - Windows, Node 26.3.1, pnpm 12.28.0, Prisma 6.19.3. `pnpm.cmd --filter @wgms/notification-service install --ignore-scripts --frozen-lockfile` passed. Prisma format, migrate diff and generate passed. `pnpm.cmd --filter @wgms/notification-service --filter @wgms/gateway` with `run build`, `run lint`, `run typecheck` and `run test --runInBand` exited 0 (27 tests, 5 suites).
  - [Inbox checks](../infra/postgres/verify-s9-04.mjs) with disposable PostgreSQL 16 and RabbitMQ 3, synthetic accounts and separate service roles. `pnpm.cmd -r --if-present run db:migrate` and `node infra/postgres/verify-s4-07.mjs` with WGMS_TEST_NOTIFICATION_URL, service-specific loopback URLs and broker exited 0. Verified recipient separation, role and assignment changes, private counts, paging, duplicate enqueue, read-all retry, preference isolation, concurrent replay and version conflicts. Invitation, RSVP, Audit, Guest, Gift, Collection and Reporting checks passed. Dim Sareach accepted `cc23d67` and authorized WG-S9-05 on 2026-12-18. Hosted CI pending.
  - `docker build -f apps/notification-service/Dockerfile -t wgms-notification:s904-local .` and `docker run --rm -i --network none wgms-notification:s904-local node --input-type=module` exited 0. The isolated smoke check loaded Nest, authz and the generated Prisma client and confirmed the expected P1001 for an intentionally unreachable loopback endpoint. Host integration tests used real disposable databases.

- [x] **WG-S9-05 — Implement Resend email adapter, webhook verification and bounded retries**
  - Priority: P1; dependencies: WG-S9-04.
  - Acceptance/evidence: Invalid signature rejected; provider outage isolated; delivery retry deduplicated; verified domain prerequisite.
  - Review (2026-12-19). Owner Dim Sareach, reviewer and PR TBD. Branch `feature/WG-S9-05-resend-delivery` from `cc23d67`. FR-17, AC-M17, D10/D12/D13. Design 6.9 covers the Notification worker, Gateway webhook, configuration, migration and rollback. No new dependencies. Both flags default off.
  - Local `pnpm.cmd --filter @wgms/notification-service --filter @wgms/gateway run` with `build`, `lint`, `typecheck` and `test --runInBand` passed (13 Notification and 21 Gateway tests). Prettier check passed for changed TypeScript and MJS files.
  - Docker was initially stopped. Started Docker Desktop and ran `pnpm.cmd -r --if-present run db:migrate` on disposable PostgreSQL 16 with separate service roles. [Synthetic delivery checks](../infra/postgres/verify-s9-05.mjs) in `node infra/postgres/verify-s4-07.mjs` with loopback service URLs and RabbitMQ 3 passed for opt-in, event isolation, concurrent claims, stable retry key and body, provider outage, five-retry cap, signed raw bytes, expiry, tampering, replay and out-of-order status.
  - Dim Sareach accepted `2232468` and authorized WG-S9-06 on 2026-12-19. Hosted CI pending. Live G4 checks require domain verification, quota confirmation and approved provider configuration. No external mail or webhook registration. End-to-end gift outage and duplicate event coverage remain in WG-S9-08.

- [x] **WG-S9-06 — Connect invitation, authentication and gift event notifications**
  - Priority: P1; dependencies: WG-S9-01, WG-S9-05.
  - Acceptance/evidence: No duplicate notifications on replay; email contains minimal approved information.
  - Review (2026-12-19). Owner Dim Sareach, reviewer and PR TBD. Branch `feature/WG-S9-06-event-notifications` from `2232468`. FR-17, AC-M17, AT-09, ADR-003. Design 6.10 documents Notification's RabbitMQ bindings, recipients, channel decisions, migration and rollback. Auth retains one-time email. No live mail, new external dependency or public route.
  - Local pnpm store access and offline metadata errors, a registry disconnect and an unsupported fetch option were resolved by linking the existing @wgms/observability workspace locally and retrying `pnpm.cmd --filter @wgms/notification-service install --ignore-scripts --frozen-lockfile`. Policy checks passed. Prisma client generation, Notification `tsc -p tsconfig.json`, `eslint .`, `tsc -p tsconfig.json --noEmit`, `jest --runInBand` (23 tests in four suites) and Prettier check on changed scripts passed.
  - Ran `node node_modules/prisma/build/index.js migrate deploy` per service against disposable PostgreSQL 16. [Notification checks](../infra/postgres/verify-s9-06.mjs) via `node infra/postgres/verify-s4-07.mjs` with loopback service roles and RabbitMQ 3 passed. Synthetic broker replay, cross-event denial, scheduling rollback, concurrent retry, email-only isolation, preference changes and fixed email content verified. Dim Sareach accepted `a2c9fdd` and authorized WG-S9-07 on 2026-12-19. Hosted CI pending. Full gift/provider outage coverage remains WG-S9-08. Live provider prerequisites remain open for G4.

- [x] **WG-S9-07 — Build invitation, RSVP and notification UI**
  - Priority: P1; dependencies: WG-S9-02, WG-S9-03, WG-S9-06.
  - Acceptance/evidence: Authorized send/resend/cancel, staff RSVP and status views; external route only if approved.
  - Review (2026-12-19). Owner Dim Sareach, reviewer and PR TBD. Branch `feature/WG-S9-07-invitation-notification-ui` from `a2c9fdd`. FR-08/09/17, AC-M08/09/17, D11 and D15. Design 6.11 covers protected wedding navigation, invitation and RSVP screens, personal inbox and web handler. No new dependencies, migration or guest route.
  - Local `pnpm.cmd --filter @wgms/web run` with `build`, `lint`, `typecheck` and `test --runInBand` passed (75 tests, 17 suites). Fixed initial TypeScript return and optional path errors and ESLint pagination assertions. Prettier checked changed web and integration files. Jest reported the existing module-type warning in bff-token-store.ts.
  - Disposable PostgreSQL 16 and RabbitMQ 3, synthetic accounts. `pnpm.cmd -r --if-present run db:migrate` and the `node infra/postgres/verify-s4-07.mjs` suite with temporary browser harness passed. [Signed-in web checks](../infra/postgres/verify-s9-07.mjs) covered origin, partition, cross-wedding denial, replay, one-time QR, send, simulated failure, resend, cancellation, RSVP conflict and history, inbox and preference writes. Headless Chrome via local Python Playwright at 1280 and 390 pixels checked draft creation, QR, RSVP with companions, history, queue and cancellation, preferences, unread filtering and horizontal fit. Temporary databases and harness removed.
  - Dim Sareach accepted `61b1989` and authorized WG-S9-08 on 2026-12-19. Hosted CI pending. No external mail. Guest email dispatch from queued invitations remains unverified and separate from the staff notification worker. Live provider configuration and domain checks remain G4 prerequisites.

- [x] **WG-S9-08 — Run invitation and notification integration tests**
  - Priority: P1 (release required); dependencies: WG-S9-07.
  - Acceptance/evidence: Evaluate AC-M08/09/17, AT-08 and conditional AT-11. For AT-09, duplicate delivery produces one notification effect. Provider outage does not roll back gifts.
  - Review (2026-12-19). Owner Dim Sareach, reviewer and PR TBD. Branch `feature/WG-S9-08-notification-integration` from `61b1989`. Added [outage and replay checks](../infra/postgres/verify-s9-08.mjs) to the signed-in [integration suite](../infra/postgres/verify-s4-07.mjs). No production code, schema, dependency or configuration change.
  - Local disposable PostgreSQL 16 and RabbitMQ 3 with synthetic accounts and separate service roles. `pnpm.cmd -r --if-present run db:migrate` and `node infra/postgres/verify-s4-07.mjs` with loopback WGMS_TEST service URLs and broker exited 0. Prettier check passed on both scripts. `pnpm.cmd --filter @wgms/invitation-service --filter @wgms/notification-service --filter @wgms/reporting-service --filter @wgms/gift-service run test --runInBand` passed 81 tests across 14 suites.
  - AC-M08 and AC-M09 passed locally. Rechecked reference rotation and revocation, failed delivery and resend, independent staff RSVP, nonnegative counts, history, permissions and cross-wedding isolation. AT-11 remains inapplicable under D11. Anonymous requests with active and cancelled references were denied.
  - AC-M17 and AT-08 passed locally. Submitted and independently verified USD 31.75 through the web API with Notification stopped. Recovered the queued event and simulated HTTP 503. DeliveryAttempt recorded HTTP_503 and a retry at least 60 seconds later. An early poll made no provider request. Advanced the synthetic retry timestamp and verified recovery with the original payload and idempotency key. The committed gift and effective revision stayed unchanged. WG-S9-05 also confirmed the five-retry cap.
  - AT-09 passed locally. Published the actual verification outbox record twice before restarting the consumer and once after recovery. Three RabbitMQ deliveries produced one recipient notification, one Reporting projection and one simulated email acceptance. Gift relay publication was driven by the fixture. No external mail or live guest delivery tested. Dim Sareach accepted `721f6f4` and Sprint 9 and authorized WG-S10-01 on 2026-12-19. Hosted CI and G4 provider checks remain open.

### S10 — Private files, settings and extended integration

**Gate:** G4  
**Inherited traceability:** FR-19,20,24; AC-M19,20,24
**Sprint prerequisites:** WG-S8-07, WG-S9-08

- [x] **WG-S10-01 — Implement private GCS file metadata and upload intent lifecycle**
  - Priority: P1; dependencies: sprint prerequisites.
  - Acceptance/evidence: Private object keys, resource association, size/type validation and completion verification.
  - Review (2026-12-19). Owner Dim Sareach, reviewer and PR TBD. Branch `feature/WG-S10-01-private-upload-intents` from `721f6f4`. FR-20, AC-M20 upload scope, D10/D12. Design 6.12 describes File metadata and migration, private GCS signing, scan verdicts, Gateway and Gift contracts, rollback and proposed five-minute URL, fifteen-minute intent and one-hour temporary gift reference windows. No new third-party dependencies.
  - `pnpm.cmd --filter @wgms/file-service install --ignore-scripts --frozen-lockfile`, Prisma format, generate and migrate diff passed. `pnpm.cmd --filter @wgms/file-service --filter @wgms/gateway run` with `build`, `lint`, `typecheck` and `test --runInBand` passed (10 File and 21 Gateway tests). Prettier checked changed scripts and File package/config after formatting. A broader check also reported three unchanged File scaffold files.
  - Disposable PostgreSQL 16 and RabbitMQ 3, synthetic identities and bytes. `pnpm.cmd -r --if-present run db:migrate` and `node infra/postgres/verify-s4-07.mjs` with loopback service URLs including WGMS_TEST_FILE_URL and broker passed. [File checks](../infra/postgres/verify-s10-01.mjs) used real Gateway, User, Event, Guest, File and Gift's reference adapter with simulated Google IAM, GCS and scanner responses. Covered ownership, private bucket enforcement, input rejection, concurrent issuance/completion, pending and failed scans, mismatched generation, checksum, size, visibility and temporary expiry. Added the File fixture to PR checks.
  - The first Docker build failed during the pnpm download. Retrying `docker build -f apps/file-service/Dockerfile -t wgms-file:s1001-local .` passed. `docker run --rm -i --network none wgms-file:s1001-local node --input-type=module` passed Nest startup, liveness, disabled upload guard and Prisma engine loading (expected P1001 against deliberately unreachable loopback).
  - Dim Sareach accepted `63242b3` and authorized WG-S10-02 on 2026-12-19. Hosted CI pending. No live credentials, provider provisioning or real uploads. Verify restricted signer, rotating token, private bucket, scanner, CORS and signed request expiry before G4. Report export association remains dependent on WG-S10-03 production integration.

- [ ] **WG-S10-02 — Implement signed download, deletion and storage lifecycle**
  - Priority: P1; dependencies: WG-S10-01.
  - Acceptance/evidence: Current authorization required; short expiry; retention/deletion policy enforced.
  - Review (2026-12-19). Owner Dim Sareach, reviewer and PR TBD. Branch `feature/WG-S10-02-file-lifecycle` from `63242b3`. FR-20, AC-M20, AT-12 and D12. Design 6.13 documents authenticated 60-second application links, generation-specific retrieval, deletion receipts, opt-in cleanup, evidence holds, migration and rollback. No new dependencies.
  - Prisma format and generate, Prettier check and `pnpm.cmd --filter @wgms/file-service --filter @wgms/gateway run` with `build`, `lint`, `typecheck`, `test --runInBand` passed (13 File and 21 Gateway tests). Unit checks include actor, event, file and generation binding, tampering, the expiry boundary, report deadline and disabled cleanup.
  - Disposable PostgreSQL 16 and RabbitMQ 3. `pnpm.cmd -r --if-present run db:migrate` and `node infra/postgres/verify-s4-07.mjs` with loopback service URLs and broker passed. [Lifecycle checks](../infra/postgres/verify-s10-02.mjs) verified exact PNG bytes, current permissions, cross-event denial, expiry, revocation and restored access, concurrent deletion and key conflict, immediate read denial, abandoned upload removal, simulated provider failure and retry, and held Gift evidence. Temporary resources removed.
  - Hosted CI, owner acceptance and live GCS verification remain open. No real storage deletion. Cleanup defaults off. Gift validation holds survive failed submissions pending owner reconciliation. Next after acceptance is WG-S10-03 for event and gift image integration and report downloads.

- [ ] **WG-S10-03 — Integrate event/gift images and report file downloads**
  - Priority: P1; dependencies: WG-S10-02.
  - Acceptance/evidence: Cross-event file refs and revoked exports denied; upload errors recoverable.
  - Tracking: owner TBD | issue/PR TBD | test evidence TBD | reviewer TBD.

- [ ] **WG-S10-04 — Implement platform, event and user settings APIs**
  - Priority: P1; dependencies: sprint prerequisites.
  - Acceptance/evidence: Scope, approved currency/date/language and notification/upload policies validated; audit emitted.
  - Tracking: owner TBD | issue/PR TBD | test evidence TBD | reviewer TBD.

- [ ] **WG-S10-05 — Build settings screens and finish role-aware administration**
  - Priority: P1; dependencies: WG-S10-04.
  - Acceptance/evidence: UI reflects permissions; server denies forbidden changes regardless of UI.
  - Tracking: owner TBD | issue/PR TBD | test evidence TBD | reviewer TBD.

- [ ] **WG-S10-06 — Complete audit export and monitoring integration**
  - Priority: P0/P1; dependencies: WG-S10-02, WG-S10-04.
  - Acceptance/evidence: Authorized logs only; redaction, correlation, health and alert ownership documented.
  - Tracking: owner TBD | issue/PR TBD | test evidence TBD | reviewer TBD.

- [ ] **WG-S10-07 — Run private files, settings and integration tests**
  - Priority: P1; dependencies: WG-S10-03, WG-S10-05, WG-S10-06.
  - Acceptance/evidence: AC-M19,20,24 and AT-12,13,20,21 pass; all modules demonstrated.
  - Tracking: owner TBD | issue/PR TBD | test evidence TBD | reviewer TBD.

- [ ] **WG-S10-08 — Approve G4**
  - Priority: P0/P1; dependencies: WG-S10-07.
  - Acceptance/evidence: Product and QA approve complete initial scope and document conditional decisions.
  - Tracking: owner TBD | issue/PR TBD | test evidence TBD | reviewer TBD.

### S11 — Integrated testing, security and accessibility

**Gate:** G5 prerequisite  
**Inherited traceability:** NFR-01,02,06,07,08,10; all FR
**Sprint prerequisites:** WG-S10-08

- [ ] **WG-S11-01 — Execute all module acceptance and cross-module test cases**
  - Priority: P0; dependencies: sprint prerequisites.
  - Acceptance/evidence: AC-M01–24 and AT-01–22 tracked; conditional or blocked cases have reasons, not false passes.
  - Tracking: owner TBD | issue/PR TBD | test evidence TBD | reviewer TBD.

- [ ] **WG-S11-02 — Run real PostgreSQL concurrency and rollback/replay tests**
  - Priority: P0; dependencies: sprint prerequisites.
  - Acceptance/evidence: Financial transitions, idempotency, outbox and projection convergence validated under contention.
  - Tracking: owner TBD | issue/PR TBD | test evidence TBD | reviewer TBD.

- [ ] **WG-S11-03 — Run security tests and OWASP ZAP against authorized staging/local targets**
  - Priority: P0; dependencies: sprint prerequisites.
  - Acceptance/evidence: Cross-event, privilege escalation, session, injection, upload, rate limits and redaction results recorded.
  - Tracking: owner TBD | issue/PR TBD | test evidence TBD | reviewer TBD.

- [ ] **WG-S11-04 — Run Playwright desktop/mobile and browser matrix**
  - Priority: P0; dependencies: sprint prerequisites.
  - Acceptance/evidence: Critical workflows pass supported browsers; network retry and event switch regression covered.
  - Tracking: owner TBD | issue/PR TBD | test evidence TBD | reviewer TBD.

- [ ] **WG-S11-05 — Run accessibility review and keyboard/screen-reader checks**
  - Priority: P0; dependencies: WG-S11-04.
  - Acceptance/evidence: AT-19 and NFR-06 assessed; labels, contrast, focus and errors documented.
  - Tracking: owner TBD | issue/PR TBD | test evidence TBD | reviewer TBD.

- [ ] **WG-S11-06 — Triage defects, fix and rerun regressions**
  - Priority: P0; dependencies: WG-S11-01, WG-S11-02, WG-S11-03, WG-S11-04, WG-S11-05.
  - Acceptance/evidence: No unresolved critical defects; residual risks reviewed; test evidence linked.
  - Tracking: owner TBD | issue/PR TBD | test evidence TBD | reviewer TBD.

- [ ] **WG-S11-07 — Prepare release candidate and security review**
  - Priority: P0; dependencies: WG-S11-06.
  - Acceptance/evidence: Immutable artifact IDs, dependency scans and reviewed threat model recorded.
  - Tracking: owner TBD | issue/PR TBD | test evidence TBD | reviewer TBD.

### S12 — Performance, staging operations and recovery rehearsal

**Gate:** G5  
**Inherited traceability:** FR-24; NFR-03,04,05,09,11,12
**Sprint prerequisites:** WG-S11-07

- [ ] **WG-S12-01 — Confirm workload, capacity, recovery and alert targets**
  - Priority: P0; dependencies: sprint prerequisites.
  - Acceptance/evidence: Stakeholder-approved NFR thresholds; draft targets not silently promoted.
  - Tracking: owner TBD | issue/PR TBD | test evidence TBD | reviewer TBD.

- [ ] **WG-S12-02 — Provision isolated staging and provider configuration**
  - Priority: P0; dependencies: WG-S12-01.
  - Acceptance/evidence: Vercel, Railway, Cloudflare, PostgreSQL, GCS, Resend, Sentry, Umami configured without production data; authorized spend only.
  - Tracking: owner TBD | issue/PR TBD | test evidence TBD | reviewer TBD.

- [ ] **WG-S12-03 — Run k6 workloads and query/queue profiling**
  - Priority: P0; dependencies: WG-S12-02.
  - Acceptance/evidence: p95 and throughput measured against approved load; backlog recovery and bottlenecks recorded.
  - Tracking: owner TBD | issue/PR TBD | test evidence TBD | reviewer TBD.

- [ ] **WG-S12-04 — Run backup and coordinated restore/replay drill**
  - Priority: P0; dependencies: WG-S12-02.
  - Acceptance/evidence: AT-17 measured RPO/RTO; restore reconciles exact currency totals and event checkpoints.
  - Tracking: owner TBD | issue/PR TBD | test evidence TBD | reviewer TBD.

- [ ] **WG-S12-05 — Rehearse migration and rollback/forward recovery**
  - Priority: P0; dependencies: WG-S12-02, WG-S12-04.
  - Acceptance/evidence: Compatible schema/artifact sequence documented; rollback does not silently lose gift records.
  - Tracking: owner TBD | issue/PR TBD | test evidence TBD | reviewer TBD.

- [ ] **WG-S12-06 — Exercise venue outage and numbered manual collection**
  - Priority: P0; dependencies: WG-S12-02.
  - Acceptance/evidence: Restricted manual record handling, deduplicated re-entry and review reconciled; no offline feature added.
  - Tracking: owner TBD | issue/PR TBD | test evidence TBD | reviewer TBD.

- [ ] **WG-S12-07 — Configure monitoring, redaction, alerts and runbooks**
  - Priority: P0; dependencies: WG-S12-02.
  - Acceptance/evidence: Test alerts reach approved owners; logs do not contain private gift data; incident steps documented.
  - Tracking: owner TBD | issue/PR TBD | test evidence TBD | reviewer TBD.

- [ ] **WG-S12-08 — Approve G5**
  - Priority: P0; dependencies: WG-S12-03, WG-S12-04, WG-S12-05, WG-S12-06, WG-S12-07.
  - Acceptance/evidence: QA, security and operations sign off NFRs, recovery, integrated testing and residual risks.
  - Tracking: owner TBD | issue/PR TBD | test evidence TBD | reviewer TBD.

### S13 — UAT, production release and handover

**Gate:** G6  
**Inherited traceability:** All FR, AC-M, AT and NFR
**Sprint prerequisites:** WG-S12-08

- [ ] **WG-S13-01 — Conduct role-based UAT and collect signoff**
  - Priority: P0; dependencies: sprint prerequisites.
  - Acceptance/evidence: Owner/admin/collector/reviewer/viewer validate approved workflows with protected test data.
  - Tracking: owner TBD | issue/PR TBD | test evidence TBD | reviewer TBD.

- [ ] **WG-S13-02 — Confirm production budget, accounts, secrets, DNS, TLS and email domain**
  - Priority: P0; dependencies: WG-S13-01.
  - Acceptance/evidence: Approved spend and least privilege; environment isolation, provider checks and support ownership verified.
  - Tracking: owner TBD | issue/PR TBD | test evidence TBD | reviewer TBD.

- [ ] **WG-S13-03 — Confirm backups, release manifest and migration/rollback plan**
  - Priority: P0; dependencies: WG-S13-02.
  - Acceptance/evidence: Tested backup and artifact digests; explicit rollback triggers and recovery owner.
  - Tracking: owner TBD | issue/PR TBD | test evidence TBD | reviewer TBD.

- [ ] **WG-S13-04 — Deploy approved artifacts in dependency order**
  - Priority: P0; dependencies: WG-S13-03.
  - Acceptance/evidence: Authorized release only; migration and health checks pass at each step; stop on failure.
  - Tracking: owner TBD | issue/PR TBD | test evidence TBD | reviewer TBD.

- [ ] **WG-S13-05 — Run production smoke tests and financial reconciliation**
  - Priority: P0; dependencies: WG-S13-04.
  - Acceptance/evidence: Controlled smoke data; login, event, guest, gift, verification, report, email and file checks; exact totals reconcile.
  - Tracking: owner TBD | issue/PR TBD | test evidence TBD | reviewer TBD.

- [ ] **WG-S13-06 — Monitor launch and hand over support documentation**
  - Priority: P0; dependencies: WG-S13-05.
  - Acceptance/evidence: Alerts, operator training, manual contingency, release notes and incident contacts handed over.
  - Tracking: owner TBD | issue/PR TBD | test evidence TBD | reviewer TBD.

- [ ] **WG-S13-07 — Approve G6**
  - Priority: P0; dependencies: WG-S13-06.
  - Acceptance/evidence: Product, technical, operations and security approve release evidence; no critical blockers.
  - Tracking: owner TBD | issue/PR TBD | test evidence TBD | reviewer TBD.

### POST — Maintenance and continuous improvement

**Gate:** G7 (recurring)  
**Inherited traceability:** Plan §16; G7; operational NFRs  
**Sprint prerequisites:** WG-S13-07

- [ ] **WG-POST-01 — Monitor health, backups, reconciliation and incident alerts**
  - Priority: P1; dependencies: sprint prerequisites.
  - Acceptance/evidence: Approved cadence and owners; alert incidents and remediation logged.
  - Tracking: owner TBD | issue/PR TBD | test evidence TBD | reviewer TBD.

- [ ] **WG-POST-02 — Review dependencies, vulnerabilities and access assignments**
  - Priority: P1; dependencies: WG-POST-01.
  - Acceptance/evidence: Security patches reviewed and regression tested; stale access removed with audit.
  - Tracking: owner TBD | issue/PR TBD | test evidence TBD | reviewer TBD.

- [ ] **WG-POST-03 — Review capacity, cost and operational feedback**
  - Priority: P1; dependencies: WG-POST-01.
  - Acceptance/evidence: Approved limits tracked; future improvements enter change-controlled backlog.
  - Tracking: owner TBD | issue/PR TBD | test evidence TBD | reviewer TBD.

- [ ] **WG-POST-04 — Repeat restore, key rotation and pre-event readiness drills**
  - Priority: P1; dependencies: WG-POST-01.
  - Acceptance/evidence: Recovery evidence recorded at approved intervals; manual fallback rehearsed.
  - Tracking: owner TBD | issue/PR TBD | test evidence TBD | reviewer TBD.

- [ ] **WG-POST-05 — Review G7 maintenance evidence**
  - Priority: P1; dependencies: WG-POST-02, WG-POST-03, WG-POST-04.
  - Acceptance/evidence: Operations and product review incident trends and next backlog; recurring gate not marked permanently complete.
  - Tracking: owner TBD | issue/PR TBD | test evidence TBD | reviewer TBD.

## 3. Requirement coverage checklist

These subchecks are traceability evidence, not extra independent sprint estimates. Link each to the implementing task/PR and its module acceptance scenario. Preserve original feature wording; conditional items stay conditional.

### FR-01 — Authentication and Authorization — P0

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


### 13.4 Product decisions requiring approval

- Required guest contact fields and CSV partial-success versus all-or-nothing policy.
- Guest self-service RSVP versus staff-only responses; token expiration and revocation.
- Collector self-verification exception, if any; who may reopen or cancel events.
- Currency precision, maximum amounts, event timezone default, collection session closing/reopening policy.
- Export retention, upload size/type limits, notification retry limits and audit retention.
- Quantitative availability, concurrent users, peak gift submissions, dataset size and browser support targets.

These are not silently assumed to be approved. The additional validation and concurrency rules in this PRD are proposed refinements. Provider compatibility and legal requirements have not been externally verified at this stage.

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
| Product owner | Dim Sareach — Baseline scope approved (`WG-S0-01`, 2026-12-10); G0 pending |
| Technical lead | Dim Sareach — Baseline scope approved (`WG-S0-01`, 2026-12-10); S0 spikes pending |
| Security/QA reviewer | Dim Sareach — Baseline scope approved (`WG-S0-01`, 2026-12-10); independent review flagged for G5/G6 |

`Docs/Design.md`, `Docs/Plan.md`, `Docs/Task.md`, `Docs/WG-S0-01-readiness.md`, and root `AGENT.md` are prepared and synchronized for Sprint 0 execution. Changes to this PRD must be versioned and reviewed for scope, security, financial integrity and test impact.

For module-specific implementation sprints use Plan §7. WG-S11-01 executes integrated acceptance.

## 4. API contract coverage

Each row is a contract verification subcheck. Implement in the owning service; gateway and frontend must use the documented contract. Record OpenAPI diff, contract tests and permission-negative cases. P = `/api/v1`; E = `/api/v1/events/{eventId}`. Endpoint names are proposed.

- [ ] Auth — P/auth — POST login, logout, refresh, register (if enabled), verify-email, forgot-password, reset-password — public credential flows / session owner
- [ ] Auth — P/auth/sessions — GET; DELETE /{sessionId} — session owner or authorized revocation
- [ ] Users — P/users — GET, POST; GET/PATCH /{userId}; POST /{userId}/activate or deactivate — users.manage
- [ ] Users — P/me — GET, PATCH; GET/PATCH /preferences — self
- [ ] Roles — P/roles — GET, POST; GET/PATCH /{roleId}; PUT /{roleId}/permissions — roles.manage, delegation limits
- [ ] Roles — P/permissions — GET — roles.read
- [ ] Events — P/events — GET, POST — events.list/create
- [ ] Events — E — GET, PATCH; POST /transitions — events.read/update/transition
- [ ] Events — E/settings — GET, PATCH — settings.event.manage
- [ ] Assignments — E/assignments — GET, POST; PATCH/DELETE /{assignmentId} — staff.manage
- [ ] Guests — E/guests — GET, POST; GET/PATCH /{guestId}; POST /{guestId}/archive — guests.read/write/archive
- [ ] Guests — E/guests/{guestId}/gifts — GET — guests.read + gifts.read
- [ ] Guests — E/guest-categories — GET, POST; PATCH/DELETE /{id} — groups.manage
- [ ] Guests — E/guest-groups — GET, POST; PATCH/DELETE /{id}; PUT/DELETE /{id}/members/{guestId} — groups.manage
- [ ] Guests — E/guest-imports — POST; GET /{jobId}; GET /{jobId}/errors — guests.import
- [ ] Invitations — E/invitations — GET, POST; GET/PATCH /{id}; POST /{id}/send, resend, cancel, rotate-reference — invitations.manage
- [ ] RSVP — E/invitations/{id}/rsvp — GET, PUT; GET /history — rsvp.read/write
- [ ] RSVP — P/rsvp/resolve, P/rsvp/respond — POST (conditional) — scoped revocable token only
- [ ] Gifts — E/gifts — GET, POST; GET /{giftId}; GET /{giftId}/history — gifts.read/submit/history
- [ ] Gifts — E/gifts/{giftId}/resubmit — POST — gifts.submit; version and state
- [ ] Verification — E/gifts/{giftId}/decisions — POST — gifts.verify; no self-review by default
- [ ] Correction — E/gifts/{giftId}/corrections — GET, POST; POST /{correctionId}/decision — gifts.correct.request/approve
- [ ] Categories — E/gift-categories — GET, POST; PATCH /{id} — gifts.categories.manage
- [ ] Collection — E/collection-sessions — GET, POST; GET /{id}; POST /{id}/open, close, reopen — collection.manage
- [ ] Collection — E/collection-sessions/{id}/assignments — GET, POST; DELETE /{assignmentId} — collection.assign
- [ ] Verification — E/review-queue — GET — gifts.verify
- [ ] Reporting — E/dashboard — GET — dashboard.read with field-level permissions
- [ ] Reporting — E/reports/summary — GET — reports.read
- [ ] Reporting — E/reports/exports — POST; GET /{jobId}; POST /{jobId}/download — reports.export + current access
- [ ] Notifications — P/notifications — GET; POST /{id}/read; POST /read-all — self
- [ ] Notifications — P/me/notification-preferences — GET, PATCH — self
- [ ] Files — E/files — POST /upload-intents; POST /{id}/complete; POST /{id}/download; DELETE /{id} — resource-level file authorization
- [ ] Audit — E/audit-logs — GET — audit.read.event
- [ ] Audit — P/admin/audit-logs — GET — audit.read.platform; private data policy
- [ ] Settings — P/admin/settings — GET, PATCH — settings.platform.manage
- [ ] Operations — /health/live, /health/ready, /metrics — GET on each service — private monitoring identity

## 5. Acceptance and non-functional test registers

All rows are pending. Record actual result, environment, artifact, evidence and reviewer. Do not mark a conditional test passed merely because the feature is excluded.

- [ ] AT-01 — Owner A requests event B gift by ID — Denied; no data leakage. — Result: Not run; evidence TBD.
- [x] AT-02 — Collector submits same request twice — Same gift ID; one record and one effective contribution. — Result: WG-S5-08 local pass. One gift and one verified contribution after retry. Accepted with WG-S5-08 on 2026-12-15.
- [x] AT-03 — Same idempotency key, changed amount — Conflict; original unchanged. — Result: WG-S5-08 local pass. HTTP 409 and original amount retained. Accepted with WG-S5-08 on 2026-12-15.
- [ ] AT-04 — Two reviewers act concurrently — Only one valid transition succeeds. — Result: WG-S6-03 accepted locally, one committed decision and one conflict. Sprint verification pending.
- [ ] AT-05 — Collector tries own verification — Denied unless approved exception policy applies. — Result: WG-S6-03/04 local pass, including all three self-decisions after resubmission. Final review pending.
- [ ] AT-06 — Mixed KHR/USD, pending and physical gifts — Separate exact verified totals; no estimates included. — Result: WG-S5-08 local ledger pass. S5 accepted on 2026-12-15. WG-S8-07 local pass with USD 12.50 and KHR 41200. Pending cash and physical estimates excluded.
- [x] AT-07 — Verified correction requested then approved — Old value until approval; new value counted once; history preserved. — Result: Passed locally 2026-12-18 under WG-S7-07. USD 7.25 until approval, then USD 8.10 once with original revision retained. Accepted locally.
- [x] AT-08 — Notification provider unavailable — Gift stays committed; failure visible and retry scheduled per policy. — Result: Passed locally under WG-S9-08 on 2026-12-19. HTTP 503 recorded, retry scheduled, gift unchanged through recovery. Accepted locally with WG-S9-08.
- [x] AT-09 — Duplicate domain event delivered — Reporting and notification effects deduplicated. — Result: Reporting duplicate delivery passed locally under WG-S8-01 and WG-S8-07, including RabbitMQ replay. WG-S9-08 confirmed one notification and one projection across three RabbitMQ deliveries on 2026-12-19. Accepted locally with WG-S9-08.
- [ ] AT-10 — CSV contains invalid rows and formula text — Row errors identified; export safely escaped; approved import policy applied. — Result: Local pass for CSV preview, `D10` `PARTIAL_SUCCESS` / `ALL_OR_NOTHING` import policies, `/errors` inspection, and `sanitizeSpreadsheetCell` CSV export neutralization on 2026-12-14 (`WG-S4-04`–`07`). Review and later sprint coverage pending.
- [ ] AT-11 — Revoked RSVP reference used — Denied; no unrelated guest information disclosed. Conditional on external RSVP approval. — Result: Not applicable under D11 for the staff-only release. No external RSVP route. Reopen before enabling guest self-service. WG-S9-03 tested the staff boundary separately.
- [ ] AT-12 — Signed file URL expires — Access fails; new URL requires authorization. — Result: Local WG-S10-02 pass on 2026-12-19. Expired link denied, existing link and reissue denied after revocation, new authorized link worked after restoration. Live storage and WG-S10-07 verification pending.
- [ ] AT-13 — Export requester loses assignment — Download authorization fails. — Result: WG-S8-03 and WG-S8-07 passed locally for revocation before generation and download. S10 provider verification pending.
- [ ] AT-14 — Archived event receives gift — Denied; audited reopening required. — Result: Not run; evidence TBD.
- [ ] AT-15 — Account disabled during active session — Protected operations fail according to approved revocation contract. — Result: Not run; evidence TBD.
- [ ] AT-16 — Report projection delayed — Freshness visible; authoritative reconciliation succeeds. — Result: WG-S8-07 local pass. Delayed summary STALE, replayed summary UNCONFIRMED, export snapshot RECONCILED against Gift totals and versions.
- [ ] AT-17 — Restore from backup — Recovery validated against approved RPO/RTO. — Result: Not run; evidence TBD.
- [x] AT-18 — Mobile collection with interrupted network — Clear failure/retry state; no duplicate gift on resubmission. — Result: WG-S5-06 mobile browser and WG-S5-08 socket loss and web retry tests passed locally. Accepted with WG-S5-08 on 2026-12-15.
- [ ] AT-19 — Keyboard-only critical workflow — All required actions usable with clear focus and labels. — Result: Not run; evidence TBD.
- [ ] AT-20 — Invalid file type, oversized upload — Rejected; no publicly accessible artifact. — Result: Not run; evidence TBD.
- [ ] AT-21 — Sensitive fields in errors or analytics — Redacted; no secrets or private gift data exposed. — Result: Not run; evidence TBD.
- [ ] AT-22 — Event switch during pending fetch — No previous event data rendered in new event context. — Result: Local pass for wedding details/selector (`WG-S3-06`) and guest directory/detail context switch (`WG-S4-07`) on 2026-12-14. Review and later sprint coverage pending.
- [ ] NFR-01 — Event isolation and least privilege — All cross-event and role escalation negative tests pass. — Result: Not run; evidence TBD.
- [ ] NFR-02 — Exact monetary integrity — Decimal arithmetic and reconciliation test suite passes. — Result: Not run; evidence TBD.
- [ ] NFR-03 — API latency — Proposed p95 <500 ms ordinary reads and <1 s gift submissions at agreed workload, excluding external network latency. — Result: Not run; evidence TBD.
- [ ] NFR-04 — Availability and resilience — Health checks, bounded retries, timeouts, failure recovery and manual contingency exercised; availability target TBD. — Result: Not run; evidence TBD.
- [ ] NFR-05 — Backup/recovery — Proposed RPO 24h, RTO 4h; restore exercise against approved targets; assess tighter wedding-day needs. — Result: Not run; evidence TBD.
- [ ] NFR-06 — Accessibility — WCAG 2.2 AA target; keyboard, labels, contrast and screen-reader checks for critical flows. — Result: Not run; evidence TBD.
- [ ] NFR-07 — Compatibility — Modern desktop browsers, tablets and phones; supported browser versions TBD. — Result: Not run; evidence TBD.
- [ ] NFR-08 — Maintainability — Strict TypeScript, documented APIs, reviewed changes, independent migrations, automated tests. — Result: Not run; evidence TBD.
- [ ] NFR-09 — Scalability — Independently deployable services, pagination, indexed queries, asynchronous heavy reports; capacity TBD. — Result: Not run; evidence TBD.
- [ ] NFR-10 — Privacy — Private files, redacted logs, minimized data collection, approved retention and deletion policies. — Result: Not run; evidence TBD.
- [ ] NFR-11 — Observability — Correlation IDs, health, error and critical workflow metrics; alert ownership approved. — Result: Not run; evidence TBD.
- [ ] NFR-12 — Deployment safety — Separate environments, secret management, CI checks and rollback/forward recovery runbooks. — Result: Not run; evidence TBD.

## 6. Business rule regression checklist

- [ ] BR-01 — Every guest, invitation, collection session and gift must belong to an authorized wedding event. — Link positive and negative test evidence.
- [ ] BR-02 — A guest may contribute multiple gifts; duplicate detection must not prohibit legitimate separate contributions. — Link positive and negative test evidence.
- [ ] BR-03 — Cash amounts must be positive, use an allowed currency and comply with configured decimal precision. — Link positive and negative test evidence.
- [ ] BR-04 — KHR and USD totals must be displayed separately. Currency conversion is excluded unless an approved exchange-rate policy is introduced. — Link positive and negative test evidence.
- [ ] BR-05 — Physical gift estimates must not be included in cash totals. Unknown estimated values remain unknown, not zero. — Link positive and negative test evidence.
- [ ] BR-06 — New gift submissions enter Pending status. Only authorized reviewers may verify, reject or request correction. — Link positive and negative test evidence.
- [ ] BR-07 — A verified gift must retain its original record and revision history. An approved correction changes the effective reported value exactly once. — Link positive and negative test evidence.
- [ ] BR-08 — A retried submission with the same event-scoped idempotency key and payload must return the original result; a conflicting payload must be rejected. — Link positive and negative test evidence.
- [ ] BR-09 — Archived events are read-only by default; reopening requires an authorized, audited action. — Link positive and negative test evidence.
- [ ] BR-10 — Invitation references must be unguessable, revocable and limited to the intended invitation. — Link positive and negative test evidence.
- [ ] BR-11 — Reports must identify event, filters, generation time, currency and verification status. — Link positive and negative test evidence.
- [ ] BR-12 — Exports and attachments must enforce the same event-level access rules as the source records. — Link positive and negative test evidence.

## 7. Gate approvals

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

- [x] G0: Approved 2026-12-10 by Dim Sareach (`WG-S0-01`–`WG-S0-08`, `WG-S0-01-readiness.md`, `WG-S0-06-provider-compatibility.md`, `ADR-001`, `ADR-002`, `ADR-003`, §9.1).
- [x] G1: Approved 2026-12-11 by Dim Sareach (`WG-S2-01`–`WG-S2-11`, `D03`, `D04`, `verify-s2-01`–`verify-s2-10`, RabbitMQ audit outbox/inbox, and workspace CI checks).
- [x] G2 approved 2026-12-14 by Dim Sareach (Product and QA). See WG-S4-08 and supporting WG-S3-06/07 and WG-S4-07 results.
- [x] G3 approved 2026-12-18 by Dim Sareach for Product, Technical and QA. See WG-S7-08.
- [ ] G4: approval and evidence reference TBD.
- [ ] G5: approval and evidence reference TBD.
- [ ] G6: approval and evidence reference TBD.
- [ ] G7: approval and evidence reference TBD.

## 8. Production checklist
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

## 9. Decision and blocker register

Under `WG-S0-02` (2026-12-10), Dim Sareach is assigned across Product Owner, Technical Lead, QA & Security Reviewer, and Operations Owner at **20 hours/week** (solo developer, **no budget committed yet**). No launch date or hosting spend is committed. Separate one-time setup, monthly operating expenses and labor after `WG-S0-06`; verify actual provider quotations before purchase and establish cost alerts and ownership.

### 9.1 Approved baseline decisions (2026-12-10 — Dim Sareach)

| ID | Decision summary | Owner & affected tasks | Approved terms / G0 status |
|---|---|---|---|
| D01 | Approved Revision 3 of `WG-S0-01-readiness.md` (24-module map & routing); keep `AGENT.md` at repository root and synchronize baseline path/status references. | Dim Sareach · `WG-S0-01`, `WG-S0-02` | Complete. |
| D02 | Aligned all S0–S13 tracker headings, gates, and traceability with `Plan.md` §5 (`POST` alone carries `G7`). | Dim Sareach · `WG-S0-01`, `WG-S0-08` | Complete. |
| D03 | Platform-level analytics exclude private event data; scoped aggregates & cache keys tested by role. **Account registration:** admin/invite-only (no open public signup). | Dim Sareach · `WG-S2-02`, `WG-S2-05`, `WG-S8-05` | Approved (`WG-S0-07` / `G0`). |
| D04 | Opaque Auth.js `HttpOnly` BFF cookie + server-only token store (`ADR-002`); NestJS EdDSA JWKS; **10m access / 7d refresh TTLs**; serialized refresh + reuse family revocation; **0s** sensitive-action revocation. | Dim Sareach · `WG-S0-03`, `WG-S2-03` | Approved (`G0`). |
| D05 | One PostgreSQL 16+ cluster per environment with separate logical DBs per persistent service, split `NOCREATEDB` migrator vs DML-only runtime roles, and explicit `connection_limit` (`ADR-001`). | Dim Sareach · `WG-S0-04`, `WG-S0-06` | Approved (`G0`). |
| D06 | **RabbitMQ (AMQP 0-9-1)** durable topic broker (dot-delimited keys `gift.#`, DLX/DLQ) paired with PostgreSQL `OutboxEvent` / `InboxEvent` and version guards (`ADR-003`). | Dim Sareach · `WG-S0-05`, `WG-S7-05` | Approved (`G0`). |
| D07 | Retain active authorized collection session & assignment for S5 submission; close/drain/reconcile protocol with Gift write gate; default timezone **`Asia/Phnom_Penh`**; owner or delegated event admin reopen/cancel with audit reason. | Dim Sareach · `WG-S0-07`, `WG-S3-01`, `WG-S5-04`, `WG-S6-01` | Approved (`WG-S0-07` / `G0`). |
| D08 | Gift-owned atomic writes, exact decimal strings, one effective revision, prior value preserved until commit; **KHR 0 decimals (max `400,000,000 KHR`)**, **USD 2 decimals (max `100,000.00 USD`)**, **self-review denied**. | Dim Sareach · `WG-S0-07`, `WG-S5-02`, `WG-S6-04`, `WG-S7-02` | Approved (`WG-S0-07` / `G0`). |
| D09 | Event-scoped category linkage on `Gift` / `GiftRevision` and snapshot reporting dimensions at report generation. | Dim Sareach · `WG-S5-01`, `WG-S5-05`, `WG-S8-02` | Approved (`G0`). |
| D10 | Early file/mail adapter contracts + synthetic fixtures (`S2`/`S4`/`S8`, real providers by `G4`); guest `name` required with optional `phone`/`email`; CSV import **partial-success** (import valid rows, report invalid rows). | Dim Sareach · `WG-S0-07`, `WG-S2-02`, `WG-S4-04`, `WG-S8-03`, `WG-S10-03` | Approved (`WG-S0-07` / `G0`). |
| D11 | Retain **staff-only RSVP**; defer external guest self-service RSVP (`AT-11` deferred unless enabled later with scoped revocable tokens). | Dim Sareach · `WG-S0-07`, `WG-S9-03`, `WG-S9-05` | Approved (`WG-S0-07` / `G0`). |
| D12 | Fresh application authorization on each sensitive export download; **`7-day` export artifact expiry**; **`10 MB` max uploads (`JPEG`, `PNG`, `WEBP`, `PDF`)**; **`90-day`** notification logs; **`7-year`** financial/audit retention; max **`5`** email retries. | Dim Sareach · `WG-S0-07`, `WG-S8-03`, `WG-S10-01`, `WG-S10-02` | Approved (`WG-S0-07` / `G0`). |
| D13 | Provisional `G0` baseline (`WG-S0-06`): `<= 5,000` guests & `<= 20` concurrent staff/event; **`RPO 24h / RTO 4h`**; **`<= $105/mo`** provisional prod budget cap (no purchase yet); Resend Free `100/day` batching initially; Chrome/Safari/Edge/iOS+Android latest 2 versions. | Dim Sareach · `WG-S0-06`, `WG-S0-07`, `WG-S12-01` | Approved (`WG-S0-07` / `G0`). |
| D14 | Pre-deployment go/no-go release authorization (`WG-S13-04`) separated from post-deployment reconciliation and final `G6` acceptance (`WG-S13-07`). | Dim Sareach · `WG-S13-03`, `WG-S13-04`, `WG-S13-07` | Approved (`G0`). |
| D15 | Derive displayed acceptance labels (`Accepted`, `Declined`, `Maybe`, pending) from latest RSVP while persisting delivery attempts independently. | Dim Sareach · `WG-S9-01`, `WG-S9-02` | Approved (`G0`). |
| D16 | Track expected attendance (RSVP intent) and actual attendance (staff input/reconciliation) as separate fields/measures. | Dim Sareach · `WG-S4-01`, `WG-S8-02`, `WG-S9-02` | Approved (`G0`). |

### 9.2 Residual risks and non-G0 items

| ID / Item | Detail | Required before | Owner & affected tasks | Current status / mitigation |
|---|---|---|---|---|
| Governance note (`Plan.md` §3) | Single-person combined role coverage (`WG-S0-02`) lacks an independent second reviewer. | `G5` / `G6` | Dim Sareach · `WG-S0-02`, `WG-S11`, `WG-S13` | **Risk tracked** — seek independent financial/security review where practical before production gates. |
| Staging/prod procurement & load validation | Provisional `D13` budget (`<= $105/mo`) and `RPO 24h / RTO 4h` targets require real staging k6 & restore verification before launch (no spend committed yet). | `G5` (`S12`) | Dim Sareach · `WG-S12-01` | **Tracked** — validate under `S12` before any production spend. |
| Local toolchain notes | `git 2.56.1`, `node v26.15.0`, `pnpm 12.28.0`, and Docker Engine `29.10.1` verified; PowerShell execution policy blocks `pnpm.ps1` (use `pnpm.cmd` and `allowBuilds` in `pnpm-workspace.yaml`); `.git` initialized in `WG-S1-01`. | `WG-S1-01` | Dim Sareach · `WG-S1-01` | **Ready** for Sprint 1 initialization. |

Full Khmer/English localization remains future scope unless approved as a change; configurable language preferences stay in initial scope. Never interpret a draft recommendation as authorization to incur costs or deploy.

For each blocker record ID, affected task, owner, date raised, decision needed, mitigation and resolution evidence. Do not provision paid infrastructure or approve production launch from this document alone.

## 10. GitHub issue template and agent handoff

```markdown
## Task ID / title
## Sprint / priority / owner
## Requirement and design references
## Dependencies and decision IDs
## Scope and exclusions
## Implementation checklist
## Acceptance criteria
## Security / data ownership / migration impact
## Tests and actual results
## PR / commit / artifact links
## Reviewer / status / blockers
```

Before coding, read the five documents under Docs and the [root engineering guide](../AGENT.md). Inspect repository state, select a Ready task, confirm dependencies and decisions, make a bounded change, run relevant tests, report actual results, request review and update task status. Preserve service ownership, authorization, immutable financial history and CI gates.

## 11. Status and approval

Sprints 0 through 7 are accepted locally. G0 was approved on 2026-12-10, G1 on 2026-12-11 and G2 on 2026-12-14. G3 was approved on 2026-12-18. Gates `G4`–`G7` remain open.

Sprint 3 began after G1 approval. SareachGenZ merged WG-S3-01 at `2b11a1d` after [CI passed](https://github.com/SareachGenZ/MSGM/actions/runs/49144374214). The project owner accepted WG-S1-08 on 2026-12-14, closing Sprint 1 with all nine tasks Done.
