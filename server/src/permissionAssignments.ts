import type { PoolClient } from 'pg'
import { loadEffectivePermissions } from './effectivePermissions.js'

export type PermissionGrantAuthorization =
  | { kind: 'allowed' }
  | {
      kind:
        | 'actor_not_found'
        | 'target_user_not_found'
        | 'role_not_found'
        | 'forbidden'
        | 'already_effective'
    }

export async function authorizePermissionGrant(
  client: PoolClient,
  actorId: string,
  targetUserId: string,
  permissionId: string,
): Promise<PermissionGrantAuthorization> {
  if (actorId === targetUserId) {
    return { kind: 'forbidden' }
  }

  const userIds = [...new Set([actorId, targetUserId])].sort()
  const usersResult = await client.query<{
    id: string
    role: string
    status: 'active' | 'inactive'
  }>(
    `SELECT id, role, status
     FROM users
     WHERE id = ANY($1::text[])
     ORDER BY id
     FOR UPDATE`,
    [userIds],
  )
  const actor = usersResult.rows.find((user) => user.id === actorId)
  if (!actor || actor.status !== 'active') {
    return { kind: 'actor_not_found' }
  }

  const target = usersResult.rows.find((user) => user.id === targetUserId)
  if (!target || target.status !== 'active') {
    return { kind: 'target_user_not_found' }
  }

  const roleNames = [...new Set([actor.role, target.role])].sort()
  const roleResult = await client.query<{ name: string }>(
    `SELECT name
     FROM roles
     WHERE name = ANY($1::text[])
     ORDER BY name
     FOR UPDATE`,
    [roleNames],
  )
  const lockedRoles = new Set(roleResult.rows.map((row) => row.name))
  if (!lockedRoles.has(actor.role) || !lockedRoles.has(target.role)) {
    return { kind: 'role_not_found' }
  }

  const actorPermissions = new Set(
    await loadEffectivePermissions(client, actor.id, actor.role),
  )
  if (
    !actorPermissions.has('access-requests.approve') ||
    !actorPermissions.has(permissionId)
  ) {
    return { kind: 'forbidden' }
  }

  const targetPermissions = await loadEffectivePermissions(
    client,
    target.id,
    target.role,
  )
  if (targetPermissions.includes(permissionId)) {
    return { kind: 'already_effective' }
  }

  return { kind: 'allowed' }
}
