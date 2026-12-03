import { useEffect, useState } from 'react'
import { getAccessRequests } from '../api/accessRequests'
import { getRolePermissions } from '../api/rolePermissions'
import { getUsers } from '../api/users'
import type { AccessRequest } from '../data/accessRequests'
import type { PermissionId } from '../data/permissions'
import { rolePermissions as initialRolePermissions } from '../data/rolePermissions'
import type { RolePermissions } from '../data/rolePermissions'
import type { AssignableUserRole, User } from '../data/users'

function errorMessage(_error: unknown, fallback: string): string {
  return fallback
}

interface LoadState {
  key: string
  error: string | null
}

export function useApplicationData(
  userId: string,
  permissions: readonly string[],
) {
  const canReadUsers = permissions.includes('users.read')
  const canReadRoles = permissions.includes('roles.read')
  const [users, setUsers] = useState<User[]>([])
  const [usersLoadState, setUsersLoadState] = useState<LoadState>({
    key: '',
    error: null,
  })
  const [usersLoadVersion, setUsersLoadVersion] = useState(0)
  const [rolePermissions, setRolePermissions] = useState<RolePermissions>(
    initialRolePermissions,
  )
  const [rolePermissionsLoadState, setRolePermissionsLoadState] =
    useState<LoadState>({ key: '', error: null })
  const [rolePermissionsLoadVersion, setRolePermissionsLoadVersion] =
    useState(0)
  const [accessRequests, setAccessRequests] = useState<AccessRequest[]>([])
  const [accessRequestsLoadState, setAccessRequestsLoadState] =
    useState<LoadState>({ key: '', error: null })
  const [accessRequestsLoadVersion, setAccessRequestsLoadVersion] =
    useState(0)
  const usersRequestKey = JSON.stringify([
    userId,
    canReadUsers,
    usersLoadVersion,
  ])
  const rolePermissionsRequestKey = JSON.stringify([
    userId,
    canReadRoles,
    rolePermissionsLoadVersion,
  ])
  const accessRequestsRequestKey = JSON.stringify([
    userId,
    accessRequestsLoadVersion,
  ])

  useEffect(() => {
    let active = true

    if (!canReadUsers) {
      return
    }

    void getUsers()
      .then((data) => {
        if (active) {
          setUsers(data)
          setUsersLoadState({
            key: usersRequestKey,
            error: null,
          })
        }
      })
      .catch((error: unknown) => {
        if (active) {
          setUsersLoadState({
            key: usersRequestKey,
            error: errorMessage(error, 'تعذر تحميل المستخدمين. يرجى المحاولة مجدداً.'),
          })
        }
      })

    return () => {
      active = false
    }
  }, [userId, canReadUsers, usersLoadVersion, usersRequestKey])

  useEffect(() => {
    let active = true

    if (!canReadRoles) {
      return
    }

    void getRolePermissions()
      .then((data) => {
        if (active) {
          setRolePermissions(data)
          setRolePermissionsLoadState({
            key: rolePermissionsRequestKey,
            error: null,
          })
        }
      })
      .catch((error: unknown) => {
        if (active) {
          setRolePermissionsLoadState({
            key: rolePermissionsRequestKey,
            error: errorMessage(error, 'تعذر تحميل صلاحيات الأدوار. يرجى المحاولة مجدداً.'),
          })
        }
      })

    return () => {
      active = false
    }
  }, [
    userId,
    canReadRoles,
    rolePermissionsLoadVersion,
    rolePermissionsRequestKey,
  ])

  useEffect(() => {
    let active = true

    void getAccessRequests()
      .then((data) => {
        if (active) {
          setAccessRequests(data)
          setAccessRequestsLoadState({
            key: accessRequestsRequestKey,
            error: null,
          })
        }
      })
      .catch((error: unknown) => {
        if (active) {
          setAccessRequestsLoadState({
            key: accessRequestsRequestKey,
            error: errorMessage(error, 'تعذر تحميل طلبات الوصول. يرجى المحاولة مجدداً.'),
          })
        }
      })

    return () => {
      active = false
    }
  }, [userId, accessRequestsLoadVersion, accessRequestsRequestKey])

  function addUser(user: User) {
    setUsers((current) => [...current, user])
    if (
      usersLoadState.key !== usersRequestKey ||
      usersLoadState.error !== null
    ) {
      setUsersLoadVersion((version) => version + 1)
    }
  }

  function removeUser(userIdToRemove: string) {
    setUsers((current) =>
      current.filter((user) => user.id !== userIdToRemove),
    )
    if (
      usersLoadState.key !== usersRequestKey ||
      usersLoadState.error !== null
    ) {
      setUsersLoadVersion((version) => version + 1)
    }
  }

  function replaceUser(updatedUser: User) {
    setUsers((current) =>
      current.map((user) =>
        user.id === updatedUser.id ? updatedUser : user,
      ),
    )
    if (
      usersLoadState.key !== usersRequestKey ||
      usersLoadState.error !== null
    ) {
      setUsersLoadVersion((version) => version + 1)
    }
  }

  function addAccessRequest(request: AccessRequest) {
    setAccessRequests((current) => [request, ...current])
    if (
      accessRequestsLoadState.key !== accessRequestsRequestKey ||
      accessRequestsLoadState.error !== null
    ) {
      setAccessRequestsLoadVersion((version) => version + 1)
    }
  }

  return {
    users,
    usersLoading:
      canReadUsers && usersLoadState.key !== usersRequestKey,
    usersError:
      usersLoadState.key === usersRequestKey ? usersLoadState.error : null,
    retryUsers: () => setUsersLoadVersion((version) => version + 1),
    addUser,
    removeUser,
    replaceUser,
    rolePermissions,
    rolePermissionsLoading:
      canReadRoles &&
      rolePermissionsLoadState.key !== rolePermissionsRequestKey,
    rolePermissionsError:
      rolePermissionsLoadState.key === rolePermissionsRequestKey
        ? rolePermissionsLoadState.error
        : null,
    retryRolePermissions: () =>
      setRolePermissionsLoadVersion((version) => version + 1),
    setRolePermissionsForRole: (
      role: AssignableUserRole,
      permissionIds: PermissionId[],
    ) =>
      setRolePermissions((current) => ({
        ...current,
        [role]: permissionIds,
      })),
    accessRequests,
    accessRequestsLoading:
      accessRequestsLoadState.key !== accessRequestsRequestKey,
    accessRequestsError:
      accessRequestsLoadState.key === accessRequestsRequestKey
        ? accessRequestsLoadState.error
        : null,
    retryAccessRequests: () =>
      setAccessRequestsLoadVersion((version) => version + 1),
    addAccessRequest,
    replaceAccessRequest: (updatedRequest: AccessRequest) =>
      setAccessRequests((current) =>
        current.map((request) =>
          request.id === updatedRequest.id ? updatedRequest : request,
        ),
      ),
  }
}
