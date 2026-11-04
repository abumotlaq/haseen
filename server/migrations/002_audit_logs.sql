BEGIN;

CREATE TABLE audit_logs (
  id uuid PRIMARY KEY,
  event_type text NOT NULL CHECK (
    event_type IN (
      'request.created',
      'request.approved',
      'request.rejected',
      'request.cancelled',
      'request.expired'
    )
  ),
  actor_id text,
  actor_name text NOT NULL,
  target_request_id text NOT NULL,
  occurred_at timestamptz NOT NULL DEFAULT NOW()
);

CREATE INDEX audit_logs_occurred_at_idx
  ON audit_logs (occurred_at DESC, id DESC);

CREATE INDEX audit_logs_event_type_idx
  ON audit_logs (event_type, occurred_at DESC, id DESC);

INSERT INTO permissions (id, name, description, resource, action)
VALUES (
  'audit-logs.read',
  'View Audit Logs',
  'Review recorded system activity.',
  'audit-logs',
  'read'
)
ON CONFLICT (id) DO NOTHING;

INSERT INTO role_permissions (role_name, permission_id)
SELECT roles.name, 'audit-logs.read'
FROM roles
WHERE roles.name IN ('Administrator', 'Analyst')
ON CONFLICT DO NOTHING;

COMMIT;
