import assert from 'node:assert/strict'
import test from 'node:test'
import type { Pool } from 'pg'
import {
  assertDisposableMigrationTarget,
  isLoopbackPostgresAddress,
} from './databaseTargetSafety.js'

test('accepts IPv4 and IPv6 PostgreSQL loopback addresses, with or without CIDR prefixes', () => {
  assert.equal(isLoopbackPostgresAddress('127.0.0.1'), true)
  assert.equal(isLoopbackPostgresAddress('127.0.0.1/32'), true)
  assert.equal(isLoopbackPostgresAddress('127.23.4.5'), true)
  assert.equal(isLoopbackPostgresAddress('127.23.4.5/8'), true)
  assert.equal(isLoopbackPostgresAddress('::1'), true)
  assert.equal(isLoopbackPostgresAddress('::1/128'), true)
})

test('accepts IPv4-mapped IPv6 only when the embedded IPv4 address is loopback', () => {
  assert.equal(isLoopbackPostgresAddress('::ffff:127.0.0.1'), true)
  assert.equal(isLoopbackPostgresAddress('::ffff:127.0.0.1/128'), true)
  assert.equal(isLoopbackPostgresAddress('::ffff:7f00:1'), true)
  assert.equal(
    isLoopbackPostgresAddress('0:0:0:0:0:ffff:7f00:1/128'),
    true,
  )
  assert.equal(isLoopbackPostgresAddress('::ffff:192.168.1.10'), false)
  assert.equal(isLoopbackPostgresAddress('::ffff:8.8.8.8'), false)
})

test('rejects LAN, public, malformed, and ambiguous PostgreSQL addresses', () => {
  assert.equal(isLoopbackPostgresAddress('192.168.1.10'), false)
  assert.equal(isLoopbackPostgresAddress('10.0.0.4/32'), false)
  assert.equal(isLoopbackPostgresAddress('8.8.8.8'), false)
  assert.equal(isLoopbackPostgresAddress('::ffff:192.168.1.10/128'), false)
  assert.equal(isLoopbackPostgresAddress('127.0.0.1/33'), false)
  assert.equal(isLoopbackPostgresAddress('127.0.0.1/0'), false)
  assert.equal(isLoopbackPostgresAddress('::1/129'), false)
  assert.equal(isLoopbackPostgresAddress('::1/64'), false)
  assert.equal(isLoopbackPostgresAddress('::ffff:127.0.0.1/96'), false)
  assert.equal(isLoopbackPostgresAddress('::1/not-a-prefix'), false)
  assert.equal(isLoopbackPostgresAddress('::1/128/128'), false)
  assert.equal(isLoopbackPostgresAddress('127.localhost.example'), false)
  assert.equal(isLoopbackPostgresAddress('localhost'), false)
  assert.equal(isLoopbackPostgresAddress('2001:db8::1'), false)
  assert.equal(isLoopbackPostgresAddress(null), false)
  assert.equal(isLoopbackPostgresAddress(undefined), false)
})

test('rejects production and requires explicit disposable target opt-in', async () => {
  const original = {
    NODE_ENV: process.env.NODE_ENV,
    ALLOW: process.env.ALLOW_DISPOSABLE_DATABASE_MIGRATION,
    NAME: process.env.DISPOSABLE_MIGRATION_DB_NAME,
  }
  try {
    process.env.NODE_ENV = 'production'
    await assert.rejects(
      () => assertDisposableMigrationTarget({} as Pool),
      /refuses production/,
    )
    process.env.NODE_ENV = 'development'
    delete process.env.ALLOW_DISPOSABLE_DATABASE_MIGRATION
    await assert.rejects(
      () => assertDisposableMigrationTarget({} as Pool),
      /explicitly disposable/,
    )
  } finally {
    if (original.NODE_ENV === undefined) delete process.env.NODE_ENV
    else process.env.NODE_ENV = original.NODE_ENV
    if (original.ALLOW === undefined) delete process.env.ALLOW_DISPOSABLE_DATABASE_MIGRATION
    else process.env.ALLOW_DISPOSABLE_DATABASE_MIGRATION = original.ALLOW
    if (original.NAME === undefined) delete process.env.DISPOSABLE_MIGRATION_DB_NAME
    else process.env.DISPOSABLE_MIGRATION_DB_NAME = original.NAME
  }
})

test('requires exact database name and loopback server address', async () => {
  const original = {
    NODE_ENV: process.env.NODE_ENV,
    ALLOW: process.env.ALLOW_DISPOSABLE_DATABASE_MIGRATION,
    NAME: process.env.DISPOSABLE_MIGRATION_DB_NAME,
  }
  const pool = {
    async query() {
      return {
        rows: [{
          database_name: 'wrong_database',
          server_address: '127.0.0.1',
        }],
        rowCount: 1,
      }
    },
  } as unknown as Pool
  try {
    process.env.NODE_ENV = 'development'
    process.env.ALLOW_DISPOSABLE_DATABASE_MIGRATION = '1'
    process.env.DISPOSABLE_MIGRATION_DB_NAME = 'test_database'
    await assert.rejects(
      () => assertDisposableMigrationTarget(pool),
      /does not match/,
    )
  } finally {
    if (original.NODE_ENV === undefined) delete process.env.NODE_ENV
    else process.env.NODE_ENV = original.NODE_ENV
    if (original.ALLOW === undefined) delete process.env.ALLOW_DISPOSABLE_DATABASE_MIGRATION
    else process.env.ALLOW_DISPOSABLE_DATABASE_MIGRATION = original.ALLOW
    if (original.NAME === undefined) delete process.env.DISPOSABLE_MIGRATION_DB_NAME
    else process.env.DISPOSABLE_MIGRATION_DB_NAME = original.NAME
  }
})
