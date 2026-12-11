BEGIN;

CREATE TABLE login_attempt_counters (
  account_identifier text PRIMARY KEY,
  failed_attempts integer NOT NULL DEFAULT 0 CHECK (failed_attempts >= 0),
  locked_until timestamptz,
  last_failed_at timestamptz,
  last_succeeded_at timestamptz
);

CREATE INDEX login_attempt_counters_locked_until_idx
  ON login_attempt_counters (locked_until)
  WHERE locked_until IS NOT NULL;

COMMIT;
