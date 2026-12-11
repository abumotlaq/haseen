BEGIN;

CREATE TABLE IF NOT EXISTS schema_migrations (
  identifier text PRIMARY KEY,
  version text NOT NULL,
  checksum_sha256 char(64) NOT NULL,
  executed_at timestamptz NOT NULL DEFAULT NOW(),
  execution_status text NOT NULL CHECK (execution_status IN ('applied')),
  CHECK (identifier <> '')
);

ALTER TABLE audit_logs
  DROP CONSTRAINT audit_logs_event_type_check;

ALTER TABLE audit_logs
  ADD CONSTRAINT audit_logs_event_type_check
  CHECK (
    event_type IN (
      'request.created',
      'request.approved',
      'request.rejected',
      'request.cancelled',
      'request.expired',
      'access_review.campaign_created',
      'access_review.access_retained',
      'access_review.revocation_recommended',
      'access_review.remediation_completed',
      'account_access.authorization_denied',
      'account_access.delivery_unavailable',
      'account_access.activation_completed',
      'account_access.password_reset_completed',
      'account_access.token_invalid',
      'account_access.token_expired',
      'account_access.token_reused',
      'permission.assignment_granted',
      'permission.assignment_revoked',
      'system_admin.bootstrap',
      'user.created',
      'user.updated',
      'user.deleted',
      'user.deactivated',
      'user.reactivated',
      'role.permissions_updated',
      'auth.login_succeeded',
      'auth.login_failed',
      'auth.logout',
      'auth.authorization_denied'
    )
  );

ALTER TABLE audit_logs
  DROP CONSTRAINT audit_logs_target_type_check;

ALTER TABLE audit_logs
  ADD CONSTRAINT audit_logs_target_type_check
  CHECK (
    target_type IS NULL OR
    target_type IN (
      'access_review_campaign',
      'access_review_item',
      'account_access',
      'permission_assignment',
      'role_permission',
      'system_admin',
      'user',
      'role',
      'permission'
    )
  );

COMMIT;
