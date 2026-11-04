BEGIN;

ALTER TABLE permissions
  DROP CONSTRAINT permissions_resource_check;

ALTER TABLE permissions
  ADD CONSTRAINT permissions_resource_check
  CHECK (
    resource IN (
      'users',
      'roles',
      'permissions',
      'access-requests',
      'audit-logs',
      'access-reviews'
    )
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
      'access_review.revocation_recommended'
    )
  );

ALTER TABLE audit_logs
  ALTER COLUMN target_request_id DROP NOT NULL,
  ADD COLUMN target_type text,
  ADD COLUMN target_id text,
  ADD CONSTRAINT audit_logs_target_type_check
    CHECK (
      target_type IS NULL OR
      target_type IN ('access_review_campaign', 'access_review_item')
    ),
  ADD CONSTRAINT audit_logs_target_pair_check
    CHECK ((target_type IS NULL) = (target_id IS NULL));

CREATE TABLE access_review_campaigns (
  id uuid PRIMARY KEY,
  title text NOT NULL CHECK (length(btrim(title)) BETWEEN 1 AND 200),
  due_at date,
  status text NOT NULL CHECK (status IN ('in_progress', 'completed')),
  created_by text NOT NULL,
  creator_name text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT NOW(),
  completed_at timestamptz,
  CONSTRAINT access_review_campaigns_completion_check
    CHECK (
      (status = 'in_progress' AND completed_at IS NULL) OR
      (status = 'completed' AND completed_at IS NOT NULL)
    )
);

CREATE TABLE access_review_items (
  id uuid PRIMARY KEY,
  campaign_id uuid NOT NULL
    REFERENCES access_review_campaigns(id) ON DELETE CASCADE,
  target_user_id text NOT NULL,
  target_user_name text NOT NULL,
  target_user_email text NOT NULL,
  role_name text NOT NULL,
  permission_id text NOT NULL,
  permission_name text NOT NULL,
  permission_description text NOT NULL,
  permission_resource text NOT NULL,
  permission_action text NOT NULL,
  decision text,
  reason text,
  reviewer_id text,
  reviewer_name text,
  decided_at timestamptz,
  remediation_status text,
  CONSTRAINT access_review_items_decision_check
    CHECK (decision IS NULL OR decision IN ('retain', 'revoke_recommended')),
  CONSTRAINT access_review_items_remediation_check
    CHECK (
      remediation_status IS NULL OR
      remediation_status IN ('not_required', 'required')
    ),
  CONSTRAINT access_review_items_decision_fields_check
    CHECK (
      (decision IS NULL AND reason IS NULL AND reviewer_id IS NULL AND
       reviewer_name IS NULL AND decided_at IS NULL AND remediation_status IS NULL)
      OR
      (decision = 'retain' AND reason IS NULL AND reviewer_id IS NOT NULL AND
       reviewer_name IS NOT NULL AND decided_at IS NOT NULL AND
       remediation_status = 'not_required')
      OR
      (decision = 'revoke_recommended' AND reason IS NOT NULL AND
        length(btrim(reason)) BETWEEN 10 AND 1000 AND
       reviewer_id IS NOT NULL AND reviewer_name IS NOT NULL AND
       decided_at IS NOT NULL AND remediation_status = 'required')
    ),
  CONSTRAINT access_review_items_unique_snapshot
    UNIQUE (campaign_id, target_user_id, permission_id)
);

CREATE INDEX access_review_campaigns_status_created_idx
  ON access_review_campaigns (status, created_at DESC, id DESC);

CREATE INDEX access_review_items_campaign_decision_idx
  ON access_review_items (campaign_id, decision, target_user_name);

CREATE INDEX access_review_items_target_user_idx
  ON access_review_items (target_user_id, campaign_id);

INSERT INTO permissions (id, name, description, resource, action)
VALUES
  (
    'access-reviews.read',
    'View Access Reviews',
    'Review access certification campaigns and snapshots.',
    'access-reviews',
    'read'
  ),
  (
    'access-reviews.create',
    'Create Access Reviews',
    'Create access certification campaigns.',
    'access-reviews',
    'create'
  ),
  (
    'access-reviews.approve',
    'Decide Access Reviews',
    'Record access certification decisions.',
    'access-reviews',
    'approve'
  )
ON CONFLICT (id) DO NOTHING;

INSERT INTO role_permissions (role_name, permission_id)
SELECT grants.role_name, grants.permission_id
FROM (
  VALUES
    ('Administrator', 'access-reviews.read'),
    ('Administrator', 'access-reviews.create'),
    ('Administrator', 'access-reviews.approve'),
    ('Analyst', 'access-reviews.read'),
    ('Analyst', 'access-reviews.approve')
) AS grants(role_name, permission_id)
INNER JOIN roles ON roles.name = grants.role_name
ON CONFLICT DO NOTHING;

COMMIT;
