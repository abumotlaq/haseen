import {
  isRolePermissions,
} from '../data/rolePermissions'

import type {
  RolePermissions,
} from '../data/rolePermissions'
import type { AssignableUserRole } from '../data/users'
import type { PermissionId } from '../data/permissions'
import { apiFetch, getApiErrorMessage } from './http'

export async function getRolePermissions(): Promise<RolePermissions> {
  const response = await apiFetch('/api/role-permissions')

  if (!response.ok) {
    throw new Error(
      await getApiErrorMessage(
        response,
        'تعذر تحميل صلاحيات الأدوار. يرجى المحاولة مجدداً.',
      ),
    )
  }

  const data: unknown = await response.json()

  if (
    typeof data !== 'object' ||
    data === null ||
    !('rolePermissions' in data) ||
    !isRolePermissions(data.rolePermissions)
  ) {
    throw new Error('Invalid role permissions API response.')
  }

  return data.rolePermissions
}

export async function updateRolePermissions(
  role: AssignableUserRole,
  permissionIds: PermissionId[],
): Promise<void> {
  const response = await apiFetch(
    `/api/roles/${encodeURIComponent(role)}/permissions`,
    {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ permissionIds }),
    },
  )

  if (!response.ok) {
    throw new Error(
      await getApiErrorMessage(
        response,
        'تعذر تحديث صلاحيات الدور. يرجى المحاولة مجدداً.',
      ),
    )
  }
}