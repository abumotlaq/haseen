import { createHash } from 'node:crypto'
import { readFile, readdir } from 'node:fs/promises'
import { TextDecoder } from 'node:util'
import { resolve } from 'node:path'
import type { Pool, PoolClient } from 'pg'

export const MIGRATION_ADVISORY_LOCK = 'haseen:migrations:v1'
export const MIGRATION_ADVISORY_KEY = [0x4853, 0x454e] as const
export const EXPECTED_INITIAL_MIGRATION_VERSION = 1
export const LEDGER_EXPECTED_COLUMNS = {
  identifier: 'text',
  version: 'text',
  checksum_sha256: 'character',
  executed_at: 'timestamp with time zone',
  execution_status: 'text',
} as const
export const LEDGER_CONTRACT = `
CREATE TABLE IF NOT EXISTS schema_migrations (
  identifier text PRIMARY KEY,
  version text NOT NULL,
  checksum_sha256 char(64) NOT NULL,
  executed_at timestamptz NOT NULL DEFAULT NOW(),
  execution_status text NOT NULL,
  CONSTRAINT schema_migrations_identifier_check CHECK (identifier <> ''),
  CONSTRAINT schema_migrations_version_check CHECK (version <> ''),
  CONSTRAINT schema_migrations_checksum_check CHECK (checksum_sha256 ~ '^[0-9a-f]{64}$'),
  CONSTRAINT schema_migrations_execution_status_check CHECK (execution_status IN ('applied'))
)`

export type MigrationStatusKind =
  | 'ledger_missing'
  | 'ledger_empty'
  | 'legacy_database'
  | 'tracked'
  | 'pending'
  | 'applied'
  | 'checksum_mismatch'
  | 'version_mismatch'
  | 'invalid_ledger'
  | 'missing_repository_file'
  | 'out_of_sequence'

export interface MigrationStatus {
  identifier: string
  version: number | null
  checksum: string | null
  status: MigrationStatusKind
  appliedChecksum?: string
  appliedAt?: string
  message?: string
}

export interface RepositoryMigration {
  identifier: string
  version: number
  sql: string
  checksum: string
  path: string
}

export class MigrationConnectionError extends Error {
  readonly reusable = false
  readonly originalError: unknown
  readonly cleanupErrors: unknown[]

  constructor(originalError: unknown, cleanupErrors: unknown[]) {
    super(
      'The migration connection is unsafe to reuse.',
      originalError instanceof Error ? { cause: originalError } : undefined,
    )
    this.name = 'MigrationConnectionError'
    this.originalError = originalError
    this.cleanupErrors = cleanupErrors
  }
}

export async function listMigrations(migrationsDirectory: string): Promise<RepositoryMigration[]> {
  const entries = await readdir(migrationsDirectory)
  const sqlFiles = entries.filter((name) => name.toLowerCase().endsWith('.sql'))
  for (const name of sqlFiles) {
    if (!/^([0-9]{3})_.+\.sql$/.test(name)) {
      throw new Error(`Invalid migration filename: ${name}`)
    }
  }


  const migrations = await Promise.all(
    sqlFiles.map(async (name) => {
      const match = /^([0-9]{3})_(.+)\.sql$/.exec(name)
      if (!match) throw new Error(`Invalid migration filename: ${name}`)
      const version = Number(match[1])
      if (!Number.isSafeInteger(version) || version < 1) {
        throw new Error(`Invalid migration version: ${name}`)
      }
      const path = resolve(migrationsDirectory, name)
      const bytes = await readFile(path)
      const sql = new TextDecoder('utf-8', { fatal: true })
        .decode(bytes)
      return {
        identifier: name,
        version,
        sql,
        checksum: createHash('sha256').update(bytes).digest('hex'),
        path,
      }
    }),
  )
  migrations.sort((left, right) => left.version - right.version)
  const seen = new Set<number>()
  for (const migration of migrations) {
    if (seen.has(migration.version)) {
      throw new Error(`Duplicate migration version: ${migration.version}`)
    }
    seen.add(migration.version)
  }
  if (migrations.length > 0) {
    if (migrations[0].version !== EXPECTED_INITIAL_MIGRATION_VERSION) {
      throw new Error('Missing initial migration 001.')
    }
    for (let version = EXPECTED_INITIAL_MIGRATION_VERSION;
         version <= migrations.at(-1)!.version;
         version += 1) {
      if (!seen.has(version)) {
        throw new Error(`Missing migration version: ${version}`)
      }
    }
  }
  return migrations
}

export async function getMigrationStatuses(
  database: Pool | PoolClient,
  migrationsDirectory: string,
): Promise<MigrationStatus[]> {
  const migrations = await listMigrations(migrationsDirectory)
  const ledgerTable = await database.query<{ exists: boolean }>(
    `SELECT EXISTS (
       SELECT 1 FROM pg_catalog.pg_class c
       JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
       WHERE c.relname = 'schema_migrations'
         AND c.relkind IN ('r','p')
         AND n.nspname = current_schema()
     ) AS exists`,
  )
  if (!ledgerTable.rows[0]?.exists) {
    const applicationTables = await database.query<{ exists: boolean }>(
      `SELECT EXISTS (
         SELECT 1
         FROM pg_catalog.pg_tables
         WHERE schemaname = current_schema()
           AND tablename IN ('users','roles','permissions','audit_logs','access_requests')
       ) AS exists`,
    )
    const legacy = applicationTables.rows[0]?.exists === true
    return migrations.map((migration) => ({
      identifier: migration.identifier,
      version: migration.version,
      checksum: migration.checksum,
      status: legacy ? 'legacy_database' : 'ledger_missing',
    }))
  }

  let ledgerRows: Array<{
    identifier: string
    checksum_sha256: string
    version: string
    execution_status: string
    executed_at: Date
  }> = []
  const result = await database.query<{
    identifier: string
    checksum_sha256: string
    version: string
    execution_status: string
    executed_at: Date
  }>(
    `SELECT identifier, checksum_sha256, version, execution_status, executed_at
     FROM schema_migrations
     ORDER BY executed_at, identifier`,
  )
  ledgerRows = result.rows

  const applicationTables = await database.query<{ exists: boolean }>(
    `SELECT EXISTS (
       SELECT 1
       FROM pg_catalog.pg_tables
       WHERE schemaname = current_schema()
         AND tablename IN ('users','roles','permissions','audit_logs','access_requests')
     ) AS exists`,
  )
  const legacy = ledgerRows.length === 0 &&
    applicationTables.rows[0]?.exists === true

  if (ledgerRows.length === 0) {
    return migrations.map((migration) => ({
      identifier: migration.identifier,
      version: migration.version,
      checksum: migration.checksum,
      status: legacy ? 'legacy_database' : 'ledger_empty',
    }))
  }

  const repositoryByIdentifier = new Map(
    migrations.map((migration) => [migration.identifier, migration]),
  )
  const orphanStatuses: MigrationStatus[] = ledgerRows
    .filter((row) => !repositoryByIdentifier.has(row.identifier))
    .map((row) => {
      const validTimestamp =
        row.executed_at instanceof Date &&
        !Number.isNaN(row.executed_at.getTime())
      const validVersion = /^([1-9][0-9]*)$/.test(row.version)
      const validChecksum = /^[0-9a-f]{64}$/.test(row.checksum_sha256)
      if (!validTimestamp || !validVersion ||
          !validChecksum || row.execution_status !== 'applied') {
        return {
          identifier: row.identifier,
          version: validVersion ? Number(row.version) : null,
          checksum: null,
          status: 'invalid_ledger',
          appliedChecksum: row.checksum_sha256,
          message: 'Invalid orphaned migration ledger record.',
        }
      }
      return {
        identifier: row.identifier,
        version: Number(row.version),
        checksum: null,
        status: 'missing_repository_file',
        appliedChecksum: row.checksum_sha256,
        appliedAt: row.executed_at.toISOString(),
      }
    })

  const normalStatuses: MigrationStatus[] = migrations.map((migration) => {
    const ledgerRow = ledgerRows.find((row) =>
      row.identifier === migration.identifier,
    )
    if (!ledgerRow) {
      return {
        identifier: migration.identifier,
        version: migration.version,
        checksum: migration.checksum,
        status: 'pending',
      }
    }
    if (!/^[0-9a-f]{64}$/.test(ledgerRow.checksum_sha256) ||
        ledgerRow.identifier.trim() === '' ||
        !/^([1-9][0-9]*)$/.test(ledgerRow.version) ||
        ledgerRow.execution_status !== 'applied' ||
        !(ledgerRow.executed_at instanceof Date) ||
        Number.isNaN(ledgerRow.executed_at.getTime())) {
      const validTimestamp =
        ledgerRow.executed_at instanceof Date &&
        !Number.isNaN(ledgerRow.executed_at.getTime())
      return {
        identifier: migration.identifier,
        version: migration.version,
        checksum: migration.checksum,
        status: 'invalid_ledger',
        appliedChecksum: ledgerRow.checksum_sha256,
        appliedAt: validTimestamp
          ? ledgerRow.executed_at.toISOString()
          : undefined,
        message: 'Invalid migration ledger row.',
      }
    }
    if (Number(ledgerRow.version) !== migration.version) {
      return {
        identifier: migration.identifier,
        version: migration.version,
        checksum: migration.checksum,
        status: 'version_mismatch',
        appliedChecksum: ledgerRow.checksum_sha256,
        appliedAt: ledgerRow.executed_at.toISOString(),
      }
    }
    if (ledgerRow.checksum_sha256 !== migration.checksum) {
      return {
        identifier: migration.identifier,
        version: migration.version,
        checksum: migration.checksum,
        status: 'checksum_mismatch',
        appliedChecksum: ledgerRow.checksum_sha256,
        appliedAt: ledgerRow.executed_at.toISOString(),
      }
    }
    return {
      identifier: migration.identifier,
      version: migration.version,
      checksum: migration.checksum,
      status: 'applied',
      appliedChecksum: ledgerRow.checksum_sha256,
      appliedAt: ledgerRow.executed_at.toISOString(),
    }
  })
  const recordedVersions = new Map<string, number>()
  for (const row of ledgerRows) {
    if (/^([1-9][0-9]*)$/.test(row.version)) {
      const count = recordedVersions.get(row.version) ?? 0
      recordedVersions.set(row.version, count + 1)
    }
  }
  for (const status of normalStatuses) {
    const ledgerRow = ledgerRows.find((row) =>
      row.identifier === status.identifier,
    )
    if (ledgerRow &&
        (recordedVersions.get(ledgerRow.version) ?? 0) > 1) {
      status.status = 'invalid_ledger'
      status.message = `Duplicate recorded migration version ${ledgerRow.version}.`
    }
  }
  for (let index = 0; index < normalStatuses.length; index += 1) {
    if (index === 0) continue
    const current = normalStatuses[index]
    const previous = normalStatuses[index - 1]
    if (current.status === 'applied' &&
        (previous.status !== 'applied')) {
      current.status = 'out_of_sequence'
      current.message =
        `Migration ${previous.identifier} must be applied before ${current.identifier}.`
    }
  }
  return [...normalStatuses, ...orphanStatuses]
}

export function prepareMigrationSql(
  originalSql: string,
  identifier: string,
): string {
  const trimmed = originalSql.replace(/^\uFEFF/, '').trim()
  const start = /^BEGIN\s*;\s*/i.exec(trimmed)
  const end = /\s*COMMIT\s*;\s*$/i.exec(trimmed)
  if (!start || !end) {
    throw new Error(
      `Migration ${identifier} does not have a supported single outer BEGIN/COMMIT transaction wrapper.`,
    )
  }
  const inner = trimmed.slice(start[0].length, end.index).trim()
  if (!inner) throw new Error(`Migration ${identifier} has no SQL body.`)
  return inner
}

export async function unlockMigrationLock(
  client: PoolClient,
): Promise<{ unlocked: boolean; cleanupRequired: boolean }> {
  try {
    const result = await client.query<{ unlocked: boolean }>(
      'SELECT pg_advisory_unlock($1::integer, $2::integer) AS unlocked',
      [MIGRATION_ADVISORY_KEY[0], MIGRATION_ADVISORY_KEY[1]],
    )
    const unlocked = result.rows[0]?.unlocked === true
    return { unlocked, cleanupRequired: !unlocked }
  } catch {
    return { unlocked: false, cleanupRequired: true }
  }
}

export async function applyMigration(
  pool: Pool,
  migrationsDirectory: string,
  identifier: string,
): Promise<'applied' | 'already_applied' | 'checksum_mismatch'> {
  const client = await pool.connect()
  try {
    const result = await executeMigrationOnClient(
      client,
      migrationsDirectory,
      identifier,
    )
    client.release()
    return result
  } catch (error) {
    if (error instanceof MigrationConnectionError) {
      client.release(error)
    } else {
      client.release()
    }
    throw error
  }
}

export async function validateLedgerContract(
  client: PoolClient,
): Promise<void> {
  const table = await client.query<{ exists: boolean }>(
    `SELECT EXISTS (
       SELECT 1
       FROM pg_catalog.pg_class c
       JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
       WHERE c.relname = 'schema_migrations'
         AND c.relkind IN ('r','p')
         AND n.nspname = current_schema()
     ) AS exists`,
  )
  if (!table.rows[0]?.exists) {
    throw new Error('Migration ledger table is missing.')
  }

  const columns = await client.query<{
    column_name: string
    data_type: string
    character_maximum_length: number | null
    column_default: string | null
    is_nullable: string
  }>(
    `SELECT column_name, data_type, character_maximum_length,
            column_default, is_nullable
     FROM information_schema.columns
     WHERE table_schema = current_schema()
       AND table_name = 'schema_migrations'`,
  )
  const byName = new Map(columns.rows.map((row) => [row.column_name, row]))
  for (const [name, expectedType] of Object.entries(LEDGER_EXPECTED_COLUMNS)) {
    const column = byName.get(name)
    if (!column) throw new Error(`Migration ledger is missing column ${name}.`)
    if (column.data_type !== expectedType) {
      throw new Error(
        `Migration ledger column ${name} has type ${column.data_type}; expected ${expectedType}.`,
      )
    }
  }
  const checksumColumn = byName.get('checksum_sha256')
  if (checksumColumn?.character_maximum_length !== 64) {
    throw new Error(
      'Migration ledger checksum_sha256 column must be CHARACTER(64).',
    )
  }
  const executedDefault =
    byName.get('executed_at')?.column_default?.toLowerCase() ?? ''
  if (!executedDefault.includes('now')) {
    throw new Error(
      'Migration ledger executed_at column must default to NOW().',
    )
  }
  for (const name of ['identifier', 'version', 'checksum_sha256', 'executed_at', 'execution_status']) {
    if (byName.get(name)?.is_nullable !== 'NO') {
      throw new Error(`Migration ledger column ${name} must be NOT NULL.`)
    }
  }

  const primaryKeys = await client.query<{ primary_column: string }>(
    `SELECT a.attname AS primary_column
     FROM pg_constraint c
     JOIN pg_class t ON t.oid = c.conrelid
     JOIN pg_namespace n ON n.oid = t.relnamespace
     JOIN pg_attribute a ON a.attrelid = t.oid
     WHERE c.contype = 'p'
       AND n.nspname = current_schema()
       AND t.relname = 'schema_migrations'
       AND a.attnum = ANY(c.conkey)
       AND NOT a.attisdropped`,
  )
  if (
    primaryKeys.rows.length !== 1 ||
    primaryKeys.rows[0].primary_column !== 'identifier'
  ) {
    throw new Error('Migration ledger primary key must contain identifier only.')
  }

  const constraints = await client.query<{
    conname: string
    definition: string
    convalidated: boolean
  }>(
    `SELECT c.conname,
            pg_get_constraintdef(c.oid) AS definition,
            c.convalidated
     FROM pg_constraint c
     JOIN pg_class t ON t.oid = c.conrelid
     JOIN pg_namespace n ON n.oid = t.relnamespace
     WHERE c.contype = 'c'
       AND n.nspname = current_schema()
       AND t.relname = 'schema_migrations'`,
  )
  const check = (name: string, predicate: (definition: string) => boolean) => {
    const constraintsWithName = constraints.rows.filter(
      (constraint) => constraint.conname === name,
    )
    if (
      constraintsWithName.length !== 1 ||
      !constraintsWithName[0].convalidated ||
      !predicate(constraintsWithName[0].definition)
    ) {
      throw new Error(
        `Migration ledger constraint ${name} is missing or has an incorrect definition.`,
      )
    }
  }
  check('schema_migrations_identifier_check', (definition) =>
    /identifier\s*<>/.test(definition.replace(/\s+/g, ' ')) &&
    definition.includes("''"),
  )
  check('schema_migrations_version_check', (definition) =>
    /version\s*<>/.test(definition.replace(/\s+/g, ' ')) &&
    definition.includes("''"),
  )
  check('schema_migrations_checksum_check', (definition) =>
    definition.includes('checksum_sha256') &&
    definition.includes('[0-9a-f]') &&
    definition.includes('{64}') &&
    definition.includes('~'),
  )
  const statusConstraints = constraints.rows.filter(
    (constraint) =>
      constraint.conname === 'schema_migrations_execution_status_check',
  )
  if (
    statusConstraints.length !== 1 ||
    !statusConstraints[0].convalidated ||
    !statusConstraints[0].definition.includes('execution_status') ||
    !/\bin\s*\(/i.test(statusConstraints[0].definition)
  ) {
    throw new Error(
      'Migration ledger execution status constraint is incorrect.',
    )
  }
  const statusValues = [
    ...statusConstraints[0].definition.matchAll(/'([^']*)'/g),
  ].map((match) => match[1])
  if (
    statusValues.length !== 1 ||
    statusValues[0] !== 'applied'
  ) {
    throw new Error(
      'Migration ledger execution status constraint is incorrect.',
    )
  }
}

export async function verifyMigrationIntegrity(
  client: PoolClient,
  migrationsDirectory: string,
): Promise<MigrationStatus[]> {
  const ledgerTable = await client.query<{ exists: boolean }>(
    `SELECT EXISTS (
       SELECT 1 FROM pg_catalog.pg_class c
       JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
       WHERE c.relname = 'schema_migrations'
         AND c.relkind IN ('r','p')
         AND n.nspname = current_schema()
     ) AS exists`,
  )
  if (ledgerTable.rows[0]?.exists) {
    await validateLedgerContract(client)
  }
  return getMigrationStatuses(client, migrationsDirectory)
}

export async function executeMigrationOnClient(
  client: PoolClient,
  migrationsDirectory: string,
  identifier: string,
): Promise<'applied' | 'already_applied' | 'checksum_mismatch'> {
  const migrations = await listMigrations(migrationsDirectory)
  const migration = migrations.find((item) => item.identifier === identifier)
  if (!migration) throw new Error(`Unknown migration: ${identifier}`)

  const targetIndex = migrations.findIndex((item) => item.identifier === identifier)
  let lockAcquired = false
  let lockAcquisitionAttempted = false
  let transactionStarted = false
  let transactionCommitted = false
  let operationError: unknown
  const cleanupErrors: unknown[] = []
  try {
    lockAcquisitionAttempted = true
    await client.query(
      'SELECT pg_advisory_lock($1::integer, $2::integer)',
      [MIGRATION_ADVISORY_KEY[0], MIGRATION_ADVISORY_KEY[1]],
    )
    lockAcquired = true

    const ledgerTable = await client.query<{ exists: boolean }>(
      `SELECT EXISTS (
         SELECT 1 FROM pg_catalog.pg_class c
         JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
         WHERE c.relname = 'schema_migrations'
           AND c.relkind IN ('r','p')
           AND n.nspname = current_schema()
       ) AS exists`,
    )
    const ledgerExists = ledgerTable.rows[0]?.exists === true

    const applicationTables = await client.query<{ exists: boolean }>(
        `SELECT EXISTS (
           SELECT 1
           FROM pg_catalog.pg_tables
           WHERE schemaname = current_schema()
             AND tablename IN ('users','roles','permissions','audit_logs','access_requests')
         ) AS exists`,
    )
    if (applicationTables.rows[0]?.exists && !ledgerExists) {
      throw new Error(
        'Legacy database detected without verified migration history. Automatic migration is refused; reconcile explicitly after database-owner verification.',
      )
    }
    if (ledgerExists && applicationTables.rows[0]?.exists) {
      const ledgerCount = await client.query<{ count: string }>(
        'SELECT COUNT(*)::text AS count FROM schema_migrations',
      )
      if (Number(ledgerCount.rows[0]?.count ?? 0) === 0) {
        throw new Error(
          'Legacy database with an empty migration ledger cannot be migrated automatically.',
        )
      }
    }
    if (ledgerExists) {
      await validateLedgerContract(client)
    }

    await client.query('BEGIN')
    transactionStarted = true
    if (!ledgerExists) {
      await client.query(LEDGER_CONTRACT)
    }

    const statuses = await getMigrationStatuses(client, migrationsDirectory)
    const invalidStatuses = statuses.filter((status) =>
      [
        'invalid_ledger',
        'version_mismatch',
        'missing_repository_file',
        'out_of_sequence',
        'legacy_database',
      ].includes(status.status),
    )
    if (invalidStatuses.length > 0) {
      throw new Error(
        `Migration ledger is inconsistent: ${invalidStatuses
          .map((status) => `${status.identifier}:${status.status}`)
          .join(', ')}`,
      )
    }
    const unrelatedMismatch = statuses.find((status) =>
      status.status === 'checksum_mismatch' &&
      status.identifier !== migration.identifier,
    )
    if (unrelatedMismatch) {
      throw new Error(
        `Migration ledger checksum mismatch for ${unrelatedMismatch.identifier}.`,
      )
    }
    if (ledgerExists && statuses.some((status) =>
      status.status === 'legacy_database')) {
      throw new Error(
        'Legacy database with an empty migration ledger cannot be migrated automatically.',
      )
    }
    const existing = ledgerExists
      ? await client.query<{
          checksum_sha256: string
          version: string
          execution_status: string
        }>(
          `SELECT checksum_sha256, version, execution_status
           FROM schema_migrations
           WHERE identifier = $1`,
          [identifier],
        )
      : { rows: [] as Array<{
          checksum_sha256: string
          version: string
          execution_status: string
        }> }
    if (existing.rows[0]) {
      if (existing.rows[0].checksum_sha256 !== migration.checksum) {
        await client.query('ROLLBACK')
        transactionStarted = false
        return 'checksum_mismatch'
      }
      if (existing.rows[0].version !== String(migration.version)) {
        await client.query('ROLLBACK')
        transactionStarted = false
        throw new Error(
          `Migration ${identifier} has a conflicting recorded version.`,
        )
      }
      if (existing.rows[0].execution_status !== 'applied') {
        await client.query('ROLLBACK')
        transactionStarted = false
        throw new Error(
          `Migration ${identifier} has an invalid ledger execution status.`,
        )
      }
      await client.query('ROLLBACK')
      transactionStarted = false
      return 'already_applied'
    }

    const orphan = statuses.filter(
      (status) => status.status === 'missing_repository_file',
    )
    if (orphan.length > 0) {
      throw new Error(
        `Ledger contains orphaned migration entries: ${orphan.map((item) => item.identifier).join(', ')}`,
      )
    }

    for (let index = 0; index < targetIndex; index += 1) {
      const status = statuses.find(
        (item) => item.identifier === migrations[index].identifier,
      )
      if (status?.status !== 'applied') {
        throw new Error(
          `Required previous migration ${migrations[index].identifier} is not applied and verified.`,
        )
      }
    }

    const selfStatus = statuses.find((item) =>
      item.identifier === migration.identifier,
    )
    if (selfStatus?.status === 'checksum_mismatch') {
      await client.query('ROLLBACK')
      transactionStarted = false
      return 'checksum_mismatch'
    }
    if (selfStatus?.status === 'out_of_sequence') {
      throw new Error('Migration application state is out of sequence.')
    }

    await client.query(
      prepareMigrationSql(migration.sql, migration.identifier),
    )
    const ledgerInsert = await client.query(
      `INSERT INTO schema_migrations (
         identifier, version, checksum_sha256, execution_status
       )
       VALUES ($1, $2, $3, 'applied')
       ON CONFLICT (identifier) DO NOTHING
       RETURNING identifier`,
      [migration.identifier, String(migration.version), migration.checksum],
    )
    if (ledgerInsert.rows.length !== 1) {
      throw new Error(
        `Migration ${identifier} ledger insertion conflicted; refusing to commit.`,
      )
    }
    await client.query('COMMIT')
    transactionCommitted = true
    transactionStarted = false
    return 'applied'
  } catch (error) {
    operationError = error
    if (lockAcquisitionAttempted && !lockAcquired) {
      cleanupErrors.push(
        new Error('Migration advisory lock acquisition could not be confirmed.'),
      )
    }
    if (transactionStarted && !transactionCommitted) {
      try {
        await client.query('ROLLBACK')
        transactionStarted = false
      } catch (rollbackError) {
        cleanupErrors.push(rollbackError)
      }
    }
    throw error
  } finally {
    if (lockAcquired) {
      try {
        const unlock = await unlockMigrationLock(client)
        if (!unlock.unlocked) {
          cleanupErrors.push(
            new Error('PostgreSQL advisory unlock returned false.'),
          )
        }
      } catch (unlockError) {
        cleanupErrors.push(unlockError)
      }
    }
    if (cleanupErrors.length > 0) {
      throw new MigrationConnectionError(
        operationError ?? new Error('Migration cleanup failed after success.'),
        cleanupErrors,
      )
    }
  }
}
