import { createHash, randomBytes } from 'node:crypto'
import type { Pool } from 'pg'
import { withTransaction } from './auditLog.js'
import { insertAuditEvent } from './auditLog.js'

export type AccountAccessPurpose = 'activation' | 'password_reset'

export interface GeneratedAccountAccessLink {
  purpose: AccountAccessPurpose
  link: string
  expiresAt: string
}

export type AccountAccessLinkResult =
  | { kind: 'not_found' }
  | { kind: 'inactive' }
  | { kind: 'generated'; value: GeneratedAccountAccessLink }

export function hashAccountAccessToken(token: string): string {
  return createHash('sha256').update(token).digest('hex')
}

export function isAccountAccessToken(value: unknown): value is string {
  return typeof value === 'string' && /^[A-Za-z0-9_-]{43}$/.test(value)
}

export async function generateAccountAccessLink(
  database: Pool,
  userId: string,
  webOrigin: string,
): Promise<AccountAccessLinkResult> {
  const rawToken = randomBytes(32).toString('base64url')
  const tokenHash = hashAccountAccessToken(rawToken)

  return withTransaction(database, async (client) => {
    const userResult = await client.query<{ id: string; status: string }>(
      'SELECT id, status FROM users WHERE id = $1 FOR UPDATE',
      [userId],
    )
    const user = userResult.rows[0]

    if (!user) return { kind: 'not_found' }
    if (user.status !== 'active') return { kind: 'inactive' }

    const accountResult = await client.query<{ user_id: string }>(
      'SELECT user_id FROM auth_accounts WHERE user_id = $1',
      [userId],
    )
    const purpose: AccountAccessPurpose = accountResult.rows.length
      ? 'password_reset'
      : 'activation'

    await client.query(
      `UPDATE account_access_tokens
       SET used_at = NOW()
       WHERE user_id = $1 AND used_at IS NULL`,
      [userId],
    )
    const tokenResult = await client.query<{ expires_at: Date }>(
      `INSERT INTO account_access_tokens (
         token_hash, user_id, purpose, expires_at
       )
       VALUES ($1, $2, $3, NOW() + INTERVAL '1 hour')
       RETURNING expires_at`,
      [tokenHash, userId, purpose],
    )
    const link = new URL('/account-access', webOrigin)
    link.searchParams.set('token', rawToken)

    return {
      kind: 'generated',
      value: {
        purpose,
        link: link.toString(),
        expiresAt: tokenResult.rows[0]!.expires_at.toISOString(),
      },
    }
  })
}

export type CompleteAccountAccessResult =
  | { kind: 'invalid' | 'expired' }
  | { kind: 'completed' }

export async function completeAccountAccess(
  database: Pool,
  tokenHash: string,
  passwordHash: string,
): Promise<CompleteAccountAccessResult> {
  return withTransaction(database, async (client) => {
    const tokenResult = await client.query<{
      user_id: string
      purpose: AccountAccessPurpose
      expires_at: Date
      used_at: Date | null
      is_expired: boolean
    }>(
      `SELECT user_id, purpose, expires_at, used_at,
              expires_at <= NOW() AS is_expired
       FROM account_access_tokens
       WHERE token_hash = $1
       FOR UPDATE`,
      [tokenHash],
    )
    const token = tokenResult.rows[0]
    if (!token) {
      await insertAuditEvent(client, {
        eventType: 'account_access.token_invalid',
        actorId: null,
        actorName: 'System',
      })
      return { kind: 'invalid' }
    }
    if (token.used_at) {
      await insertAuditEvent(client, {
        eventType: 'account_access.token_reused',
        actorId: null,
        actorName: 'System',
        targetType: 'account_access',
        targetId: token.user_id,
      })
      return { kind: 'invalid' }
    }
    if (token.is_expired) {
      await insertAuditEvent(client, {
        eventType: 'account_access.token_expired',
        actorId: null,
        actorName: 'System',
        targetType: 'account_access',
        targetId: token.user_id,
      })
      return { kind: 'expired' }
    }

    const userResult = await client.query<{ id: string }>(
      `SELECT id
       FROM users
       WHERE id = $1 AND status = 'active'
       FOR UPDATE`,
      [token.user_id],
    )
    if (!userResult.rows[0]) {
      await insertAuditEvent(client, {
        eventType: 'account_access.token_invalid',
        actorId: null,
        actorName: 'System',
        targetType: 'account_access',
        targetId: token.user_id,
      })
      return { kind: 'invalid' }
    }

    const consumed = await client.query(
      `UPDATE account_access_tokens
       SET used_at = NOW()
       WHERE token_hash = $1 AND used_at IS NULL`,
      [tokenHash],
    )
    if (consumed.rowCount !== 1) {
      await insertAuditEvent(client, {
        eventType: 'account_access.token_reused',
        actorId: null,
        actorName: 'System',
        targetType: 'account_access',
        targetId: token.user_id,
      })
      return { kind: 'invalid' }
    }

    const accountResult = token.purpose === 'activation'
      ? await client.query(
          `INSERT INTO auth_accounts (user_id, password_hash)
           VALUES ($1, $2)
           ON CONFLICT (user_id) DO NOTHING
           RETURNING user_id`,
          [token.user_id, passwordHash],
        )
      : await client.query(
          `UPDATE auth_accounts
           SET password_hash = $2
           WHERE user_id = $1
           RETURNING user_id`,
          [token.user_id, passwordHash],
        )

    if (accountResult.rows.length !== 1) {
      await insertAuditEvent(client, {
        eventType: 'account_access.token_invalid',
        actorId: null,
        actorName: 'System',
        targetType: 'account_access',
        targetId: token.user_id,
      })
      return { kind: 'invalid' }
    }

    await insertAuditEvent(client, {
      eventType: token.purpose === 'activation'
        ? 'account_access.activation_completed'
        : 'account_access.password_reset_completed',
      actorId: null,
      actorName: 'System',
      targetType: 'account_access',
      targetId: token.user_id,
    })

    return { kind: 'completed' }
  })
}
