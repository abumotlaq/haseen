import assert from 'node:assert/strict'
import test from 'node:test'
import type { Pool, PoolClient } from 'pg'
import {
  completeAccountAccess,
  generateAccountAccessLink,
  hashAccountAccessToken,
  isAccountAccessToken,
} from './accountAccess.js'

interface StoredToken {
  userId: string
  purpose: 'activation' | 'password_reset'
  expiresAt: Date
  usedAt: Date | null
}

function createDatabase(initial: {
  status?: string
  accountHash?: string | null
} = {}) {
  let status: string | null = initial.status ?? 'active'
  let accountHash = initial.accountHash ?? null
  let tokens = new Map<string, StoredToken>()
  let tail = Promise.resolve()
  let latestHash: string | null = null

  const pool = {
    async connect() {
      let releaseTransaction: (() => void) | undefined
      let workingTokens = new Map<string, StoredToken>()
      let workingStatus = status
      let workingAccountHash = accountHash
      return {
        async query(sql: string, values: unknown[] = []) {
          const statement = sql.trim()
          const normalized = statement.replace(/\s+/g, ' ')
          if (statement === 'BEGIN') {
            const previous = tail
            tail = new Promise<void>((resolve) => {
              releaseTransaction = resolve
            })
            await previous
            workingTokens = new Map(
              [...tokens].map(([key, value]) => [key, { ...value }]),
            )
            workingStatus = status
            workingAccountHash = accountHash
            return { rows: [], rowCount: 0 }
          }
          if (statement === 'COMMIT') {
            tokens = workingTokens
            status = workingStatus
            accountHash = workingAccountHash
            releaseTransaction?.()
            return { rows: [], rowCount: 0 }
          }
          if (statement === 'ROLLBACK') {
            releaseTransaction?.()
            return { rows: [], rowCount: 0 }
          }
          if (normalized.startsWith('SELECT id, status FROM users')) {
            return workingStatus
              ? { rows: [{ id: values[0], status: workingStatus }], rowCount: 1 }
              : { rows: [], rowCount: 0 }
          }
          if (normalized.startsWith('SELECT user_id FROM auth_accounts')) {
            return workingAccountHash
              ? { rows: [{ user_id: values[0] }], rowCount: 1 }
              : { rows: [], rowCount: 0 }
          }
          if (
            normalized.startsWith('UPDATE account_access_tokens') &&
            normalized.includes('WHERE user_id = $1')
          ) {
            const userId = String(values[0])
            for (const token of workingTokens.values()) {
              if (token.userId === userId && token.usedAt === null) {
                token.usedAt = new Date()
              }
            }
            return { rows: [], rowCount: 1 }
          }
          if (normalized.startsWith('INSERT INTO account_access_tokens')) {
            const [hash, userId, purpose] = values as string[]
            const expiresAt = new Date(Date.now() + 60 * 60 * 1000)
            workingTokens.set(hash, {
              userId,
              purpose: purpose as StoredToken['purpose'],
              expiresAt,
              usedAt: null,
            })
            latestHash = hash
            return { rows: [{ expires_at: expiresAt }], rowCount: 1 }
          }
          if (normalized.startsWith('SELECT user_id, purpose, expires_at')) {
            const token = workingTokens.get(String(values[0]))
            return token
              ? {
                  rows: [{
                    user_id: token.userId,
                    purpose: token.purpose,
                    expires_at: token.expiresAt,
                    used_at: token.usedAt,
                    is_expired: token.expiresAt.getTime() <= Date.now(),
                  }],
                  rowCount: 1,
                }
              : { rows: [], rowCount: 0 }
          }
          if (normalized.startsWith('SELECT id FROM users')) {
            return workingStatus === 'active'
              ? { rows: [{ id: values[0] }], rowCount: 1 }
              : { rows: [], rowCount: 0 }
          }
          if (normalized.startsWith('UPDATE account_access_tokens')) {
            const token = workingTokens.get(String(values[0]))
            if (!token || token.usedAt) return { rows: [], rowCount: 0 }
            token.usedAt = new Date()
            return { rows: [], rowCount: 1 }
          }
          if (normalized.startsWith('INSERT INTO auth_accounts')) {
            if (workingAccountHash) return { rows: [], rowCount: 0 }
            workingAccountHash = String(values[1])
            return { rows: [{ user_id: values[0] }], rowCount: 1 }
          }
          if (normalized.startsWith('UPDATE auth_accounts')) {
            if (!workingAccountHash) return { rows: [], rowCount: 0 }
            workingAccountHash = String(values[1])
            return { rows: [{ user_id: values[0] }], rowCount: 1 }
          }
          if (normalized.startsWith('INSERT INTO audit_logs')) {
            return { rows: [{ id: values[0] }], rowCount: 1 }
          }
          throw new Error(`Unexpected account access query: ${statement}`)
        },
        release() {},
      } as unknown as PoolClient
    },
  }
  return {
    pool: pool as unknown as Pool,
    get accountHash() { return accountHash },
    get tokenCount() { return tokens.size },
    get latestHash() { return latestHash },
    setStatus(value: string | null) { status = value },
    expireLatestToken() {
      if (latestHash) {
        const token = tokens.get(latestHash)
        if (token) token.expiresAt = new Date(0)
      }
    },
    getToken(hash: string) { return tokens.get(hash) },
  }
}

function tokenFromLink(link: string): string {
  const token = new URL(link).searchParams.get('token')
  assert.ok(token)
  return token
}

test('generates a hashed activation token only for an active profile', async () => {
  const database = createDatabase()
  const generated = await generateAccountAccessLink(
    database.pool,
    'user-1',
    'https://haseen.example',
  )
  assert.equal(generated.kind, 'generated')
  if (generated.kind !== 'generated') return

  const rawToken = tokenFromLink(generated.value.link)
  const hash = hashAccountAccessToken(rawToken)
  assert.equal(generated.value.purpose, 'activation')
  assert.equal(database.getToken(hash)?.purpose, 'activation')
  assert.equal(database.getToken(rawToken), undefined)
  assert.equal(isAccountAccessToken(rawToken), true)
  assert.match(generated.value.link, /^https:\/\/haseen\.example\/account-access\?token=/)

  const completed = await completeAccountAccess(database.pool, hash, 'bcrypt-hash')
  assert.deepEqual(completed, { kind: 'completed' })
  assert.equal(database.accountHash, 'bcrypt-hash')
  assert.ok(database.getToken(hash)?.usedAt)
})

test('generates reset links for provisioned users and invalidates prior links', async () => {
  const database = createDatabase({ accountHash: 'previous-hash' })
  const first = await generateAccountAccessLink(
    database.pool,
    'user-1',
    'https://haseen.example',
  )
  assert.equal(first.kind, 'generated')
  if (first.kind !== 'generated') return
  const firstHash = hashAccountAccessToken(tokenFromLink(first.value.link))

  const second = await generateAccountAccessLink(
    database.pool,
    'user-1',
    'https://haseen.example',
  )
  assert.equal(second.kind, 'generated')
  if (second.kind !== 'generated') return
  const secondHash = hashAccountAccessToken(tokenFromLink(second.value.link))
  assert.equal(second.value.purpose, 'password_reset')
  assert.ok(database.getToken(firstHash)?.usedAt)

  assert.deepEqual(
    await completeAccountAccess(database.pool, firstHash, 'not-used'),
    { kind: 'invalid' },
  )
  assert.deepEqual(
    await completeAccountAccess(database.pool, secondHash, 'new-bcrypt-hash'),
    { kind: 'completed' },
  )
  assert.equal(database.accountHash, 'new-bcrypt-hash')
})

test('rejects expired tokens and never issues links for inactive profiles', async () => {
  const database = createDatabase()
  const generated = await generateAccountAccessLink(
    database.pool,
    'user-1',
    'https://haseen.example',
  )
  assert.equal(generated.kind, 'generated')
  if (generated.kind !== 'generated') return
  const hash = hashAccountAccessToken(tokenFromLink(generated.value.link))
  database.expireLatestToken()
  assert.deepEqual(
    await completeAccountAccess(database.pool, hash, 'new-hash'),
    { kind: 'expired' },
  )

  database.setStatus('inactive')
  assert.deepEqual(
    await generateAccountAccessLink(
      database.pool,
      'user-2',
      'https://haseen.example',
    ),
    { kind: 'inactive' },
  )

  const inactiveAtUse = createDatabase()
  const activeLink = await generateAccountAccessLink(
    inactiveAtUse.pool,
    'user-1',
    'https://haseen.example',
  )
  assert.equal(activeLink.kind, 'generated')
  if (activeLink.kind !== 'generated') return
  inactiveAtUse.setStatus('inactive')
  assert.deepEqual(
    await completeAccountAccess(
      inactiveAtUse.pool,
      hashAccountAccessToken(tokenFromLink(activeLink.value.link)),
      'must-not-be-stored',
    ),
    { kind: 'invalid' },
  )
  assert.equal(inactiveAtUse.accountHash, null)
})

test('serializes concurrent token consumption so a token succeeds only once', async () => {
  const database = createDatabase()
  const generated = await generateAccountAccessLink(
    database.pool,
    'user-1',
    'https://haseen.example',
  )
  assert.equal(generated.kind, 'generated')
  if (generated.kind !== 'generated') return
  const hash = hashAccountAccessToken(tokenFromLink(generated.value.link))

  const outcomes = await Promise.all([
    completeAccountAccess(database.pool, hash, 'first-hash'),
    completeAccountAccess(database.pool, hash, 'second-hash'),
  ])
  assert.equal(outcomes.filter((result) => result.kind === 'completed').length, 1)
  assert.equal(outcomes.filter((result) => result.kind === 'invalid').length, 1)
})

test('rejects invalid token formats before any database operation', () => {
  assert.equal(isAccountAccessToken('not-a-token'), false)
  assert.equal(isAccountAccessToken('a'.repeat(42)), false)
  assert.equal(isAccountAccessToken('a'.repeat(43)), true)
})
