# Wedding Gift Management System (WGMS)

Private, authenticated wedding event, guest, invitation, gift collection, verification, correction, reporting, and administration platform.

## Prerequisites

- **Git**: `2.x` (`git --version`)
- **Node.js**: `>= 22.18.0` LTS (tested on `v26.15.0`)
- **pnpm**: `12.28.0` (`>= 12.0.0`)
- **Docker**: Docker Desktop / Engine (used from `WG-S1-03` onward)

> **Windows PowerShell note:** If PowerShell execution policy blocks `pnpm.ps1`, invoke `pnpm.cmd` instead (or use Git Bash).

## Getting Started

1. Install dependencies using the committed lockfile:

   ```bash
   pnpm install --frozen-lockfile
   ```

2. Copy environment placeholders (never commit `.env` or real secrets):

   ```bash
   cp .env.example .env
   ```

   Populate local-only random values in `.env` before running runtime services
   or Docker Compose:
   - `AUTH_SECRET` (`>= 32` characters) and `GATEWAY_MONITOR_TOKEN` (`>= 32` characters)
   - `LOCAL_POSTGRES_PASSWORD`, `LOCAL_RABBITMQ_PASSWORD`, and `BROKER_URL`

3. Run workspace verification checks:

   ```bash
   pnpm run lint
   pnpm run typecheck
   pnpm run format:check
   pnpm run build
   pnpm run test
   ```

## Run the local application

After the frozen install and local `.env` setup above, start Docker Desktop.
Set `NODE_ENV=development` in the root `.env` and use a loopback
`BROKER_URL` with the configured RabbitMQ password and port. Leave service
database variables unset in your shell. From the repository root run

```powershell
pnpm.cmd dev
```

The launcher starts PostgreSQL and RabbitMQ, provisions local service databases,
applies pending migrations, generates Prisma clients and builds the backends.
It starts eleven services on loopback ports 4001–4011, the gateway on 4000
and Next.js in development mode on 3000. Stop independent copies first.

When the launcher prints **WGMS ready**, open [the login page](http://localhost:3000/login).
Read `EMAIL` and `PASSWORD` from the root `.env.dev-admin.local` file. It contains
a randomly generated local test password in plain text. Keep it private, out
of Git and backed up with the local test database. The platform administrator
has no automatic access to private wedding data. Use only synthetic data.
Restarting reuses the account and does not reset changed passwords or roles.

While this local stack is running, use `pnpm.cmd dev:verify` in another terminal
to check anonymous denial, credential sign-in, the dashboard, user management
and logout. The check creates and revokes its own session.

Ctrl+C stops the application servers. Docker services and their data remain
available. Use `docker compose stop` to stop those services too. Restart
`pnpm.cmd dev` after backend changes. Web changes reload automatically.

### Recover pending wedding owners

Local startup runs one recovery pass after User becomes ready. In a configured
Event service environment, run `pnpm --filter @wgms/event-service run reconcile:owners`
after building. Supply the runtime `EVENT_DATABASE_URL`, trusted `USER_SERVICE_ORIGIN`
and `INTERNAL_SERVICE_TOKEN` through the service environment. Each invocation
checks up to 25 pending drafts, oldest attempt first. It reports counts and
exits nonzero on failures. Check User availability, active accounts and grants
before retrying. Never manually restore revoked roles to clear a pending draft.

## Local PostgreSQL and RabbitMQ

From the repository root, copy `.env.example` to `.env` if you have not already
created it. Set `LOCAL_POSTGRES_PASSWORD` and `LOCAL_RABBITMQ_PASSWORD` to
distinct random local values before the first startup. Set the password in
`BROKER_URL` to the URL-encoded RabbitMQ password. If a port is occupied,
change the corresponding `LOCAL_*_PORT` and update the host port in the
matching application URLs.

```sh
docker compose config --quiet
docker compose up -d --wait --wait-timeout 120
docker compose ps
docker compose exec -T postgres psql -U postgres -d postgres -c "SELECT 1"
docker compose exec -T rabbitmq rabbitmq-diagnostics -q check_port_connectivity
docker compose down
```

The ports bind to loopback. Use synthetic data only. Normal teardown preserves
the named volumes, including their initialized credentials, for the next
startup. Changing a bootstrap password in `.env` alone does not rotate an
existing volume's credentials. Reserve the PostgreSQL administrator for local
bootstrap.

### Service databases

With local PostgreSQL running, provision all eleven logical databases from
the workspace root. Then deploy and generate for each service you need. For
example, to prepare the gift service:

```sh
pnpm run db:provision:local
pnpm --filter @wgms/gift-service run db:migrate
pnpm --filter @wgms/gift-service run db:generate
```

Provisioning uses the local Docker engine and preserves existing databases
and passwords on retry. Keep the host port stable with retained volumes.
Each service directory holds two ignored files, `.env.runtime.local` and
`.env.migrate.local`. Each defines that service's own URL (for example,
`GIFT_DATABASE_URL`), with different credentials. Load the runtime file
when starting the service locally, e.g. from its directory run
`node --env-file=.env.runtime.local dist/main.js` after building. Run the
database commands in a shell without exported placeholder or conflicting URLs.
Controlled migration jobs can inject the service-specific migrator URL
directly. Keep migrator credentials out of application processes.

To verify all eleven services on the local cluster:

```sh
pnpm --filter "@wgms/*-service" run db:migrate
pnpm --filter "@wgms/*-service" run db:generate
node infra/postgres/verify-local.mjs
node infra/postgres/verify-s1-07.mjs
```

Each service owns its Prisma schema, migration history and generated client.
The first migration sets schema permissions and default privileges for future
tables. Add domain tables and any tighter table-specific grants in their owning
feature migrations. For changes requiring a shadow database, use a disposable
service-owned shadow database or review generated SQL before migration deployment.

## Local Smoke Test

After starting local Compose services, provisioning and migrating the service
databases, and building the workspace, run the local smoke test to verify all
11 domain services, the API gateway, and the Next.js web BFF end to end:

```sh
pnpm run build
pnpm run smoke:local
```

`pnpm run smoke:local` (`infra/smoke/local-smoke.mjs`) boots each built NestJS
service against its ignored `apps/<service>-service/.env.runtime.local`
runtime URL, boots `apps/gateway` with ephemeral monitoring credentials, and
boots `apps/web` against ephemeral loopback ports (`NODE_ENV=production`). It
verifies:

- Each domain service (`auth` through `audit`) responds `200` on `/health/live`
  and `200` with `databaseConfigured: true` on `/health/ready`.
- `apps/gateway` echoes `x-correlation-id`, fails closed (`404`) on
  unauthenticated `/metrics` and `/api/v1/health/auth/ready` requests, and
  returns `200` on authenticated `/api/v1/health/auth/ready` and `/metrics`
  probes.
- `apps/web` responds `200` on `/api/health/live` and `/api/health/ready`.
  An unauthenticated request to `/` redirects to `/login`, which responds `200`.

With the migrated local databases and the built workspace, run
`node infra/postgres/verify-s2-07.mjs` to check sign-in, session responses,
protected routes, CSRF, and logout using synthetic accounts.

Hosted BFF instances share `AUTH_SECRET`, `BFF_SESSION_KV_URL`, and
`BFF_SESSION_KV_TOKEN`. Configure an HTTPS Redis REST endpoint that accepts
JSON commands and supports `GET`, `SET`, `DEL`, and `EVAL`. A refresh claims
the session atomically. Concurrent requests wait up to eight seconds for the
new tokens. If the refresh outcome is lost, the claim expires after at most
15 seconds and the user signs in again.

When checks complete (or on failure), the script terminates all spawned service
processes cleanly without writing secrets to disk or logs.

## Repository Structure

- `AGENT.md`: AI coding collaborator rules, architectural guardrails, and approval boundaries.
- `Docs/`: Approved baselines (`PROJECT_PROPOSAL.md`, `PRD.md`, `Design.md`, `Plan.md`, `Task.md`), readiness log (`WG-S0-01-readiness.md`), provider compatibility (`WG-S0-06-provider-compatibility.md`), and ADRs (`Docs/architecture/ADR-001`–`003`).
- `apps/`: Web BFF (`web`), API gateway (`gateway`), and 11 domain microservices (`auth` through `audit`, ports `4001`–`4011`).
- `packages/`: Shared workspace packages (`typescript-config`, `eslint-config`, `contracts`, `api-client`, `validation`, `ui`, `observability`).
- `infra/`: Local PostgreSQL provisioning/verification (`infra/postgres/`) and local runtime smoke checks (`infra/smoke/`).
