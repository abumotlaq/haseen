import { readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { createInterface } from 'node:readline/promises'
import { stdin, stdout } from 'node:process'
import { pool } from './db.js'
import { assertLoopbackPostgresTarget } from './databaseTargetSafety.js'

async function runAuthMigration(): Promise<void> {
  const configuredHost = process.env.DB_HOST ?? 'localhost'
  if (
    process.env.NODE_ENV !== 'development' ||
    process.env.ALLOW_AUTH_MIGRATION !== '1' ||
    !['localhost', '127.0.0.1', '::1'].includes(configuredHost)
  ) {
    throw new Error(
      'Migration requires NODE_ENV=development, ALLOW_AUTH_MIGRATION=1, and a local DB_HOST.',
    )
  }

  if (!stdin.isTTY) {
    throw new Error('Migration requires interactive target confirmation.')
  }

  const terminal = createInterface({ input: stdin, output: stdout })
  try {
    const confirmation = await terminal.question(
      'Verify this is the intended local development database, then type APPLY AUTHENTICATION MIGRATION: ',
    )
    if (confirmation !== 'APPLY AUTHENTICATION MIGRATION') {
      throw new Error('Migration target was not confirmed.')
    }
  } finally {
    terminal.close()
  }

  await assertLoopbackPostgresTarget(pool)

  const migrationPath = resolve(
    process.cwd(),
    'migrations/001_authentication.sql',
  )
  const migration = await readFile(migrationPath, 'utf8')
  await pool.query(migration)
  console.log('Authentication migration applied.')
}

void runAuthMigration()
  .catch((error: unknown) => {
    console.error(
      error instanceof Error ? error.message : 'Migration failed.',
    )
    process.exitCode = 1
  })
  .finally(async () => {
    await pool.end()
  })
