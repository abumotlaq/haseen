import { resolve } from 'node:path'
import { stdin, stdout } from 'node:process'
import { createInterface } from 'node:readline/promises'
import { pool } from './db.js'
import { assertDisposableMigrationTarget } from './databaseTargetSafety.js'
import {
  executeMigrationOnClient,
  getMigrationStatuses,
  verifyMigrationIntegrity,
  MigrationConnectionError,
} from './migrationRunner.js'

async function run(): Promise<void> {
  const action = process.argv[2] ?? 'status'
  const identifier = process.argv[3]
  const migrationsDirectory = resolve(process.cwd(), 'migrations')

  if (action === 'status') {
    const statuses = await getMigrationStatuses(pool, migrationsDirectory)
    for (const status of statuses) {
      console.log(
        `${status.identifier}: ${status.status}${status.appliedAt ? ` (${status.appliedAt})` : ''}`,
      )
    }
    return
  }
  if (action === 'verify') {
    const client = await pool.connect()
    let statuses
    try {
      statuses = await verifyMigrationIntegrity(client, migrationsDirectory)
    } catch (error) {
      client.release()
      throw error
    }
    client.release()
    const issues = statuses.filter((status) =>
      status.status !== 'applied',
    )
    for (const status of statuses) {
      console.log(
        `${status.identifier}: ${status.status}${status.message ? ` (${status.message})` : ''}`,
      )
    }
    if (issues.length > 0) {
      throw new Error(
        `Migration verification failed with ${issues.length} issue(s).`,
      )
    }
    return
  }

  if (action !== 'apply' || !identifier) {
    throw new Error('Usage: tsx src/runMigration.ts status | apply <migration.sql>')
  }

  if (!stdin.isTTY) throw new Error('Migration requires interactive confirmation.')
  const client = await pool.connect()
  let result: 'applied' | 'already_applied' | 'checksum_mismatch'
  let operationError: unknown
  try {
  const target = await assertDisposableMigrationTarget(client)

  const terminal = createInterface({ input: stdin, output: stdout })
  try {
    const targetLabel =
      `${target.databaseName}@${target.serverAddress}`
    const confirmation = await terminal.question(
      `Type APPLY MIGRATION ${identifier} ON ${targetLabel}: `,
    )
    if (confirmation !== `APPLY MIGRATION ${identifier} ON ${targetLabel}`) {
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
    migrationsDirectory,
    identifier,
  )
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
  console.log(`Migration ${identifier}: ${result}`)
}

void run()
  .catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : 'Migration failed.')
    process.exitCode = 1
  })
  .finally(async () => {
    await pool.end()
  })
