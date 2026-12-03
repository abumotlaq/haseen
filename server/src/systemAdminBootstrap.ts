import type { Pool } from 'pg'
import { insertAuditEvent, withTransaction } from './auditLog.js'

export type SystemAdminBootstrapResult =
  | { kind: 'user_not_found' }
  | { kind: 'system_admin_role_not_found' }
  | { kind: 'bootstrapped'; userId: string }

export async function bootstrapSystemAdmin(
  database: Pool,
  input: {
    email: string
    operatorName: string
    reason: string
  },
): Promise<SystemAdminBootstrapResult> {
  const email = input.email.trim().toLowerCase()
  const operatorName = input.operatorName.trim()
  const reason = input.reason.trim()
  if (
    !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ||
    operatorName.length < 2 ||
    operatorName.length > 120 ||
    Array.from(reason).length < 10 ||
    Array.from(reason).length > 1000
  ) {
    throw new Error('Invalid system administrator bootstrap details.')
  }

  return withTransaction(database, async (client) => {
    const userResult = await client.query<{ id: string }>(
      `SELECT users.id
       FROM users
       INNER JOIN auth_accounts ON auth_accounts.user_id = users.id
       WHERE LOWER(users.email) = LOWER($1)
         AND users.status = 'active'
       FOR UPDATE OF users`,
      [email],
    )
    const user = userResult.rows[0]
    if (!user) return { kind: 'user_not_found' }

    const roleResult = await client.query<{ name: string }>(
      `SELECT name
       FROM roles
       WHERE name = 'SYSTEM_ADMIN'
       FOR UPDATE`,
    )
    if (!roleResult.rows[0]) {
      return { kind: 'system_admin_role_not_found' }
    }

    const updated = await client.query<{ id: string }>(
      `UPDATE users
       SET role = 'SYSTEM_ADMIN'
       WHERE id = $1 AND status = 'active'
       RETURNING id`,
      [user.id],
    )
    if (!updated.rows[0]) return { kind: 'user_not_found' }
    await client.query(
      `INSERT INTO role_permissions (role_name, permission_id)
       SELECT 'SYSTEM_ADMIN', id
       FROM permissions
       ON CONFLICT DO NOTHING`,
    )
    await insertAuditEvent(client, {
      eventType: 'system_admin.bootstrap',
      actorId: null,
      actorName: operatorName,
      targetType: 'system_admin',
      targetId: user.id,
      reason,
    })
    return { kind: 'bootstrapped', userId: user.id }
  })
}
