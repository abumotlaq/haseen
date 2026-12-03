import type { PoolClient } from 'pg'
import { loadEffectivePermissions } from './effectivePermissions.js'

export type RoleAssignmentAuthorization =
  | { kind: 'allowed' }
  | {
      kind:
        | 'actor_not_found'
        | 'target_user_not_found'
        | 'role_not_found'
        | 'forbidden'
    }

export async function authorizeRoleAssignment(
  client: PoolClient,
  actorId: string,
  requiredPermission: string,
  requestedRole: string | undefined,
  targetUserId?: string,
  requestedActive = false,
  enforceTargetRoleBoundary = false,
): Promise<RoleAssignmentAuthorization> {
  const userIds = [...new Set(
    targetUserId ? [actorId, targetUserId] : [actorId],
  )].sort()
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

  const targetUser = targetUserId
    ? usersResult.rows.find((user) => user.id === targetUserId)
    : undefined
  if (targetUserId && !targetUser) {
    return { kind: 'target_user_not_found' }
  }

  const targetRole = requestedRole ?? targetUser?.role
  if (!targetRole) {
    return { kind: 'role_not_found' }
  }
  if (targetRole === 'SYSTEM_ADMIN' || targetUser?.role === 'SYSTEM_ADMIN') {
    return { kind: 'forbidden' }
  }

  const roleNames = [...new Set([actor.role, targetRole])].sort()
  const rolesResult = await client.query<{ name: string }>(
    `SELECT name
     FROM roles
     WHERE name = ANY($1::text[])
     ORDER BY name
     FOR UPDATE`,
    [roleNames],
  )
  const lockedRoleNames = new Set(rolesResult.rows.map((row) => row.name))
  if (!lockedRoleNames.has(actor.role) || !lockedRoleNames.has(targetRole)) {
    return { kind: 'role_not_found' }
  }

  const actorPermissions = new Set(
    await loadEffectivePermissions(client, actor.id, actor.role),
  )
  if (!actorPermissions.has(requiredPermission)) {
    return { kind: 'forbidden' }
  }

  const isRoleChange = !targetUser || targetUser.role !== targetRole
  const isReactivation =
    targetUser?.status === 'inactive' && requestedActive
  if (isRoleChange && targetUser?.id === actor.id) {
    return { kind: 'forbidden' }
  }
  if (isRoleChange || isReactivation || enforceTargetRoleBoundary) {
    const targetRolePermissionsResult = await client.query<{
      permission_id: string
    }>(
      `SELECT permission_id
       FROM role_permissions
       WHERE role_name = $1`,
      [targetRole],
    )
    if (
      targetRolePermissionsResult.rows.some(
        (row) => !actorPermissions.has(row.permission_id),
      )
    ) {
      return { kind: 'forbidden' }
    }
  }

  return { kind: 'allowed' }
}
