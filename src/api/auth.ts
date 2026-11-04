import type { User } from '../data/users'
import { userRoles, userStatuses } from '../data/users'
import {
  API_BASE_URL,
  apiFetch,
  getApiErrorMessage,
  setCsrfToken,
} from './http'

export interface AuthenticatedUser extends User {
  permissions: string[]
}

interface AuthResponse {
  user: AuthenticatedUser | null
  csrfToken: string
}

function isAuthenticatedUser(value: unknown): value is AuthenticatedUser {
  if (typeof value !== 'object' || value === null) {
    return false
  }
  const candidate = value as Record<string, unknown>
  return (
    typeof candidate.id === 'string' &&
    typeof candidate.name === 'string' &&
    typeof candidate.email === 'string' &&
    typeof candidate.role === 'string' &&
    userRoles.some((role) => role === candidate.role) &&
    typeof candidate.status === 'string' &&
    userStatuses.some((status) => status === candidate.status) &&
    Array.isArray(candidate.permissions) &&
    candidate.permissions.every(
      (permission) => typeof permission === 'string',
    )
  )
}

function isAuthResponse(value: unknown): value is AuthResponse {
  if (typeof value !== 'object' || value === null) {
    return false
  }
  const candidate = value as Record<string, unknown>
  return (
    typeof candidate.csrfToken === 'string' &&
    (candidate.user === null || isAuthenticatedUser(candidate.user))
  )
}

async function readAuthResponse(response: Response): Promise<AuthResponse> {
  if (!response.ok) {
    throw new Error(
      await getApiErrorMessage(response, 'تعذر إكمال طلب المصادقة. يرجى المحاولة مجدداً.'),
    )
  }

  const data: unknown = await response.json()
  if (!isAuthResponse(data)) {
    throw new Error('Invalid authentication response.')
  }

  setCsrfToken(data.csrfToken)
  return data
}

export async function getCurrentSession(): Promise<AuthResponse> {
  return readAuthResponse(await apiFetch('/api/auth/me'))
}

export async function login(
  email: string,
  password: string,
): Promise<AuthenticatedUser> {
  const response = await apiFetch('/api/auth/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password }),
  })
  const data = await readAuthResponse(response)
  if (!data.user) {
    throw new Error('Invalid authentication response.')
  }
  return data.user
}

export async function logout(): Promise<void> {
  const response = await apiFetch('/api/auth/logout', { method: 'POST' })
  if (!response.ok) {
    throw new Error(
      await getApiErrorMessage(response, 'تعذر تسجيل الخروج. يرجى المحاولة مجدداً.'),
    )
  }
  setCsrfToken(null)
}

export function clearCsrfToken(): void {
  setCsrfToken(null)
}

export { API_BASE_URL }
