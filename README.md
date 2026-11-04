# Haseen

Haseen is an identity and access governance dashboard built with React,
TypeScript, Vite, Express, and PostgreSQL. It supports existing-user account
management, role and permission administration, and temporary access-request
workflows.

## Project structure

- `src/pages/` contains routed screens and page-level interactions.
- `src/components/` contains the application shell and reusable UI components.
- `src/contexts/` owns the authenticated session state.
- `src/hooks/` owns reusable application-data loading and local cache updates.
- `src/api/` contains credentialed HTTP calls, CSRF handling, and response
  validation.
- `src/data/`, `src/schemas/`, and `src/utils/` contain domain data, input
  schemas, and workflow rules.
- `server/src/` contains the Express API, session/authentication middleware,
  and guarded account setup utilities.
- `server/migrations/` contains the ordered authentication and audit-log
  migrations.

User and access-request records and role permissions are read and updated
through the API. The authoritative static resource and entitlement catalogue
lives in `shared/resourceCatalog.ts`; the frontend and backend import the same
typed domain module. The API accepts new access
requests only for active entitlements whose resource is also active in that
catalogue. Existing database request rows are not rewritten by this validation.

## Requirements and configuration

Install a supported Node.js runtime and pnpm. Install dependencies separately
in the frontend root and `server/`:

```powershell
pnpm install
Set-Location server
pnpm install
```

The API reads its local configuration from `server/.env` and the process
environment. Required variable names are `DB_HOST`, `DB_PORT`, `DB_NAME`,
`DB_USER`, `DB_PASSWORD`, and `SESSION_SECRET`. Keep actual values in local
secret configuration; never commit them. `SESSION_SECRET` must contain at
least 32 characters. Set `NODE_ENV=development` for local development.

The frontend optionally accepts `VITE_API_BASE_URL`. In development it
defaults to `http://localhost:3000`; production builds use same-origin API
requests unless the variable is configured at build time.

## Database and authentication

The API expects an existing Haseen PostgreSQL database and application
schema. The migrations are additive and are not run at server startup. The
authentication migration creates the authentication-account and server-session
tables; the audit-log migration creates lifecycle audit storage and registers
the existing `audit-logs.read` permission for its default roles. Neither is a
general database bootstrap or seed operation.

Before running either migration, confirm that the configured database is the
intended local development target and that the connection is not routed through
a tunnel or proxy to another environment. Follow the guarded migration and
existing-user account provisioning steps in
[`server/README.md`](./server/README.md). Never run these utilities against a
production or otherwise unverified database.

After authentication setup, review and apply
[`server/migrations/002_audit_logs.sql`](./server/migrations/002_audit_logs.sql)
to the intended database using the same verified-target precautions. The
current migration command applies only `001_authentication.sql`; it does not
apply the audit-log migration automatically.

Authentication uses a server-managed session stored in PostgreSQL. The browser
uses an HttpOnly session cookie; state-changing requests include the CSRF token
returned by the API. The API checks current role permissions server-side.
Account provisioning attaches credentials to an existing active application
user and does not create a new application identity.

## Run locally

Start the API from `server/`:

```powershell
Set-Location server
pnpm dev
```

Start the frontend from the project root in a separate terminal:

```powershell
pnpm dev
```

The API defaults to `http://localhost:3000`; the Vite frontend defaults to
`http://localhost:5173`. Configure `WEB_ORIGIN` on the API if the frontend
origin changes. Only set `TRUST_PROXY=1` when deployment is behind a trusted
proxy.

## Validation commands

Run frontend commands from the project root:

```powershell
pnpm test
pnpm build
pnpm lint
```

Run backend commands from `server/`:

```powershell
pnpm test
pnpm build
```

Backend tests use isolated mocked database/session behavior; they do not verify
integration with a live PostgreSQL instance. Frontend tests use Vitest,
jsdom, and Testing Library and do not modify the database.

## Verification limits

The automated suites do not verify deployment configuration, browser behavior
against a live API/database, or restoration from a database backup. Before
presenting a deployment, manually check sign-in, page refresh/session
restoration, sign-out, direct protected routes, role-based action visibility,
and rejected unauthorized API operations in an isolated environment.
