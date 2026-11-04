import { userRoles, userStatuses } from '../data/users'
import type { User } from '../data/users'
import { apiFetch, getApiErrorMessage } from './http'

function isUser(value: unknown): value is User {
  if (typeof value !== 'object' || value === null) {
    return false
  }

  const user = value as Record<string, unknown>

  return (
    typeof user.id === 'string' &&
    typeof user.name === 'string' &&
    typeof user.email === 'string' &&
    typeof user.role === 'string' &&
    userRoles.some((role) => role === user.role) &&
    typeof user.status === 'string' &&
    userStatuses.some((status) => status === user.status) &&
    (user.hasLoginAccess === undefined ||
      typeof user.hasLoginAccess === 'boolean')
  )
}

export async function getUsers(): Promise<User[]> {
  const response = await apiFetch('/api/users')

  if (!response.ok) {
    throw new Error(
      await getApiErrorMessage(response, 'تعذر تحميل المستخدمين. يرجى المحاولة مجدداً.'),
    )
  }

  const data: unknown = await response.json()

  if (
    typeof data !== 'object' ||
    data === null ||
    !('users' in data) ||
    !Array.isArray(data.users)
  ) {
    throw new Error('Invalid users API response.')
  }

  const rawUsers: unknown[] = data.users

  return rawUsers.map((user) => {
    if (!isUser(user)) {
      throw new Error('Invalid user data received from API.')
    }

    return user
  })
}

export async function createUser(
  userData: Omit<User, 'id'>,
): Promise<User> {
  const response = await apiFetch('/api/users', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(userData),
  })

  if (!response.ok) {
    throw new Error(
      await getApiErrorMessage(response, 'تعذر إنشاء المستخدم. يرجى المحاولة مجدداً.'),
    )
  }

  const data: unknown = await response.json()

  if (
    typeof data !== 'object' ||
    data === null ||
    !('user' in data)
  ) {
    throw new Error('Invalid create user API response.')
  }

  const user = data.user

  if (!isUser(user)) {
    throw new Error('Invalid user data received from API.')
  }

  return user
}

export async function deleteUser(userId: string): Promise<void> {
  const response = await apiFetch(
    `/api/users/${encodeURIComponent(userId)}`,
    {
      method: 'DELETE',
    },
  )

  if (!response.ok) {
    throw new Error(
      await getApiErrorMessage(response, 'تعذر حذف المستخدم. يرجى المحاولة مجدداً.'),
    )
  }
}

export async function updateUser(
  userId: string,
  userData: Omit<User, 'id'>,
): Promise<User> {
  const response = await apiFetch(
    `/api/users/${encodeURIComponent(userId)}`,
    {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(userData),
    },
  )

  if (!response.ok) {
    throw new Error(
      await getApiErrorMessage(response, 'تعذر تحديث المستخدم. يرجى المحاولة مجدداً.'),
    )
  }

  const data: unknown = await response.json()

  if (
    typeof data !== 'object' ||
    data === null ||
    !('user' in data)
  ) {
    throw new Error('Invalid update user API response.')
  }

  const user = data.user

  if (!isUser(user)) {
    throw new Error('Invalid user data received from API.')
  }

  return user
}