import bcrypt from 'bcryptjs'
import { createInterface } from 'node:readline/promises'
import { stdin, stdout } from 'node:process'
import { pool } from './db.js'
import { assertLoopbackPostgresTarget } from './databaseTargetSafety.js'

function readHidden(question: string): Promise<string> {
  if (!stdin.isTTY) {
    throw new Error('Account provisioning requires an interactive terminal.')
  }

  return new Promise((resolve, reject) => {
    let value = ''
    stdout.write(question)
    stdin.setRawMode(true)
    stdin.resume()

    function finish(error?: Error) {
      stdin.off('data', handleInput)
      stdin.setRawMode(false)
      stdout.write('\n')
      if (error) reject(error)
      else resolve(value)
    }

    function handleInput(chunk: Buffer | string) {
      const input = String(chunk)
      if (input === '\u0003') {
        finish(new Error('Account provisioning cancelled.'))
      } else if (input === '\r' || input === '\n') {
        finish()
      } else if (input === '\u007f' || input === '\b') {
        value = value.slice(0, -1)
      } else {
        value += input
      }
    }

    stdin.on('data', handleInput)
  })
}

async function provisionAccount(): Promise<void> {
  const configuredHost = process.env.DB_HOST ?? 'localhost'
  if (
    process.env.NODE_ENV !== 'development' ||
    !['localhost', '127.0.0.1', '::1'].includes(configuredHost)
  ) {
    throw new Error(
      'Account provisioning is restricted to a local development database.',
    )
  }

  const terminal = createInterface({ input: stdin, output: stdout })

  try {
    const targetConfirmation = await terminal.question(
      'Verify this is the intended local development database, then type PROVISION AUTH ACCOUNT: ',
    )
    if (targetConfirmation !== 'PROVISION AUTH ACCOUNT') {
      throw new Error('Provisioning target was not confirmed.')
    }

    await assertLoopbackPostgresTarget(pool)

    const email = (await terminal.question('Existing active user email: '))
      .trim()
      .toLowerCase()
    terminal.close()
    const password = await readHidden('New password (12-128 characters): ')
    const confirmation = await readHidden('Confirm password: ')

    if (
      !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ||
      password.length < 12 ||
      Buffer.byteLength(password, 'utf8') > 72 ||
      password !== confirmation
    ) {
      throw new Error(
        'Provide a valid email and matching password of 12-72 UTF-8 bytes.',
      )
    }

    const userResult = await pool.query<{ id: string }>(
      `SELECT id
       FROM users
       WHERE LOWER(email) = $1 AND status = 'active'`,
      [email],
    )
    const user = userResult.rows[0]
    if (!user) {
      throw new Error('No active application user matches that email.')
    }

    const passwordHash = await bcrypt.hash(password, 12)
    await pool.query(
      `INSERT INTO auth_accounts (user_id, password_hash)
       VALUES ($1, $2)`,
      [user.id, passwordHash],
    )

    console.log('Authentication account provisioned.')
  } finally {
    terminal.close()
    await pool.end()
  }
}

void provisionAccount().catch((error: unknown) => {
  console.error(
    error instanceof Error
      ? error.message
      : 'Account provisioning failed.',
  )
  process.exitCode = 1
})
