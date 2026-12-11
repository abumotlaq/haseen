# Haseen authentication setup

Authentication uses the existing `users` and `role_permissions` records:

- `auth_accounts` stores one bcrypt password hash per existing user. It does not
  duplicate user identity or role data.
- `haseen_sessions` stores server-managed sessions in PostgreSQL.
- Authorization reads the user's current role and its permissions from the
  database on each API request.
- Users with the `access-requests.read` or `access-requests.approve`
  permission can list all requests; other signed-in users can list only their
  own requests.
- The browser receives only an `HttpOnly`, `SameSite=Lax` session cookie. In
  production the cookie is `Secure`.

## Resource and entitlement catalogue

The application currently has no database resource/entitlement tables or
migration defining these records. Their authoritative static definitions and
requestability rules are in the repository-root `shared/resourceCatalog.ts`.
The frontend and backend import this same neutral domain module. The
access-request API rejects
new requests unless the entitlement and its resource both exist and are
active in that catalogue. Update the shared catalogue deliberately when
product data changes; this does not backfill or rewrite previously stored
access requests.

## Local setup

1. Configure the existing database variables (`DB_HOST`, `DB_PORT`, `DB_NAME`,
   `DB_USER`, `DB_PASSWORD`) in the server's ignored environment file.
2. Add `SESSION_SECRET` using a secure random value of at least 32 characters.
   Keep it in local secret configuration; do not commit or print it.
3. Set `NODE_ENV=development` in the server process environment (PowerShell:
   `$env:NODE_ENV = "development"`) and ensure `DB_HOST` is `localhost`,
   `127.0.0.1`, or `::1`. This host check alone does not prove the destination
   is local: before proceeding, verify that no tunnel, port forward, or database
   proxy routes the connection to another environment. The migration and
   provisioning commands also require an interactive typed confirmation and
   reject PostgreSQL servers that report a non-loopback server address.
4. Apply the additive authentication migration to the confirmed local database:

   ```powershell
   cd server
   $env:ALLOW_AUTH_MIGRATION = "1"
   pnpm run migrate:auth
   Remove-Item Env:ALLOW_AUTH_MIGRATION
   ```

   The migration command refuses to run unless development mode, the explicit
   confirmation variable, a local database host, a loopback server address,
   and interactive operator confirmation are all present. It is not run
   automatically by the server. The migration is transactional and intended to
   run once: a failure inside the transaction rolls back its table/index
   creation, while rerunning after success fails on the existing table without
   changing it. Do not drop existing tables to retry; inspect the schema and
   resolve any partial or pre-existing objects first.
5. Review `migrations/002_audit_logs.sql` and apply it manually to the same
   verified database after confirming the expected `permissions`, `roles`, and
   `role_permissions` tables are present. It creates access-request lifecycle
   audit records and registers `audit-logs.read` for Administrator and Analyst,
   matching the repository's default role map. It is not run by `migrate:auth`
   or at server startup. Do not apply it to an unverified or production
   database.
6. Apply `migrations/003_account_activation.sql` manually to the same verified
   database. This migration adds hashed, expiring, single-use account activation
   and password reset tokens. Do not execute it against an unverified or
   production database.
7. Review `migrations/004_access_reviews.sql` and apply it manually only after
   verifying the expected `audit_logs`, `permissions`, `roles`,
   `role_permissions`, and active-user schema. It extends the audit event
   constraint without rewriting existing event rows, and creates immutable
   campaign snapshots and decision records. It registers access-review
   permissions for Administrator and Analyst according to their review roles.
   The migration is not run automatically; back up and verify the intended
   database before applying it.
8. Review and apply `migrations/005_account_access_audit_events.sql` after
   verifying the same database. It registers account-access authorization and
   fail-closed delivery events in the audit-log constraints. This migration is
   not run automatically; back up and verify the intended database first.
9. Account-access link requests require `users.update` and are checked against
   the actor's current permissions while locking the actor, target user, and
   role rows. Link issuance currently fails closed with HTTP 503: this project
   has no verified-email data source or configured email delivery service, so
   no token is generated or returned. Do not re-enable token issuance until a
   trustworthy verified-recipient source and an approved email provider are
   integrated. Delivery must happen only to that verified address, and failed
   delivery must revoke the token atomically or use a transactional outbox.
10. Review and apply `migrations/006_effective_permissions.sql` once, after
   verifying the expected schema created by migrations 001-005. It adds
   direct permission assignments, the external-entitlement permission
   catalog, protected `SYSTEM_ADMIN` role support, access-review remediation
   fields, and bootstrap audit fields. It is transactional but not
   re-runnable after success. Do not apply it to an unverified database; do
   not drop existing objects to retry a failed or partial migration.
11. `SYSTEM_ADMIN` cannot be assigned or edited through normal APIs. For
   controlled out-of-band bootstrap or recovery, use the interactive utility
   only after migration 006 is installed:

   ```powershell
   $env:ALLOW_SYSTEM_ADMIN_BOOTSTRAP = "1"
   pnpm exec tsx src/bootstrapSystemAdmin.ts
   Remove-Item Env:ALLOW_SYSTEM_ADMIN_BOOTSTRAP
   ```

   The command requires development or production mode, an interactive
   terminal, an active user with an authentication account, operator
   attribution, a reason, and exact confirmation of the PostgreSQL database
   and server address. It locks the target user and `SYSTEM_ADMIN` role,
   grants that role all currently registered permissions, changes the user's
   role, and writes the audit event in one transaction. Treat the opt-in
   variable as a one-time operator action; never enable it in the application
   service environment.
12. The following interactive utility remains available for local development
   as an alternative to links. It provisions an account directly and should
   not be used to bypass activation-link authorization in the application:

   ```powershell
   pnpm exec tsx src/provisionAccount.ts
   ```

   Enter the existing user's email and a 12-72 UTF-8-byte password when
   prompted. Password input is hidden. Provisioning is limited to development
   mode and a loopback PostgreSQL server, and requires interactive target
   confirmation. Independently verify that the connection is not forwarded to
   another environment. Use an account whose existing role has the appropriate
   entries in `role_permissions`; no role or application user is created or
   changed.
13. Start the API and frontend in separate terminals:

   ```powershell
   pnpm dev
   ```

   ```powershell
   cd ..
   pnpm dev
   ```

   Configure `WEB_ORIGIN` on the API when the frontend origin differs from
   `http://localhost:5173`. For a reverse proxy, configure `TRUST_PROXY=1` only
   when the API is actually behind a trusted proxy. Set
   `VITE_API_BASE_URL` at frontend build time when the API is not served from
   the same origin. Development defaults to `http://localhost:3000`; a
   production build defaults to same-origin requests unless configured.

## Verification

From the frontend root:

```powershell
pnpm test
pnpm build
```

## Migration operations

The migration runner requires an explicitly designated disposable database.
Production execution is refused by the local CLI. Before applying a migration:

1. Back up the database.
2. Set `ALLOW_DISPOSABLE_DATABASE_MIGRATION=1`.
3. Set `DISPOSABLE_MIGRATION_DB_NAME` to the exact connected database name.
4. Confirm the database host is loopback and the server reports a loopback
   address.
5. Review the status output and exact target confirmation prompt.

Commands from `server/`:

```powershell
pnpm migrate:status
pnpm migrate:drift
pnpm migrate:apply 007_migration_ledger_and_security_events.sql
```

The status command is read-only. The apply command uses a session-level
PostgreSQL advisory lock, numeric migration ordering, original-file SHA-256
checksums, and atomic migration-plus-ledger transactions. Historical migration
files `001` through `008` must not be rewritten.

An existing application schema with no verified migration ledger is a legacy
database, not a fresh database. The runner refuses to migrate it
automatically. Database-owner reconciliation and a documented baseline must
come before migration execution. No automatic rollback or fabricated migration
history is supported.

`migrate:auth` is retained as a compatibility command. It now delegates to the
same migration runner and applies only `001_authentication.sql` after the
disposable-target and exact-confirmation safeguards.

## Production runtime

Configure `NODE_ENV=production`, `PORT`, `SESSION_SECRET` (at least 32
characters from a cryptographically secure generator), `DB_HOST`, `DB_PORT`,
`DB_NAME`, `DB_USER`, and `DB_PASSWORD`. `DB_SSL` defaults to `true` in
production and must remain enabled; PostgreSQL certificates are verified.
Optional pool controls are `DB_POOL_MAX`, `DB_CONNECTION_TIMEOUT_MS`, and
`DB_IDLE_TIMEOUT_MS`. Set `WEB_ORIGIN` to the exact HTTPS frontend origin.
Set `TRUST_PROXY=1` only when requests arrive through a trusted reverse proxy.
Do not expose database credentials or the session secret in logs or source
control.

`GET /api/health` is a liveness check. `GET /api/health/ready` performs a
database check and returns `503` without disclosing connection details when the
database is unavailable. On `SIGTERM` or `SIGINT`, the API stops its expiration
scheduler, drains HTTP requests, closes the PostgreSQL pool, and force-closes
remaining HTTP connections after ten seconds. Migrations remain an explicit
operator action and are never run at startup.

From `server`:

```powershell
pnpm test
pnpm build
```

Manual browser checks require the local migration and a provisioned account:
sign in, refresh a protected route, sign out, try an account without a
permission, and confirm that a session-expired API response returns the user
to sign-in. This learning/demo setup is not independently security-audited
and should not be exposed publicly without deployment-specific review.

The audit log records access-request creation, approval, rejection,
cancellation, and actual expiration transitions. Authenticated actor IDs and
names are captured server-side; scheduler-driven expiration uses the stored
`System` actor label. Audit inserts share a transaction with request changes,
and the application exposes no audit-record update or delete endpoints.

Access-review campaigns snapshot active users' role-derived permissions at
creation time. Review decisions are immutable and capture the authenticated
reviewer and decision time. A revocation recommendation is a pending
remediation item only; it does not remove a shared role permission or change
authorization.
