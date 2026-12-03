BEGIN;

DO $$
DECLARE
  role_column smallint;
  role_constraint text;
  role_constraint_count integer;
BEGIN
  SELECT attnum
  INTO role_column
  FROM pg_attribute
  WHERE attrelid = 'users'::regclass
    AND attname = 'role'
    AND NOT attisdropped;

  SELECT COUNT(*), MIN(conname)
  INTO role_constraint_count, role_constraint
  FROM pg_constraint
  WHERE conrelid = 'users'::regclass
    AND contype = 'c'
    AND conkey = ARRAY[role_column]::smallint[];

  IF role_column IS NULL OR role_constraint_count <> 1 THEN
    RAISE EXCEPTION
      'Expected exactly one single-column CHECK constraint for users.role';
  END IF;

  EXECUTE format(
    'ALTER TABLE users DROP CONSTRAINT %I',
    role_constraint
  );
END
$$;

ALTER TABLE users
  ADD CONSTRAINT users_role_check
  CHECK (role IN (
    'Administrator',
    'Manager',
    'Developer',
    'Analyst',
    'Viewer',
    'SYSTEM_ADMIN'
  ));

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
      'access-reviews',
      'external-entitlements'
    )
  );

INSERT INTO roles (name)
VALUES ('SYSTEM_ADMIN')
ON CONFLICT (name) DO NOTHING;

INSERT INTO permissions (id, name, description, resource, action)
VALUES
  (
    'external-entitlements.hr-employee-records-read',
    'عرض سجلات الموظفين في نظام الموارد البشرية',
    'استحقاق خارجي مستقل عن صلاحية عرض مستخدمي Haseen.',
    'external-entitlements',
    'read'
  ),
  (
    'external-entitlements.hr-employee-records-update',
    'تعديل سجلات الموظفين في نظام الموارد البشرية',
    'استحقاق خارجي مستقل عن صلاحيات إدارة مستخدمي Haseen.',
    'external-entitlements',
    'update'
  ),
  (
    'external-entitlements.application-admin',
    'إدارة التطبيقات الخارجية',
    'استحقاق إدارة التطبيقات في المنصة الخارجية.',
    'external-entitlements',
    'update'
  ),
  (
    'external-entitlements.production-server-shell',
    'الوصول إلى واجهة أوامر خادم الإنتاج',
    'استحقاق خارجي للوصول إلى واجهة أوامر خادم الإنتاج.',
    'external-entitlements',
    'update'
  ),
  (
    'external-entitlements.finance-reports-read',
    'عرض التقارير المالية الخارجية',
    'استحقاق خارجي لقراءة تقارير قاعدة البيانات المالية.',
    'external-entitlements',
    'read'
  ),
  (
    'external-entitlements.finance-database-admin',
    'إدارة قاعدة البيانات المالية الخارجية',
    'استحقاق خارجي لإدارة قاعدة البيانات المالية.',
    'external-entitlements',
    'update'
  )
ON CONFLICT (id) DO NOTHING;

INSERT INTO role_permissions (role_name, permission_id)
SELECT 'SYSTEM_ADMIN', id
FROM permissions
ON CONFLICT DO NOTHING;

CREATE TABLE user_permission_assignments (
  id uuid PRIMARY KEY,
  user_id text NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  permission_id text NOT NULL REFERENCES permissions(id) ON DELETE RESTRICT,
  grant_type text NOT NULL CHECK (grant_type IN ('permanent', 'temporary')),
  starts_at timestamptz NOT NULL DEFAULT NOW(),
  expires_at timestamptz,
  revoked_at timestamptz,
  granted_by text NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  source_access_request_id text,
  created_at timestamptz NOT NULL DEFAULT NOW(),
  CONSTRAINT user_permission_assignment_validity_check
    CHECK (
      (grant_type = 'permanent' AND expires_at IS NULL) OR
      (grant_type = 'temporary' AND expires_at IS NOT NULL AND expires_at > starts_at)
    ),
  CONSTRAINT user_permission_assignment_revocation_check
    CHECK (revoked_at IS NULL OR revoked_at >= starts_at)
);

CREATE UNIQUE INDEX user_permission_assignments_source_request_idx
  ON user_permission_assignments (source_access_request_id)
  WHERE source_access_request_id IS NOT NULL;

CREATE UNIQUE INDEX user_permission_assignments_permanent_active_idx
  ON user_permission_assignments (user_id, permission_id)
  WHERE grant_type = 'permanent' AND revoked_at IS NULL;

CREATE INDEX user_permission_assignments_effective_idx
  ON user_permission_assignments (user_id, permission_id, starts_at, expires_at)
  WHERE revoked_at IS NULL;

ALTER TABLE access_review_items
  ADD COLUMN permission_source text NOT NULL DEFAULT 'role',
  ADD COLUMN remediation_completed_at timestamptz;

ALTER TABLE access_review_items
  DROP CONSTRAINT access_review_items_remediation_check,
  ADD CONSTRAINT access_review_items_remediation_check
    CHECK (
      remediation_status IS NULL OR
      remediation_status IN ('not_required', 'required', 'completed')
    ),
  DROP CONSTRAINT access_review_items_decision_fields_check,
  ADD CONSTRAINT access_review_items_decision_fields_check
    CHECK (
      (
        decision IS NULL AND reason IS NULL AND reviewer_id IS NULL AND
        reviewer_name IS NULL AND decided_at IS NULL AND
        remediation_status IS NULL AND remediation_completed_at IS NULL
      ) OR
      (
        decision = 'retain' AND reason IS NULL AND reviewer_id IS NOT NULL AND
        reviewer_name IS NOT NULL AND decided_at IS NOT NULL AND
        remediation_status = 'not_required' AND
        remediation_completed_at IS NULL
      ) OR
      (
        decision = 'revoke_recommended' AND reason IS NOT NULL AND
        length(btrim(reason)) BETWEEN 10 AND 1000 AND
        reviewer_id IS NOT NULL AND reviewer_name IS NOT NULL AND
        decided_at IS NOT NULL AND
        (
          (remediation_status = 'required' AND remediation_completed_at IS NULL) OR
          (remediation_status = 'completed' AND remediation_completed_at IS NOT NULL)
        )
      )
    ),
  ADD CONSTRAINT access_review_items_permission_source_check
    CHECK (permission_source IN ('role', 'direct', 'role_and_direct'));

ALTER TABLE audit_logs
  DROP CONSTRAINT audit_logs_event_type_check,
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
        'account_access.delivery_unavailable',
        'permission.assignment_granted',
        'permission.assignment_revoked',
        'access_review.remediation_completed',
        'system_admin.bootstrap'
      )
    ),
  DROP CONSTRAINT audit_logs_target_type_check,
  ADD CONSTRAINT audit_logs_target_type_check
    CHECK (
      target_type IS NULL OR
      target_type IN (
        'access_review_campaign',
        'access_review_item',
        'account_access',
        'permission_assignment',
        'role_permission',
        'system_admin'
      )
    ),
  ADD COLUMN reason text;

COMMIT;
