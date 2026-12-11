BEGIN;

DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM schema_migrations
    WHERE execution_status IS NULL OR execution_status <> 'applied'
  ) THEN
    RAISE EXCEPTION 'Cannot enforce migration ledger execution status constraint: invalid existing rows.';
  END IF;

  IF EXISTS (
    SELECT 1 FROM schema_migrations
    WHERE identifier = '' OR identifier IS NULL
  ) THEN
    RAISE EXCEPTION 'Cannot enforce migration ledger identifier constraint: invalid existing rows.';
  END IF;
  IF EXISTS (
    SELECT 1 FROM schema_migrations
    WHERE version = '' OR version IS NULL
  ) THEN
    RAISE EXCEPTION 'Cannot enforce migration ledger version constraint: invalid existing rows.';
  END IF;
  IF EXISTS (
    SELECT 1 FROM schema_migrations
    WHERE checksum_sha256 !~ '^[0-9a-f]{64}$'
  ) THEN
    RAISE EXCEPTION 'Cannot enforce migration ledger checksum constraint: invalid existing rows.';
  END IF;

  IF EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'schema_migrations'::regclass
      AND conname = 'schema_migrations_identifier_check'
      AND pg_get_constraintdef(oid) <> 'CHECK ((identifier <> ''''::text))'
  ) THEN
    ALTER TABLE schema_migrations
      DROP CONSTRAINT schema_migrations_identifier_check;
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'schema_migrations'::regclass
      AND conname = 'schema_migrations_identifier_check'
  ) THEN
    ALTER TABLE schema_migrations
      ADD CONSTRAINT schema_migrations_identifier_check
      CHECK (identifier <> '');
  END IF;

  IF EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'schema_migrations'::regclass
      AND conname = 'schema_migrations_version_check'
      AND pg_get_constraintdef(oid) <> 'CHECK ((version <> ''''::text))'
  ) THEN
    ALTER TABLE schema_migrations
      DROP CONSTRAINT schema_migrations_version_check;
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'schema_migrations'::regclass
      AND conname = 'schema_migrations_version_check'
  ) THEN
    ALTER TABLE schema_migrations
      ADD CONSTRAINT schema_migrations_version_check
      CHECK (version <> '');
  END IF;

  IF EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'schema_migrations'::regclass
      AND conname = 'schema_migrations_checksum_check'
      AND pg_get_constraintdef(oid) NOT LIKE '%checksum_sha256 ~%'
  ) THEN
    ALTER TABLE schema_migrations
      DROP CONSTRAINT schema_migrations_checksum_check;
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'schema_migrations'::regclass
      AND conname = 'schema_migrations_checksum_check'
  ) THEN
    ALTER TABLE schema_migrations
      ADD CONSTRAINT schema_migrations_checksum_check
      CHECK (checksum_sha256 ~ '^[0-9a-f]{64}$');
  END IF;

  IF EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'schema_migrations'::regclass
      AND conname = 'schema_migrations_execution_status_check'
      AND pg_get_constraintdef(oid) NOT LIKE '%execution_status%'
  ) THEN
    ALTER TABLE schema_migrations
      DROP CONSTRAINT schema_migrations_execution_status_check;
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'schema_migrations'::regclass
      AND conname = 'schema_migrations_execution_status_check'
  ) THEN
    ALTER TABLE schema_migrations
      ADD CONSTRAINT schema_migrations_execution_status_check
      CHECK (execution_status = 'applied');
  END IF;
END
$$;

COMMIT;
