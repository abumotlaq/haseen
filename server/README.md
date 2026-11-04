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
8. Account access can then be enabled from the user list by an administrator
   with the existing `users.update` permission. For an active profile without
   an authentication account, the application generates a one-time activation
   link; for a profile with an account, it generates a password-reset link.
   Links expire after one hour and must be delivered manually through a
   trusted channel. Inactive profiles cannot receive or consume links.
9. The following interactive utility remains available for local development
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
10. Start the API and frontend in separate terminals:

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
