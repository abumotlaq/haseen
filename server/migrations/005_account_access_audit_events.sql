BEGIN;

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
      'account_access.authorization_denied',
      'account_access.delivery_unavailable'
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
      'account_access'
    )
  );

COMMIT;
