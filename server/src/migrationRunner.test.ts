import assert from 'node:assert/strict'
import test from 'node:test'
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import type { Pool } from 'pg'
import type { PoolClient } from 'pg'
import {
  applyMigration,
  executeMigrationOnClient,
  MigrationConnectionError,
  unlockMigrationLock,
  validateLedgerContract,
  getMigrationStatuses,
  listMigrations,
  prepareMigrationSql,
} from './migrationRunner.js'

async function withTempMigrations(
  names: Array<{ name: string; sql: string }>,
): Promise<string> {
  const directory = await mkdtemp(join(tmpdir(), 'haseen-migrations-'))
  for (const migration of names) {
    await writeFile(join(directory, migration.name), migration.sql, 'utf8')
  }
  return directory
}

test('lists migrations in numeric order and rejects duplicate versions', async () => {
  const directory = await withTempMigrations([
    { name: '001_first.sql', sql: 'BEGIN; SELECT 1; COMMIT;' },
    { name: '003_second.sql', sql: 'BEGIN; SELECT 1; COMMIT;' },
    { name: '002_first.sql', sql: 'BEGIN; SELECT 1; COMMIT;' },
  ])
  try {
    const migrations = await listMigrations(directory)
    assert.deepEqual(migrations.map((item) => item.version), [1, 2, 3])

    await writeFile(join(directory, '002_duplicate.sql'), 'BEGIN; SELECT 1; COMMIT;', 'utf8')
    await assert.rejects(
      () => listMigrations(directory),
      /Duplicate migration version/,
    )
  } finally {
    await rm(directory, { recursive: true, force: true })
  }
})

test('rejects invalid migration names', async () => {
  const directory = await withTempMigrations([
    { name: 'not-a-migration.sql', sql: 'BEGIN; SELECT 1; COMMIT;' },
  ])
  try {
    await assert.rejects(
      () => listMigrations(directory),
      /Invalid migration filename/,
    )
  } finally {
    await rm(directory, { recursive: true, force: true })
  }
})

test('missing initial migration 001 is rejected', async () => {
  const directory = await withTempMigrations([
    { name: '002_second.sql', sql: 'BEGIN; SELECT 1; COMMIT;' },
  ])
  try {
    await assert.rejects(
      () => listMigrations(directory),
      /Missing initial migration 001/,
    )
  } finally {
    await rm(directory, { recursive: true, force: true })
  }
})

test('intermediate migration gaps are rejected', async () => {
  const directory = await withTempMigrations([
    { name: '001_first.sql', sql: 'BEGIN; SELECT 1; COMMIT;' },
    { name: '003_third.sql', sql: 'BEGIN; SELECT 1; COMMIT;' },
  ])
  try {
    await assert.rejects(
      () => listMigrations(directory),
      /Missing migration version/,
    )
  } finally {
    await rm(directory, { recursive: true, force: true })
  }
})

test('reports missing ledger separately from legacy database', async () => {
  const directory = await withTempMigrations([
    { name: '001_test.sql', sql: 'BEGIN; SELECT 1; COMMIT;' },
  ])
  const legacyPool = {
    async query(sql: string) {
      if (sql.includes('pg_catalog.pg_class')) {
        return { rows: [{ exists: false }], rowCount: 1 }
      }
      if (sql.includes('pg_catalog.pg_tables')) {
        return { rows: [{ exists: true }], rowCount: 1 }
      }
      throw new Error(`Unexpected query: ${sql}`)
    },
  } as unknown as Pool
  try {
    const statuses = await getMigrationStatuses(legacyPool, directory)
    assert.equal(statuses[0].status, 'legacy_database')
  } finally {
    await rm(directory, { recursive: true, force: true })
  }
})

test('reports an empty ledger without inventing applied migrations', async () => {
  const directory = await withTempMigrations([
    { name: '001_test.sql', sql: 'BEGIN; SELECT 1; COMMIT;' },
  ])
  const pool = {
    async query(sql: string) {
      if (sql.includes('pg_catalog.pg_class')) {
        return { rows: [{ exists: true }], rowCount: 1 }
      }
      if (sql.includes('SELECT identifier, checksum_sha256, version')) {
        return { rows: [], rowCount: 0 }
      }
      if (sql.includes('pg_catalog.pg_tables')) {
        return { rows: [{ exists: false }], rowCount: 1 }
      }
      throw new Error(`Unexpected query: ${sql}`)
    },
  } as unknown as Pool
  try {
    const statuses = await getMigrationStatuses(pool, directory)
    assert.equal(statuses[0].status, 'ledger_empty')
  } finally {
    await rm(directory, { recursive: true, force: true })
  }
})

test('detects checksum mismatch and orphaned ledger entries', async () => {
  const directory = await withTempMigrations([
    { name: '001_test.sql', sql: 'BEGIN; SELECT 1; COMMIT;' },
  ])
  const migration = (await listMigrations(directory))[0]
  const pool = {
    async query(sql: string) {
      if (sql.includes('pg_catalog.pg_class')) {
        return { rows: [{ exists: true }], rowCount: 1 }
      }
      if (sql.includes('SELECT identifier, checksum_sha256, version')) {
        return {
          rows: [
            {
              identifier: '001_test.sql',
              checksum_sha256: '0'.repeat(64),
              version: '1',
              execution_status: 'applied',
              executed_at: new Date('2026-01-01T00:00:00Z'),
            },
            {
              identifier: '999_unknown.sql',
              checksum_sha256: migration.checksum,
              version: '999',
              execution_status: 'applied',
              executed_at: new Date('2026-01-01T00:00:01Z'),
            },
          ],
          rowCount: 2,
        }
      }
      if (sql.includes('pg_catalog.pg_tables')) {
        return { rows: [{ exists: true }], rowCount: 1 }
      }
      throw new Error(`Unexpected query: ${sql}`)
    },
  } as unknown as Pool
  try {
    const statuses = await getMigrationStatuses(pool, directory)
    assert.equal(statuses.find((item) => item.identifier === '001_test.sql')?.status,
      'checksum_mismatch')
    assert.equal(statuses.find((item) => item.identifier === '999_unknown.sql')?.status,
      'missing_repository_file')
  } finally {
    await rm(directory, { recursive: true, force: true })
  }
})

test('prepares only the outer transaction boundary and preserves PL/pgSQL', () => {
  const original = [
    'BEGIN;',
    'DO $$',
    'BEGIN',
    '  PERFORM 1;',
    'END',
    '$$;',
    'COMMIT;',
  ].join('\n')
  const prepared = prepareMigrationSql(
    original,
    '006_test.sql',
  )
  assert.equal((prepared.match(/BEGIN/g) ?? []).length, 1)
  assert.match(prepared, /DO \$/)
  assert.match(prepared, /BEGIN\n  PERFORM 1;/)
})

test('ledger contract rejects a missing required column', async () => {
  const client = {
    async query(sql: string) {
      if (sql.includes('pg_catalog.pg_class')) {
        return { rows: [{ exists: true }], rowCount: 1 }
      }
      if (sql.includes('information_schema.columns')) {
        return {
          rows: [
            { column_name: 'identifier', data_type: 'text', is_nullable: 'NO' },
            { column_name: 'version', data_type: 'text', is_nullable: 'NO' },
          ],
          rowCount: 2,
        }
      }
      throw new Error(`Unexpected ledger query: ${sql}`)
    },
  } as unknown as PoolClient
  await assert.rejects(
    () => validateLedgerContract(client),
    /missing column checksum_sha256/,
  )
})

test('ledger contract rejects a constraint name with the wrong expression', async () => {
  const client = {
    async query(sql: string) {
      if (sql.includes('pg_catalog.pg_class')) {
        return { rows: [{ exists: true }], rowCount: 1 }
      }
      if (sql.includes('information_schema.columns')) {
        return {
          rows: [
            { column_name: 'identifier', data_type: 'text', is_nullable: 'NO' },
            { column_name: 'version', data_type: 'text', is_nullable: 'NO' },
            { column_name: 'checksum_sha256', data_type: 'character', character_maximum_length: 64, column_default: null, is_nullable: 'NO' },
            { column_name: 'executed_at', data_type: 'timestamp with time zone', character_maximum_length: null, column_default: 'now()', is_nullable: 'NO' },
            { column_name: 'execution_status', data_type: 'text', is_nullable: 'NO' },
          ],
          rowCount: 5,
        }
      }
      if (sql.includes('pg_constraint c') && sql.includes('contype =') &&
          sql.includes('pg_get_constraintdef')) {
        return {
          rows: [
            { conname: 'schema_migrations_identifier_check', definition: "CHECK ((identifier = 'wrong'::text))", convalidated: true },
            { conname: 'schema_migrations_version_check', definition: "CHECK ((version <> ''::text))", convalidated: true },
            { conname: 'schema_migrations_checksum_check', definition: "CHECK ((checksum_sha256 ~ '^[0-9a-f]{64}$'::text))", convalidated: true },
            { conname: 'schema_migrations_execution_status_check', definition: "CHECK ((execution_status = 'applied'::text))", convalidated: true },
          ],
          rowCount: 4,
        }
      }
      if (sql.includes('pg_constraint c') && sql.includes('contype =')) {
        return { rows: [{ primary_column: 'identifier' }], rowCount: 1 }
      }
      throw new Error(`Unexpected ledger query: ${sql}`)
    },
  } as unknown as PoolClient
  await assert.rejects(
    () => validateLedgerContract(client),
    /constraint/,
  )
})

test('checksum changes with SQL and whitespace bytes', async () => {
  const directory = await withTempMigrations([
    { name: '001_test.sql', sql: 'BEGIN; SELECT 1; COMMIT;' },
  ])
  try {
    const first = (await listMigrations(directory))[0]
    await writeFile(join(directory, '001_test.sql'), 'BEGIN;\nSELECT 1;\nCOMMIT;', 'utf8')
    const second = (await listMigrations(directory))[0]
    assert.notEqual(first.checksum, second.checksum)
  } finally {
    await rm(directory, { recursive: true, force: true })
  }
})

test('migration connection error preserves original and cleanup errors', () => {
  const original = new Error('Migration SQL failed')
  const rollback = new Error('Rollback failed')
  const error = new MigrationConnectionError(original, [rollback])
  assert.equal(error.reusable, false)
  assert.equal(error.originalError, original)
  assert.deepEqual(error.cleanupErrors, [rollback])
  assert.equal(error.cause, original)
})

test('unlock helper verifies successful and false unlock results', async () => {
  const success = {
    async query() {
      return { rows: [{ unlocked: true }], rowCount: 1 }
    },
  } as unknown as PoolClient
  const failure = {
    async query() {
      return { rows: [{ unlocked: false }], rowCount: 1 }
    },
  } as unknown as PoolClient
  assert.deepEqual(await unlockMigrationLock(success), {
    unlocked: true,
    cleanupRequired: false,
  })
  assert.deepEqual(await unlockMigrationLock(failure), {
    unlocked: false,
    cleanupRequired: true,
  })
})

test('Pool wrapper releases an internally acquired client on success', async () => {
  const directory = await withTempMigrations([
    { name: '001_test.sql', sql: 'BEGIN; CREATE TABLE test_ok (id int); COMMIT;' },
  ])
  let released = 0
  let destroyed = 0
  const client = {
    connect: () => {
      throw new Error('PoolClient must not call connect()')
    },
    release: (error?: Error) => {
      released += 1
      if (error) destroyed += 1
    },
    async query(sql: string) {
      if (sql.includes('pg_advisory_lock')) return { rows: [{ locked: true }], rowCount: 1 }
      if (sql.includes('pg_catalog.pg_class')) return { rows: [{ exists: false }], rowCount: 1 }
      if (sql.includes('pg_catalog.pg_tables')) return { rows: [{ exists: false }], rowCount: 1 }
      if (sql === 'BEGIN') return { rows: [], rowCount: 0 }
      if (sql.includes('CREATE TABLE')) return { rows: [], rowCount: 0 }
      if (sql.includes('INSERT INTO schema_migrations')) return { rows: [{ identifier: '001_test.sql' }], rowCount: 1 }
      if (sql === 'COMMIT') return { rows: [], rowCount: 0 }
      if (sql.includes('pg_advisory_unlock')) return { rows: [{ unlocked: true }], rowCount: 1 }
      if (sql.includes('ROLLBACK')) return { rows: [], rowCount: 0 }
      throw new Error(`Unexpected query: ${sql}`)
    },
  } as unknown as PoolClient
  const pool = {
    async connect() {
      return client
    },
  } as unknown as Pool
  try {
    const result = await applyMigration(pool, directory, '001_test.sql')
    assert.equal(result, 'applied')
    assert.equal(released, 1)
    assert.equal(destroyed, 0)
  } finally {
    await rm(directory, { recursive: true, force: true })
  }
})

test('failed lock cleanup destroys internally acquired client', async () => {
  const directory = await withTempMigrations([
    { name: '001_test.sql', sql: 'BEGIN; SELECT 1; COMMIT;' },
  ])
  let released = 0
  let destroyed = 0
  const client = {
    release: (error?: Error) => {
      released += 1
      if (error) destroyed += 1
    },
    async query(sql: string) {
      if (sql.includes('pg_advisory_lock')) {
        throw new Error('Advisory lock acquisition failed')
      }
      throw new Error(`Unexpected query: ${sql}`)
    },
  } as unknown as PoolClient
  const pool = {
    async connect() {
      return client
    },
  } as unknown as Pool
  try {
    await assert.rejects(
      () => applyMigration(pool, directory, '001_test.sql'),
      (error: unknown) =>
        error instanceof MigrationConnectionError &&
        error.originalError instanceof Error &&
        error.originalError.message.includes('Advisory lock acquisition failed'),
    )
    assert.equal(released, 1)
    assert.equal(destroyed, 1)
  } finally {
    await rm(directory, { recursive: true, force: true })
  }
})

test('applying 001 is rejected for an empty ledger with existing application tables', async () => {
  const directory = await withTempMigrations([
    { name: '001_test.sql', sql: 'BEGIN; SELECT 1; COMMIT;' },
  ])
  const statements: string[] = []
  let releaseCalls = 0
  const client = {
    connect: () => {
      throw new Error('Caller-owned PoolClient must not call connect().')
    },
    release: () => {
      releaseCalls += 1
    },
    async query(sql: string) {
      statements.push(sql)
      if (sql.includes('pg_advisory_lock')) return { rows: [], rowCount: 0 }
      if (sql.includes('pg_catalog.pg_class')) {
        return { rows: [{ exists: true }], rowCount: 1 }
      }
      if (sql.includes('pg_catalog.pg_tables')) {
        return { rows: [{ exists: true }], rowCount: 1 }
      }
      if (sql.includes('COUNT(*)::text AS count')) {
        return { rows: [{ count: '0' }], rowCount: 1 }
      }
      if (sql.includes('pg_advisory_unlock')) {
        return { rows: [{ unlocked: true }], rowCount: 1 }
      }
      throw new Error(`Unexpected legacy-safety query: ${sql}`)
    },
  } as unknown as PoolClient
  try {
    await assert.rejects(
      () => executeMigrationOnClient(client, directory, '001_test.sql'),
      /Legacy database/,
    )
    assert.equal(
      statements.some((sql) => /\bBEGIN\b/i.test(sql) && sql.trim() === 'BEGIN'),
      false,
    )
    assert.equal(releaseCalls, 0)
  } finally {
    await rm(directory, { recursive: true, force: true })
  }
})
