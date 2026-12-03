import { assignableUserRoles } from './users'
import type { AssignableUserRole } from './users'
import { permissions } from './permissions'
import type { PermissionId } from './permissions'

export type RolePermissions = Record<AssignableUserRole, PermissionId[]>

export const rolePermissions: RolePermissions = {
  Administrator: [
    'users.read',
    'users.create',
    'users.update',
    'users.delete',
    'roles.read',
    'roles.update',
    'access-requests.read',
    'access-requests.approve',
    'audit-logs.read',
    'access-reviews.read',
    'access-reviews.create',
    'access-reviews.approve',
  ],

  Manager: [
    'users.read',
    'roles.read',
    'access-requests.read',
    'access-requests.approve',
  ],

  Developer: [
    'users.read',
    'roles.read',
  ],

  Analyst: [
    'users.read',
    'roles.read',
    'audit-logs.read',
    'access-reviews.read',
    'access-reviews.approve',
  ],

  Viewer: [
    'users.read',
  ],
}

const validPermissionIds = new Set<string>(
  permissions.map((permission) => permission.id),
)
export function isRolePermissions(
  value: unknown,
): value is RolePermissions {
  if (
    typeof value !== 'object' ||
    value === null ||
    Array.isArray(value)
  ) {
    return false
  }

  const candidate = value as Record<string, unknown>
  const roles = assignableUserRoles
  const candidateRoles = Object.keys(candidate)

  if (candidateRoles.length !== roles.length) {
    return false
  }

  return roles.every((role) => {
    if (!Object.prototype.hasOwnProperty.call(candidate, role)) {
      return false
    }

    const assignedPermissions = candidate[role]

    if (!Array.isArray(assignedPermissions)) {
      return false
    }

    const seenPermissions = new Set<string>()

    return assignedPermissions.every((permissionId: unknown) => {
      if (
        typeof permissionId !== 'string' ||
        !validPermissionIds.has(permissionId) ||
        seenPermissions.has(permissionId)
      ) {
        return false
      }

      seenPermissions.add(permissionId)
      return true
    })
  })
}