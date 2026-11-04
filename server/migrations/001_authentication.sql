BEGIN;

CREATE TABLE auth_accounts (
  user_id text PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  password_hash text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT NOW()
);

CREATE TABLE haseen_sessions (
  sid varchar NOT NULL COLLATE "default",
  sess json NOT NULL,
  expire timestamp(6) NOT NULL,
  CONSTRAINT haseen_sessions_pkey PRIMARY KEY (sid)
);

CREATE INDEX haseen_sessions_expire_idx
  ON haseen_sessions (expire);

COMMIT;
