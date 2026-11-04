import { afterEach, describe, expect, it, vi } from 'vitest'
import { getApiHealth } from './health'
import { getAccessRequests } from './accessRequests'
import { getRolePermissions } from './rolePermissions'
import { getUsers } from './users'

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('API read errors', () => {
  it.each([
    ['users', getUsers, 'حدث خطأ في الخدمة. يرجى المحاولة لاحقاً.'],
    [
      'role permissions',
      getRolePermissions,
      'حدث خطأ في الخدمة. يرجى المحاولة لاحقاً.',
    ],
    [
      'access requests',
      getAccessRequests,
      'حدث خطأ في الخدمة. يرجى المحاولة لاحقاً.',
    ],
    ['API health', getApiHealth, 'حدث خطأ في الخدمة. يرجى المحاولة لاحقاً.'],
  ])('uses a safe fallback for non-JSON %s errors', async (_name, request, message) => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        new Response('Service unavailable', {
          status: 503,
          headers: { 'Content-Type': 'text/plain' },
        }),
      ),
    )

    await expect(request()).rejects.toThrow(message)
  })

  it.each([
    ['users', getUsers],
    ['role permissions', getRolePermissions],
    ['access requests', getAccessRequests],
    ['API health', getApiHealth],
  ])('uses a safe Arabic API error for %s', async (_name, request) => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        Response.json(
          { message: 'Access is not permitted.' },
          { status: 403 },
        ),
      ),
    )

    await expect(request()).rejects.toThrow(
      'ليست لديك صلاحية لتنفيذ هذا الإجراء.',
    )
  })
})
