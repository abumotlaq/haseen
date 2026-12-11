import { resolve } from 'node:path'
import { createInterface } from 'node:readline/promises'
import { stdin, stdout } from 'node:process'
import { pool } from './db.js'
import { assertDisposableMigrationTarget } from './databaseTargetSafety.js'
import {
  executeMigrationOnClient,
  MigrationConnectionError,
} from './migrationRunner.js'

async function runAuthMigration(): Promise<void> {
  if (!stdin.isTTY) {
    throw new Error('Migration requires interactive target confirmation.')
  }
  const client = await pool.connect()
  let target
  let result
  let operationError: unknown
  try {
  target = await assertDisposableMigrationTarget(client)

  const terminal = createInterface({ input: stdin, output: stdout })
  try {
    const confirmation = await terminal.question(
      `Type APPLY 001_AUTHENTICATION.SQL ON ${target.databaseName}@${target.serverAddress}: `,
    )
    if (confirmation !==
      `APPLY 001_AUTHENTICATION.SQL ON ${target.databaseName}@${target.serverAddress}`) {
      throw new Error('Migration target was not confirmed.')
    }
  } finally {
    terminal.close()
  }
  const recheck = await assertDisposableMigrationTarget(client)
  if (
    recheck.databaseName !== target.databaseName ||
    recheck.serverAddress !== target.serverAddress
  ) {
    throw new Error('Database target changed during migration confirmation.')
  }
  result = await executeMigrationOnClient(
    client,
    resolve(process.cwd(), 'migrations'),
    '001_authentication.sql',
  )
  console.log(`Authentication migration: ${result}`)
  } catch (error) {
    operationError = error
    throw error
  } finally {
    if (operationError instanceof MigrationConnectionError) {
      client.release(operationError)
    } else {
      client.release()
    }
  }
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
