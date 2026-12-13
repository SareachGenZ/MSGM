# Wedding Gift Management System (WGMS)

## Complete Project Proposal & Development Foundation

**Document Version:** 1.0 — Baseline scope approved (WG-S0-01, 2026-12-10)  
**Document Status:** Baseline scope approved; Sprint 0 spikes and Gate G0 pending  
**Repository Path:** `Docs/PROJECT_PROPOSAL.md`

**Project Name:** Wedding Gift Management System (WGMS)
**Project Type:** Web-Based Management System
**Architecture:** Microservices Architecture
**Development Methodology:** Agile SDLC
**Development Goal:** Secure, Scalable, Maintainable, and Production-Ready Application

---

# Executive Summary

WGMS proposes a private, authenticated web application for managing wedding events, guests, invitations, gift collection, verification, and reporting. It replaces fragmented manual records with a controlled, auditable workflow and supports Cambodian Riel (KHR) and US Dollar (USD). The proposed solution uses a Next.js frontend and independently deployable NestJS services backed by PostgreSQL. Delivery will proceed incrementally through Agile SDLC, with security and financial integrity treated as release requirements rather than optional enhancements.

Approval of this proposal authorizes detailed requirements and architecture planning; it does not certify that the application has already been implemented or tested. Budget, staffing, schedule, workload targets and retention periods remain subject to stakeholder approval. Sections 21–28 contain proposed implementation refinements for review and are not claims of existing functionality.

---

# 1. Project Overview

## 1.1 Project Introduction

The Wedding Gift Management System (WGMS) is a modern web-based application designed to help wedding organizers, couples, and authorized staff efficiently manage wedding events, guest information, invitations, gift contributions, and financial records.

Traditional wedding gift management often relies on handwritten notebooks, spreadsheets, and manual calculations. These approaches can lead to inaccurate records, duplicated information, lost records, and difficulties tracking gifts received from guests.

WGMS aims to digitize and simplify the entire wedding gift management process through a centralized, secure, and user-friendly platform.

The system will provide tools for creating and managing wedding events, registering guests, recording received gifts, tracking cash and physical contributions, generating reports, and monitoring gift collection activities.

The application will follow a microservices architecture to support independent service development, deployment, maintenance, and future scalability.

## 1.2 Project Vision

To build a reliable, secure, and professional Wedding Gift Management System that simplifies wedding gift administration, improves record accuracy, and provides a centralized platform for managing wedding-related gift information.

## 1.3 Main Objectives

- Digitize traditional wedding gift management processes.
- Provide centralized wedding event management.
- Manage guest information and invitations.
- Record and track cash gifts and physical gifts.
- Provide accurate financial summaries and gift reports.
- Reduce manual errors and duplicated records.
- Implement role-based access control (RBAC).
- Protect confidential wedding and guest information.
- Provide a responsive and intuitive user interface.
- Support multiple wedding events and authorized users.
- Build a scalable microservices-based architecture.
- Prepare the application for real-world production deployment.

---

# 2. Project Scope

## 2.1 Included Features

The system will include the following major modules:

1. Authentication and Authorization
2. User Management
3. Role and Permission Management
4. Dashboard and Analytics
5. Wedding Event Management
6. Wedding Information Management
7. Guest Management
8. Guest Group and Category Management
9. Invitation Management
10. Invitation Response Management (RSVP)
11. Gift Management
12. Cash Gift Management
13. Physical Gift Management
14. Gift Collection Management
15. Gift Verification and Confirmation
16. Gift Transaction History
17. Financial Summary and Reporting
18. Export and Document Generation
19. Notification Management
20. Audit Logs and Activity Tracking
21. System Settings
22. File and Image Management
23. Security and Access Management
24. System Monitoring and Error Tracking

## 2.2 Excluded Features

The initial version will not include:

- Public marketing landing page.
- Public blog or article management.
- Social networking features.
- Online wedding marketplace.
- Public gift-selling functionality.
- Complex payment gateway integration.
- Cryptocurrency payments.
- Unnecessary third-party integrations.
- Features unrelated to wedding event and gift management.

The application will start with an authenticated application interface rather than a public landing page.

---

# 3. Target Users

The system will support different types of users with different responsibilities.

## 3.1 Super Administrator

Responsible for managing the overall application.

Responsibilities:

- Manage all users.
- Manage roles and permissions.
- Monitor all system activities.
- Configure system settings.
- Manage platform-level security.
- View system-wide analytics.
- Manage service configurations.
- Review audit logs.

## 3.2 Wedding Owner / Couple

Responsible for managing their own wedding events.

Responsibilities:

- Create and manage wedding events.
- Manage wedding information.
- Manage guest lists.
- Organize guest categories.
- Manage invitations.
- View gift collection records.
- Review cash and physical gifts.
- View financial summaries.
- Generate wedding reports.
- Manage authorized wedding staff.

## 3.3 Wedding Administrator

Responsible for assisting the couple in managing wedding activities.

Responsibilities:

- Manage assigned wedding events.
- Register and update guests.
- Manage invitations.
- Record received gifts.
- Verify gift records.
- Monitor gift collection.
- Generate authorized reports.

## 3.4 Gift Collection Staff

Responsible for recording gifts during wedding activities.

Responsibilities:

- Search and identify guests.
- Register new guests when permitted.
- Record cash gifts.
- Record physical gifts.
- Update collection status.
- Submit gift records for verification.
- View assigned collection activities.

## 3.5 Viewer / Auditor

Responsible for reviewing information without modifying records.

Responsibilities:

- View assigned wedding information.
- Review guest records.
- View gift summaries.
- Review reports.
- View permitted activity history.

---

# 4. Core Functional Modules

## 4.1 Authentication and Authorization

Provide a secure authentication system.

Features:

- User registration where enabled.
- User login and logout.
- Email verification.
- Forgot password.
- Password reset.
- Secure session management.
- JWT-based API authentication.
- Auth.js integration.
- Role-Based Access Control (RBAC).
- Permission-based authorization.
- Account activation and deactivation.
- Session expiration.
- Session revocation.
- Login activity tracking.
- Rate limiting for authentication endpoints.

Security requirements:

- Password hashing using Argon2id or an appropriately configured password hashing algorithm.
- Secure HTTP-only cookies for browser authentication.
- CSRF protection where applicable.
- JWT validation and expiration.
- Refresh token rotation and revocation if refresh tokens are used.
- Brute-force protection.
- Secure password reset tokens.

## 4.2 User Management

Manage users who have permission to access the system.

Features:

- Create users.
- Update user information.
- View user profiles.
- Activate and deactivate accounts.
- Assign roles.
- Assign permissions.
- Assign users to wedding events.
- View user activity.
- Manage account status.

## 4.3 Dashboard and Analytics

Provide a centralized dashboard with important operational information.

Dashboard widgets:

- Total wedding events.
- Upcoming wedding events.
- Total registered guests.
- Confirmed guests.
- Pending RSVPs.
- Total cash gifts.
- Total physical gifts.
- Total gift records.
- Gifts awaiting verification.
- Recent activities.
- Recent gift collections.
- Gift collection trends.
- Event performance summaries.

Dashboard information must respect user roles and event-level permissions.

## 4.4 Wedding Event Management

Allow authorized users to create and manage wedding events.

Features:

- Create wedding events.
- Update event information.
- View event details.
- Archive completed events.
- Manage event status.
- Set wedding date and time.
- Configure event location.
- Manage event descriptions.
- Upload wedding images.
- Manage event-specific settings.
- Assign administrators and staff.
- View event activity history.

Suggested event statuses:

- Draft
- Upcoming
- Active
- Completed
- Archived
- Cancelled

The system should support multiple wedding events under authorized ownership.

## 4.5 Wedding Information Management

Manage important wedding details.

Information:

- Couple names.
- Wedding title.
- Wedding date.
- Wedding time.
- Venue information.
- Wedding location.
- Contact information.
- Wedding description.
- Cover image.
- Additional wedding images.

## 4.6 Guest Management

Manage wedding guests in a centralized system.

Features:

- Register guests.
- Update guest information.
- View guest profiles.
- Search guests.
- Filter guests.
- Categorize guests.
- Import guest information using CSV.
- Export guest information.
- Manage guest relationships.
- Track guest attendance.
- View guest gift history.
- Detect possible duplicate guest records.
- Archive guest records.

Guest information:

- Guest name.
- Phone number.
- Email address (optional).
- Address (optional).
- Guest category.
- Relationship to the couple.
- Number of accompanying guests.
- Notes.
- Guest status.

Guest categories:

- Family
- Relatives
- Friends
- Colleagues
- Business Partners
- Other

## 4.7 Guest Group and Category Management

Allow users to organize guests into different groups.

Features:

- Create guest groups.
- Update group information.
- Assign guests to groups.
- Remove guests from groups.
- Search groups.
- Filter guests by group.
- Generate group-based summaries.

## 4.8 Invitation Management

Manage wedding invitations and their statuses.

Features:

- Create invitations.
- Assign invitations to guests.
- Generate unique invitation references.
- Generate QR codes.
- Track invitation status.
- Send invitations through supported communication channels.
- Record invitation delivery status.
- Resend invitations.
- Cancel invitations.

Invitation statuses:

- Draft
- Sent
- Delivered
- Viewed (when supported)
- Accepted
- Declined
- Cancelled

## 4.9 RSVP Management

Track guest responses to wedding invitations.

Features:

- Accept invitation.
- Decline invitation.
- Update attendance response.
- Record number of accompanying guests.
- Record special notes.
- Track pending responses.
- Generate RSVP reports.

RSVP statuses:

- Pending
- Attending
- Not Attending
- Maybe

## 4.10 Gift Management

The central module of the application.

Manage gifts received from wedding guests.

Features:

- Record new gifts.
- Search gift records.
- Update permitted gift information.
- View gift details.
- Assign gifts to guests.
- Link gifts to wedding events.
- Categorize gifts.
- Record collection information.
- Verify gift records.
- Track gift statuses.
- View gift history.
- Prevent accidental duplicate submissions.

Gift categories:

- Cash
- Physical Gift
- Other

Each gift record should include:

- Gift reference number.
- Wedding event.
- Guest.
- Gift category.
- Gift description.
- Gift value when applicable.
- Collection date.
- Collection staff.
- Verification status.
- Notes.
- Attachments where appropriate.

## 4.11 Cash Gift Management

Manage cash contributions received during wedding events.

Features:

- Record cash gifts.
- Select guest information.
- Select currency.
- Enter gift amount.
- Record collection date.
- Record collection staff.
- Add notes.
- Verify cash records.
- View cash gift history.
- Calculate total verified cash gifts.
- Generate cash gift reports.

Currency requirements:

- Support configurable currencies.
- Support Cambodian Riel (KHR).
- Support US Dollar (USD).
- Store monetary amounts using exact decimal representations.
- Never use floating-point arithmetic for financial calculations.

Important:
The system is initially a gift-recording and management platform, not a banking or payment-processing application.

## 4.12 Physical Gift Management

Manage non-cash gifts.

Features:

- Register physical gifts.
- Record gift descriptions.
- Record gift categories.
- Upload gift images.
- Record estimated value when known.
- Assign gifts to guests.
- Track collection information.
- Update gift status.
- View physical gift history.

Examples:

- Household appliances.
- Furniture.
- Decorations.
- Kitchen equipment.
- Personal gifts.
- Other wedding presents.

## 4.13 Gift Collection Management

Support staff who collect and record gifts during wedding activities.

Features:

- Assign collection staff.
- Create collection sessions.
- Record collected gifts.
- Search guests quickly.
- Track submitted records.
- Track pending verification.
- Review collection summaries.
- Monitor staff collection activities.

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

## 4.14 Gift Verification and Confirmation

Provide a controlled verification process to maintain accurate gift records.

Verification statuses:

- Pending
- Verified
- Rejected
- Requires Correction

Features:

- Review submitted gift records.
- Confirm gift information.
- Reject incorrect records.
- Add verification notes.
- Track verification users.
- Track verification timestamps.
- Maintain verification history.

Verified records should not be silently modified or deleted.

Any correction to an approved record must create an auditable history.

## 4.15 Gift Transaction History

Provide a complete history of gift-related activities.

Features:

- View gift creation history.
- View gift updates.
- View verification history.
- View rejection history.
- View correction history.
- Filter by event.
- Filter by guest.
- Filter by staff.
- Filter by date.
- Export authorized history.

## 4.16 Financial Summary and Reporting

Provide useful reports for wedding owners and authorized administrators.

Reports:

- Total cash gifts.
- Cash gifts by currency.
- Total verified gift records.
- Physical gift summaries.
- Gift totals by guest category.
- Gift totals by collection staff.
- Gift collection by date.
- Pending verification reports.
- Rejected gift reports.
- Guest contribution summaries.
- Event-based financial summaries.

Report features:

- Date filtering.
- Event filtering.
- Category filtering.
- Search and pagination.
- CSV export.
- Excel export.
- PDF generation.
- Print-friendly reports.

Financial reporting must clearly distinguish verified, pending, and rejected records.

## 4.17 Notification Management

Provide system notifications for important activities.

Examples:

- New user invitation.
- New wedding event.
- Invitation delivery.
- RSVP response.
- New gift submission.
- Gift verification.
- Gift rejection.
- Password reset.
- Security alerts.

Notification channels:

- In-app notifications.
- Email notifications through Resend.

## 4.18 Audit Logs and Activity Tracking

Record important user and system activities.

Track:

- Authentication activities.
- User creation.
- Role changes.
- Permission changes.
- Wedding event changes.
- Guest record changes.
- Gift submissions.
- Gift verification.
- Gift corrections.
- Report exports.
- Security-related activities.

Audit records should contain:

- Actor.
- Action.
- Resource type.
- Resource identifier.
- Timestamp.
- Relevant change information.
- Request correlation identifier.

Sensitive information, passwords, authentication tokens, and secret values must never be written to audit logs.

## 4.19 System Settings

Provide centralized application configuration.

Features:

- Application settings.
- User preferences.
- Currency configuration.
- Date and time configuration.
- Language configuration.
- Notification settings.
- Email settings.
- Security settings.
- File upload settings.
- Event-specific settings.

## 4.20 File and Image Management

Use Google Cloud Storage for file storage.

Features:

- Upload wedding images.
- Upload guest-related documents where permitted.
- Upload gift images.
- Upload report attachments where necessary.
- Manage file metadata.
- Delete authorized files.
- Validate file types.
- Validate file sizes.
- Generate signed URLs.
- Restrict access to private files.

---

# 5. Microservices Architecture

The application must follow a modular microservices architecture.

The frontend and backend must be separated.

## 5.1 Proposed Architecture

Frontend:

- Next.js
- TypeScript
- Tailwind CSS
- shadcn/ui

Backend:

- NestJS
- TypeScript
- Prisma ORM

Database:

- PostgreSQL

Architecture components:

1. API Gateway
2. Authentication Service
3. User and Authorization Service
4. Wedding Event Service
5. Guest Management Service
6. Invitation and RSVP Service
7. Gift Management Service
8. Gift Collection and Verification Service
9. Reporting Service
10. Notification Service
11. File Management Service
12. Audit Log Service

## 5.2 Service Responsibilities

### API Gateway

Responsibilities:

- Receive frontend API requests.
- Route requests to the correct services.
- Validate incoming requests.
- Apply rate limits.
- Add request correlation IDs.
- Handle common API concerns.

### Authentication Service

Responsibilities:

- Authenticate users.
- Validate credentials.
- Manage authentication-related operations.
- Issue and validate API access tokens.
- Handle refresh token rotation if implemented.
- Manage session revocation.
- Handle password reset.

### User and Authorization Service

Responsibilities:

- User profiles.
- Roles.
- Permissions.
- User assignments.
- Account status.
- Access control.

### Wedding Event Service

Responsibilities:

- Wedding events.
- Wedding details.
- Event settings.
- Event assignments.
- Event lifecycle.

### Guest Management Service

Responsibilities:

- Guest profiles.
- Guest categories.
- Guest groups.
- Guest imports and exports.
- Guest search.

### Invitation and RSVP Service

Responsibilities:

- Invitations.
- QR code references.
- Invitation delivery records.
- RSVP responses.
- Attendance summaries.

### Gift Management Service

Responsibilities:

- Gift records.
- Cash gifts.
- Physical gifts.
- Gift categories.
- Gift information.
- Gift history.

### Gift Collection and Verification Service

Responsibilities:

- Collection sessions.
- Collection staff assignments.
- Gift submission workflow.
- Gift verification.
- Gift correction workflow.

### Reporting Service

Responsibilities:

- Financial summaries.
- Gift reports.
- Guest reports.
- Event reports.
- Export generation.

### Notification Service

Responsibilities:

- Email notifications.
- In-app notifications.
- Notification preferences.
- Delivery status.
- Retry failed notifications.

### File Management Service

Responsibilities:

- Google Cloud Storage integration.
- File uploads.
- File metadata.
- Signed URLs.
- File access authorization.

### Audit Log Service

Responsibilities:

- Record system activities.
- Maintain audit history.
- Support audit searches.
- Provide authorized audit reporting.

## 5.3 Microservice Communication

Use:

- REST API for synchronous communication.
- Internal service-to-service authentication.
- Event-driven communication for asynchronous workflows.
- Transactional outbox pattern for reliable event publishing.
- Idempotency keys for retryable operations.

Possible domain events:

- UserCreated
- WeddingEventCreated
- GuestCreated
- InvitationSent
- RSVPSubmitted
- GiftSubmitted
- GiftVerified
- GiftRejected
- GiftCorrected
- ReportGenerated

Use an asynchronous message broker when required by the implementation scale. Redis can be introduced for caching and lightweight background processing where appropriate, but it should not become the permanent source of truth for business transactions.

## 5.4 Database Architecture

Use PostgreSQL with Prisma ORM.

Each microservice should own its data and database schema.

Recommended approach:

- Logical database separation by service.
- Independent Prisma schemas or service-specific data access layers.
- Explicit ownership of business data.
- No direct cross-service database access.
- REST APIs or events for inter-service data exchange.
- Database migrations managed independently.

Do not create a shared database layer that allows every service to modify every other service's data.

The exact number of database tables should be determined during detailed database design based on actual requirements. Do not impose an arbitrary table count.

---

# 6. Technology Stack

## 6.1 Development and Code Management

| Category                | Technology         |
| ----------------------- | ------------------ |
| AI Coding Environment   | Google Antigravity |
| Code Repository         | GitHub             |
| Version Control         | Git                |
| Development Methodology | Agile SDLC         |

## 6.2 Frontend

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

## 6.3 Backend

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

## 6.4 Database and Storage

| Category      | Technology           |
| ------------- | -------------------- |
| Main Database | PostgreSQL           |
| ORM           | Prisma               |
| File Storage  | Google Cloud Storage |
| Cache         | Redis, when required |

## 6.5 Authentication and Security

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

## 6.6 Hosting and Infrastructure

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

# 7. Authentication Architecture

Auth.js and NestJS must have clearly defined responsibilities.

Recommended architecture:

1. Next.js uses Auth.js to manage browser authentication and user sessions.
2. The authentication flow communicates with the backend authentication service.
3. NestJS validates API access tokens and user permissions.
4. Short-lived access tokens are used for API authorization.
5. Refresh tokens, if implemented, are rotated and securely revoked.
6. The frontend never exposes private authentication secrets.
7. Backend services independently enforce authorization.

The frontend must never be trusted as the only authorization layer.

All protected API operations must validate the authenticated identity, role, permissions, and wedding-event ownership or assignment.

---

# 8. Security Requirements

Security is a core requirement, not a feature to add at the end.

## 8.1 Application Security

- Apply OWASP security best practices.
- Validate all incoming data.
- Sanitize user-controlled content where necessary.
- Use secure HTTP headers.
- Apply CORS restrictions.
- Protect against SQL injection.
- Protect against XSS.
- Protect against CSRF where applicable.
- Apply API rate limiting.
- Use secure session management.
- Prevent unauthorized access.
- Enforce least-privilege permissions.

## 8.2 Data Security

- Use HTTPS for all external connections.
- Encrypt sensitive data at rest where appropriate.
- Protect database credentials.
- Secure backup storage.
- Restrict database access.
- Protect private file storage.
- Use signed URLs with short expiration periods.
- Avoid exposing sensitive information through API responses.

## 8.3 Authorization Security

Implement RBAC with resource-level authorization.

Examples:

- Super Admin can manage platform-level resources.
- Wedding Owners can manage their own wedding events.
- Wedding Administrators can access assigned events.
- Collection Staff can access permitted collection operations.
- Viewers can only access authorized read operations.

Never rely exclusively on role names. Verify resource ownership and permissions on every protected request.

## 8.4 Financial Data Integrity

- Use decimal-safe monetary representations.
- Preserve original gift records.
- Track every financial correction.
- Separate pending and verified amounts.
- Prevent unauthorized deletion.
- Use database transactions for related financial operations.
- Apply idempotency to prevent duplicate submissions.
- Record verification and correction history.

## 8.5 Backup and Recovery

- Configure automated PostgreSQL backups.
- Define recovery objectives.
- Test backup restoration.
- Monitor database health.
- Document disaster recovery procedures.
- Maintain a retention policy for backups.

---

# 9. UI/UX Design Requirements

The system should have a professional, modern, clean, and responsive dashboard interface.

Design direction:

- Modern SaaS dashboard.
- Elegant wedding-inspired visual identity.
- Minimal and professional layout.
- Clean typography.
- Consistent spacing.
- Clear navigation.
- Accessible colors.
- Responsive components.
- Light and dark themes.

Suggested design palette:

- Primary: Deep Rose / Burgundy.
- Secondary: Warm Champagne.
- Accent: Soft Gold.
- Background: Warm White.
- Text: Charcoal.
- Success: Green.
- Warning: Amber.
- Danger: Red.

## 9.1 Application Layout

Main layout:

- Sidebar navigation.
- Top navigation bar.
- Breadcrumb navigation.
- Page title and actions.
- Main content area.
- Notifications.
- User profile menu.

## 9.2 Main Navigation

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

## 9.3 Main Pages

### Dashboard

- Summary cards.
- Event statistics.
- Gift collection charts.
- Recent activities.
- Pending tasks.

### Wedding Events

- Event listing.
- Create event.
- Edit event.
- Event details.
- Event overview.

### Guests

- Guest listing.
- Add guest.
- Edit guest.
- Guest details.
- Guest gift history.
- Import and export.

### Invitations

- Invitation listing.
- Create invitation.
- Invitation details.
- Invitation status.
- RSVP information.

### Gifts

- Gift listing.
- Add cash gift.
- Add physical gift.
- Gift details.
- Gift history.

### Gift Collection

- Collection overview.
- Collection sessions.
- Staff assignments.
- Gift submission.

### Verification

- Pending verification.
- Gift details.
- Approve or reject.
- Correction history.

### Reports

- Financial summary.
- Cash gift reports.
- Physical gift reports.
- Guest reports.
- Event reports.
- Export tools.

### Administration

- User management.
- Role management.
- Permission management.
- Audit logs.
- System settings.

There must be no public marketing landing page.

---

# 10. Suggested Project Structure

Use a monorepo approach to manage the frontend, backend, and shared packages.

Recommended structure:

```
wedding-gift-management/
│
├── apps/
│   ├── web/
│   │   ├── src/
│   │   │   ├── app/
│   │   │   ├── components/
│   │   │   ├── features/
│   │   │   ├── hooks/
│   │   │   ├── lib/
│   │   │   ├── services/
│   │   │   ├── types/
│   │   │   └── middleware.ts
│   │   └── package.json
│   │
│   └── api/
│       ├── src/
│       │   ├── gateway/
│       │   ├── services/
│       │   │   ├── auth/
│       │   │   ├── users/
│       │   │   ├── weddings/
│       │   │   ├── guests/
│       │   │   ├── invitations/
│       │   │   ├── gifts/
│       │   │   ├── collections/
│       │   │   ├── reports/
│       │   │   ├── notifications/
│       │   │   ├── files/
│       │   │   └── audit/
│       │   └── common/
│       └── package.json
│
├── packages/
│   ├── shared-types/
│   ├── validation/
│   ├── api-client/
│   ├── ui/
│   ├── eslint-config/
│   └── typescript-config/
│
├── infrastructure/
│   ├── docker/
│   ├── deployment/
│   ├── database/
│   └── monitoring/
│
├── Docs/
│   ├── PROJECT_PROPOSAL.md
│   ├── PRD.md
│   ├── Design.md
│   ├── Plan.md
│   ├── Task.md
│   ├── WG-S0-01-readiness.md
│   └── architecture/
│
├── .github/
│   └── workflows/
│
├── AGENT.md
├── .env.example
├── .gitignore
├── package.json
├── pnpm-workspace.yaml
└── README.md
```

This is a logical starting structure. If services require independent deployment, give each independently deployed service its own application entry point, configuration, deployment definition, and Prisma data ownership.

Recommended package manager: pnpm.

---

# 11. Agile SDLC Development Methodology

Use Agile SDLC with iterative development.

Development should be organized into manageable sprints.

## Phase 1: Project Initiation and Requirements

Tasks:

- Define project vision.
- Identify stakeholders.
- Identify user roles.
- Define business requirements.
- Define functional requirements.
- Define non-functional requirements.
- Define project scope.
- Identify project risks.
- Prepare the project proposal.
- Prepare PRD.

Deliverables:

- PROJECT_PROPOSAL.md
- PRD.md
- Initial product backlog.

## Phase 2: System Analysis and Architecture

Tasks:

- Analyze requirements.
- Design microservices architecture.
- Define service responsibilities.
- Design database ownership.
- Define API contracts.
- Design authentication architecture.
- Design authorization architecture.
- Define security standards.
- Design system workflows.

Deliverables:

- Design.md
- Architecture diagrams.
- Database design.
- API specifications.

## Phase 3: UI/UX Design

Tasks:

- Define design system.
- Design application layout.
- Design dashboard.
- Design management pages.
- Design forms.
- Design tables.
- Design responsive layouts.
- Define reusable components.

Deliverables:

- UI/UX specifications.
- Component design system.
- Page wireframes.

## Phase 4: Development Environment Setup

Tasks:

- Create GitHub repository.
- Configure Google Antigravity.
- Initialize monorepo.
- Configure Next.js.
- Configure NestJS.
- Configure TypeScript.
- Configure Tailwind CSS.
- Install shadcn/ui.
- Configure PostgreSQL.
- Configure Prisma.
- Configure environment variables.
- Configure Docker for local development.
- Configure CI/CD foundations.

Deliverables:

- Working development environment.
- Repository structure.
- Initial CI pipeline.

## Phase 5: Core Backend Development

Tasks:

- Implement API Gateway.
- Implement authentication.
- Implement user management.
- Implement RBAC.
- Implement wedding event management.
- Implement guest management.
- Implement invitation management.
- Implement gift management.
- Implement collection and verification.
- Implement reports.
- Implement notifications.
- Implement audit logging.

Deliverables:

- Functional backend services.
- API documentation.
- Database migrations.

## Phase 6: Frontend Development

Tasks:

- Implement authentication pages.
- Implement application layout.
- Implement dashboard.
- Implement wedding event pages.
- Implement guest pages.
- Implement invitation pages.
- Implement gift pages.
- Implement collection pages.
- Implement verification pages.
- Implement reporting pages.
- Implement administration pages.
- Integrate backend APIs.

Deliverables:

- Functional responsive frontend.
- Integrated application workflows.

## Phase 7: Integration and Testing

Tasks:

- Unit testing.
- Integration testing.
- API testing.
- End-to-end testing.
- Authentication testing.
- Authorization testing.
- Financial calculation testing.
- File upload testing.
- Security testing.
- Performance testing.
- Cross-browser testing.

Deliverables:

- Test reports.
- Fixed defects.
- Release candidate.

## Phase 8: Production Deployment

Tasks:

- Configure Vercel.
- Configure Railway.
- Configure Cloudflare.
- Configure PostgreSQL production environment.
- Configure Google Cloud Storage.
- Configure Resend.
- Configure Sentry.
- Configure Umami.
- Configure production secrets.
- Configure database backups.
- Configure domain and DNS.
- Configure HTTPS.
- Execute production smoke tests.

Deliverables:

- Production deployment.
- Monitoring.
- Backup and recovery configuration.
- Deployment documentation.

## Phase 9: Maintenance and Continuous Improvement

Tasks:

- Monitor application health.
- Fix production bugs.
- Review security vulnerabilities.
- Optimize performance.
- Improve user experience.
- Maintain dependencies.
- Deliver new features through future sprints.

Deliverables:

- Maintenance releases.
- Updated documentation.
- Continuous improvements.

---

# 12. Testing Strategy

Implement a comprehensive testing strategy.

## Unit Testing

Test:

- Business logic.
- Service methods.
- Validation.
- Financial calculations.
- Permission logic.

## Integration Testing

Test:

- Database operations.
- Service communication.
- Authentication.
- API integration.
- Event publishing.
- File storage integration.

## End-to-End Testing

Test complete workflows:

- User login.
- Create wedding event.
- Register guest.
- Create invitation.
- Submit RSVP.
- Record cash gift.
- Record physical gift.
- Verify gift.
- Generate report.

## Security Testing

Test:

- Unauthorized access.
- Role escalation.
- Cross-event data access.
- JWT validation.
- Session expiration.
- Rate limiting.
- Injection vulnerabilities.
- File upload security.
- Sensitive data exposure.

## Performance Testing

Test:

- API response time.
- Database query performance.
- Concurrent users.
- Gift submission workloads.
- Report generation.
- File upload performance.

Suggested tools:

- Jest.
- Supertest.
- Playwright.
- Postman.
- OWASP ZAP.
- k6.

---

# 13. Production Deployment Architecture

## Frontend: Vercel

Deploy the Next.js application.

Requirements:

- Production and preview environments.
- Environment variable management.
- Secure deployment settings.
- Build validation.
- Deployment monitoring.

## Backend: Railway

Deploy NestJS backend services.

Requirements:

- Independent service deployments where required.
- Production environment variables.
- Database connectivity.
- Health checks.
- Restart policies.
- Resource monitoring.
- Secure internal communication.

## Database: PostgreSQL

Requirements:

- Production database.
- Automated backups.
- Connection pooling.
- Migration management.
- Restricted network access.
- Recovery procedures.

## Domain and DNS: Cloudflare

Requirements:

- Custom domain.
- DNS configuration.
- HTTPS.
- TLS settings.
- Appropriate WAF and rate-limiting policies.
- DNS protection.

## Email: Resend

Requirements:

- Verified sending domain.
- Email templates.
- Invitation notifications.
- Password reset emails.
- Account notifications.
- Delivery monitoring.

## File Storage: Google Cloud Storage

Requirements:

- Private buckets.
- IAM-based access control.
- Signed URLs.
- File validation.
- Object lifecycle policies.
- Storage monitoring.

## Error Monitoring: Sentry

Requirements:

- Frontend error tracking.
- Backend error tracking.
- Performance monitoring.
- Release tracking.
- Error alerts.

## Analytics: Umami

Requirements:

- Privacy-conscious analytics.
- Application usage tracking.
- Page and feature usage.
- Configured privacy settings.
- No collection of sensitive guest or gift information.

---

# 14. Non-Functional Requirements

## Performance

- Optimize API response times.
- Use pagination for large datasets.
- Optimize database queries.
- Implement caching where appropriate.
- Optimize frontend assets.
- Use background jobs for heavy operations.

## Scalability

- Independently deploy backend services.
- Support horizontal scaling where hosting permits.
- Avoid unnecessary service coupling.
- Use asynchronous processing for suitable workloads.

## Reliability

- Implement health checks.
- Handle service failures gracefully.
- Use retry policies.
- Implement idempotent operations.
- Monitor critical workflows.

## Maintainability

- Use modular code.
- Follow consistent naming conventions.
- Apply clean architecture principles.
- Document APIs.
- Maintain automated tests.
- Review code before merging.

## Accessibility

- Follow WCAG 2.2 AA as the target.
- Support keyboard navigation.
- Use accessible form labels.
- Provide clear validation messages.
- Maintain appropriate color contrast.

## Compatibility

- Support modern desktop browsers.
- Support tablets.
- Support mobile devices.
- Provide responsive interfaces.

---

# 15. Development Standards

All development must follow these standards:

1. Use TypeScript throughout the frontend and backend.
2. Enable strict TypeScript configuration.
3. Follow consistent coding conventions.
4. Use reusable components.
5. Follow separation of concerns.
6. Implement server-side validation.
7. Use Prisma migrations.
8. Never commit secrets to GitHub.
9. Maintain `.env.example`.
10. Document important API endpoints.
11. Write tests for critical business logic.
12. Use Git branches and pull requests.
13. Review changes before merging.
14. Use semantic versioning where appropriate.
15. Maintain production and development environment separation.
16. Implement centralized logging and error handling.
17. Avoid duplicated business logic.
18. Enforce service-level data ownership.
19. Avoid hardcoded roles and permissions.
20. Never bypass authorization checks for convenience.

---

# 16. GitHub Workflow

Recommended branch strategy:

- main: Production-ready code.
- develop: Integration branch.
- feature/\*: New features.
- fix/\*: Bug fixes.
- hotfix/\*: Critical production fixes.
- release/\*: Release preparation.

Commit message convention:

- feat: New functionality.
- fix: Bug fixes.
- docs: Documentation.
- refactor: Code improvements.
- test: Testing changes.
- security: Security improvements.
- chore: Maintenance.

Use GitHub Pull Requests with:

- Code review.
- Automated tests.
- Build validation.
- Lint validation.
- Security checks.
- Approval before merging.

---

# 17. Key Business Workflows

## Workflow A: Wedding Event Creation

1. Wedding Owner logs in.
2. Opens Wedding Events.
3. Creates a wedding event.
4. Enters wedding information.
5. Configures event settings.
6. Saves the event.
7. Assigns administrators and staff.
8. Event becomes available to authorized users.

## Workflow B: Guest Registration and Invitation

1. Administrator opens Guest Management.
2. Registers a guest.
3. Assigns a guest category.
4. Creates an invitation.
5. Generates a unique invitation reference.
6. Sends the invitation.
7. Tracks invitation status.
8. Records the guest's RSVP.

## Workflow C: Cash Gift Collection

1. Collection Staff logs in.
2. Selects an assigned wedding event.
3. Searches for a guest.
4. Selects Cash Gift.
5. Enters the amount and currency.
6. Submits the gift record.
7. Authorized administrator reviews the record.
8. Administrator verifies or rejects it.
9. Verified gift appears in the financial summary.

## Workflow D: Physical Gift Collection

1. Staff searches for a guest.
2. Selects Physical Gift.
3. Enters gift description.
4. Uploads an image if needed.
5. Submits the record.
6. Administrator verifies the information.
7. The record appears in physical gift reports.

## Workflow E: Gift Correction

1. Authorized user identifies an incorrect gift record.
2. Requests a correction.
3. Provides a correction reason.
4. Authorized reviewer approves the correction.
5. System records the previous and updated values.
6. Audit history is preserved.
7. Reports reflect the corrected verified record.

## Workflow F: Final Wedding Report

1. Wedding Owner opens Reports.
2. Selects a wedding event.
3. Selects a reporting period.
4. Reviews verified cash gifts.
5. Reviews physical gifts.
6. Reviews pending and rejected records.
7. Generates the final report.
8. Exports PDF, CSV, or Excel.

---

# 18. Project Success Criteria

The project will be considered successfully delivered when:

- Users can authenticate securely.
- RBAC and permission-based authorization work correctly.
- Multiple wedding events can be managed.
- Guest records can be managed efficiently.
- Invitations and RSVPs work correctly.
- Cash and physical gifts can be recorded.
- Gift verification works correctly.
- Financial calculations are accurate.
- Gift history is auditable.
- Reports can be generated and exported.
- Unauthorized users cannot access restricted data.
- Files are securely stored.
- Email notifications work.
- Monitoring is operational.
- Automated backups are configured and tested.
- Production deployment is operational.
- Critical workflows pass automated tests.
- Technical documentation is complete.

---

# 19. Important Future Enhancements

Possible future features:

- Multi-language support (Khmer and English).
- Advanced QR code guest check-in.
- Wedding seating management.
- Advanced invitation customization.
- WhatsApp or Telegram notifications.
- Advanced financial dashboards.
- More detailed guest analytics.
- Offline collection support with secure synchronization.
- Multi-organization support.
- Advanced event management integrations.

These features should be prioritized based on actual user requirements rather than automatically included in the first release.

---

# 20. Final Development Principles

The development team must follow these principles:

1. Security first.
2. Microservices with clear responsibilities.
3. Agile and iterative development.
4. Production-quality code.
5. Strong data integrity.
6. Strict authorization.
7. Maintainable architecture.
8. Responsive UI/UX.
9. Automated testing.
10. Reliable deployment.
11. Complete documentation.
12. Continuous monitoring.

**Final Project Goal:**

Build a complete, secure, scalable, and production-ready Wedding Gift Management System that modernizes wedding gift administration through a professional web application powered by Next.js, NestJS, TypeScript, PostgreSQL, Prisma, and a microservices architecture.

The application must be developed incrementally using Agile SDLC, with clear documentation, secure development practices, automated testing, and reliable production deployment.


---

# 21. Business Rules and Data Integrity

The following rules are proposed for approval and subsequent elaboration in PRD.md.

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

## 21.1 Proposed Permission Matrix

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

## 21.2 State Transitions

- Gift: Pending → Verified, Rejected or Requires Correction. Requires Correction → Pending after resubmission. Verified → approved revision through a separate correction workflow, preserving the last approved value until replacement approval.
- Event: Draft → Upcoming → Active → Completed → Archived. Only Draft, Upcoming and Active can transition to Cancelled, which is terminal. Reopening returns Archived to Completed. Both actions require an authorized owner or delegated event admin and a recorded reason.
- RSVP: Pending → Attending, Not Attending or Maybe; later changes retain the latest response and relevant history.
- Invitation delivery and RSVP response should be modeled separately, even if the UI presents a combined status.

---

# 22. Detailed Architecture Refinements

## 22.1 Deployment Boundaries

The logical repository structure in Section 10 is retained as a starting point. To meet the microservices requirement, each independently deployed backend service must have its own NestJS bootstrap, build target, environment configuration, health endpoint, deployment definition and service-owned persistence. A single NestJS process containing all domain modules is a modular monolith, not an independently deployed microservices system.

```mermaid
flowchart TD
    U[Authorized browser] --> W[Next.js / Auth.js]
    W --> G[API Gateway]
    G --> A[Authentication and authorization]
    G --> E[Wedding events]
    G --> Q[Guests / Invitations / RSVP]
    G --> C[Collection and verification]
    G --> F[Gift management]
    G --> R[Reporting]
    C --> F
    F --> B[Domain events / outbox]
    B --> R
    B --> N[Notifications]
    B --> L[Audit logs]
    G --> S[File management]
    S --> O[Private Google Cloud Storage]
```

The grouped boxes are a logical view, not a reduction of the twelve architecture components in Section 5. Each service owns its database or isolated schema and credentials. Reporting consumes authorized projections; it must not write to transactional service databases.

## 22.2 Authoritative Gift State

Gift Management is proposed as the authoritative owner of gift amounts, verification state and approved revisions. Collection and Verification owns sessions, assignments and workflow requests, and invokes authorized Gift Management commands to commit financial changes. The gift mutation and its outbox event must be committed atomically. Consumers deduplicate event identifiers and tolerate retries. Reporting must disclose projection freshness and support reconciliation with authoritative gift totals.

## 22.3 API and Authentication Contracts

- Use versioned REST routes, for example `/api/v1/events/{eventId}/gifts`.
- Document request and response schemas, pagination, validation, authorization and errors using OpenAPI.
- Return a consistent error structure with a correlation identifier; never expose stack traces or secrets.
- Define a single token issuer and validate issuer, audience, expiry and signature at protected services. Define revocation behavior for disabled users and changed assignments.
- Keep backend tokens server-side where practical through a Next.js backend-for-frontend pattern; do not persist sensitive tokens in browser local storage.
- Allow narrowly scoped invitation/RSVP token routes if guest self-service is approved. These are transactional routes, not a public marketing landing page. Staff-assisted RSVP remains an alternative.

---

# 23. Delivery Plan and Priorities

The following release increments are proposed rather than committed dates. All original in-scope modules remain planned.

| Increment | Scope | Exit gate |
| --- | --- | --- |
| Foundation | Proposal, PRD, architecture, repository, CI, authentication, RBAC | Reviewed contracts and passing isolation tests |
| Core operations | Wedding events, guests, groups, cash and physical gifts, collection, verification, history | End-to-end gift workflow and exact currency totals |
| Extended operations | Invitations, RSVP, files, notifications, dashboard, reports and exports | Integrated workflows and reconciliation tests |
| Production readiness | Audit, settings, monitoring, security, accessibility, backup and deployment | Stakeholder UAT and production readiness approval |

Security, auditing and automated tests begin in the foundation increment and expand throughout development; they are not deferred until the final increment. Sprint length, team capacity and dates will be agreed after backlog estimation.

## 23.1 Project Deliverables

| Document or artifact | Purpose |
| --- | --- |
| PROJECT_PROPOSAL.md | Approved vision, scope and delivery foundation |
| PRD.md | Detailed requirements, user stories and acceptance criteria |
| Design.md | Architecture, data ownership, API contracts and UI/UX design |
| Plan.md | Sequencing, estimates, dependencies and milestones |
| Task.md | Prioritized implementation tasks and completion status |
| AGENT.md | Repository-specific instructions for AI-assisted development |
| README.md | Local setup, development commands and repository guide |
| Test and release records | Evidence of acceptance, deployment and operational readiness |

---

# 24. Acceptance Criteria and Quality Gates

| ID | Scenario | Required outcome |
| --- | --- | --- |
| AC-01 | Unauthorized cross-event access | Request denied; no restricted data returned or changed. |
| AC-02 | Repeated gift submission | Exactly one gift record for the same idempotent operation. |
| AC-03 | Mixed-currency gifts | Exact separate KHR and USD totals; no implicit conversion. |
| AC-04 | Pending or rejected gift | Excluded from verified cash totals and separately reported. |
| AC-05 | Verified gift correction | Original values and reviewer history preserved; approved revision counted once. |
| AC-06 | Guest import | Invalid rows reported; valid records handled according to documented import policy. |
| AC-07 | Invitation or RSVP | Only the intended invitation can be updated; revoked tokens fail. |
| AC-08 | File access | Unauthorized download denied; signed links expire. |
| AC-09 | Report export | Export matches authorized filters and authoritative or reconciled totals. |
| AC-10 | Notification failure | Business transaction remains committed; delivery failure is tracked and retried according to policy. |
| AC-11 | Backup recovery | Restore exercise demonstrates recovery against approved objectives. |
| AC-12 | Accessibility | Critical workflows pass keyboard, labeling and contrast checks against the WCAG 2.2 AA target. |

Before production release, all critical acceptance scenarios must pass, unresolved critical security defects must be closed, and stakeholders must approve UAT. Proposed initial performance targets for validation: p95 under 500 ms for ordinary API reads and under 1 second for gift submissions at an agreed representative workload, excluding external network latency. Heavy reports may run asynchronously. These are planning targets, not measured results.

---

# 25. Risks, Dependencies and Mitigation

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

# 26. Operational Readiness and Privacy

- Separate development, staging and production credentials and data. Do not use real guest or gift records in test environments without approved safeguards.
- Define retention, archival, deletion and backup policies with stakeholders; preserve required financial audit history while minimizing personal information.
- Redact names, contact information, gift amounts and tokens from analytics and diagnostic telemetry unless strictly necessary and authorized.
- Establish alert ownership, incident severity, escalation and recovery runbooks.
- Use CI checks for linting, type checking, tests, builds, dependency scanning and secret scanning.
- Use backward-compatible database migrations where practical; document rollback or forward-recovery procedures before release.
- Verify backups and recovery through restore exercises. Proposed initial objectives for approval: RPO 24 hours and RTO 4 hours; assess whether wedding-day operations require tighter objectives.
- Provide a documented wedding-day manual contingency and reconciliation process for outages.

---

# 27. Budget, Assumptions and Open Decisions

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

# 28. Proposal Approval and Conclusion

This proposal defines the intended WGMS product and development foundation. The original scope and selected stack are retained, with additional proposed rules and quality gates to reduce ambiguity during implementation. Detailed database schemas, endpoint inventories, design assets, sprint estimates and implementation tasks belong in the subsequent PRD, Design, Plan and Task documents.

| Approval role | Name | Decision / date |
| --- | --- | --- |
| Project owner | Dim Sareach | Baseline scope approved (WG-S0-01, 2026-12-10); G0 pending |
| Technical lead | Dim Sareach | Baseline scope approved (WG-S0-01, 2026-12-10); S0 spikes pending |
| Security / quality reviewer | Dim Sareach | Baseline scope approved (WG-S0-01, 2026-12-10); G0/G5 review pending |

`PRD.md`, `Design.md`, `Plan.md`, `Task.md` (in `Docs/`), and root `AGENT.md` are prepared and tracked in `Docs/WG-S0-01-readiness.md`. External guest self-service RSVP (`D11`) is deferred (staff-only RSVP retained); `D04`–`D06` and `D13` remain open pending Sprint 0 spikes before Gate `G0`. No production readiness claim is made until the implemented system passes the agreed release gates.
