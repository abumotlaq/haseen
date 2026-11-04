BEGIN;

CREATE TABLE account_access_tokens (
  token_hash char(64) PRIMARY KEY,
  user_id text NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  purpose text NOT NULL CHECK (purpose IN ('activation', 'password_reset')),
  created_at timestamptz NOT NULL DEFAULT NOW(),
  expires_at timestamptz NOT NULL,
  used_at timestamptz
);

CREATE INDEX account_access_tokens_user_id_idx
  ON account_access_tokens (user_id, used_at);

COMMIT;
