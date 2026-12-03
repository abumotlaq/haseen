import { createInterface } from 'node:readline/promises'
import { stdin, stdout } from 'node:process'
import { pool } from './db.js'
import { bootstrapSystemAdmin } from './systemAdminBootstrap.js'

async function runBootstrap(): Promise<void> {
  if (
    !['development', 'production'].includes(process.env.NODE_ENV ?? '') ||
    process.env.ALLOW_SYSTEM_ADMIN_BOOTSTRAP !== '1' ||
    !stdin.isTTY
  ) {
    throw new Error(
      'Bootstrap requires NODE_ENV=development or production, ALLOW_SYSTEM_ADMIN_BOOTSTRAP=1, and an interactive terminal.',
    )
  }

  const terminal = createInterface({ input: stdin, output: stdout })
  try {
    const email = (await terminal.question('Existing active account email: '))
      .trim()
      .toLowerCase()
    const operatorName = (await terminal.question('Operator attribution: '))
      .trim()
    const reason = (await terminal.question('Bootstrap reason: ')).trim()
    if (
      !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ||
      operatorName.length < 2 ||
      operatorName.length > 120 ||
      Array.from(reason).length < 10 ||
      Array.from(reason).length > 1000
    ) {
      throw new Error(
        'Provide a valid email, operator attribution, and a reason of 10-1000 characters.',
      )
    }

    const targetResult = await pool.query<{
      database_name: string
      server_address: string | null
    }>(
      `SELECT current_database() AS database_name,
              inet_server_addr()::text AS server_address`,
    )
    const target = targetResult.rows[0]
    if (!target) throw new Error('Could not identify the PostgreSQL target.')

    const targetLabel =
      `${target.database_name}@${target.server_address ?? 'local-socket'}`
    const confirmation = await terminal.question(
      `To promote ${email} on ${targetLabel}, type PROMOTE SYSTEM_ADMIN ${email} ON ${targetLabel}: `,
    )
    if (confirmation !== `PROMOTE SYSTEM_ADMIN ${email} ON ${targetLabel}`) {
      throw new Error('System administrator target was not confirmed.')
    }

    const result = await bootstrapSystemAdmin(pool, {
      email,
      operatorName,
      reason,
    })
    if (result.kind === 'user_not_found') {
      throw new Error('No active account with authentication exists for that email.')
    }
    if (result.kind === 'system_admin_role_not_found') {
      throw new Error('SYSTEM_ADMIN role is missing; apply the required migration first.')
    }
    console.log(`SYSTEM_ADMIN bootstrap completed for ${result.userId}.`)
  } finally {
    terminal.close()
    await pool.end()
  }
}

void runBootstrap().catch((error: unknown) => {
  console.error(
    error instanceof Error ? error.message : 'SYSTEM_ADMIN bootstrap failed.',
  )
  process.exitCode = 1
})
