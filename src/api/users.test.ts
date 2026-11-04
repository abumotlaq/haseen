import { afterEach, describe, expect, it, vi } from 'vitest'
import { createUser, updateUser } from './users'

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('user API errors', () => {
  it.each([
    [
      'create',
      () =>
        createUser({
          name: 'Amina Rahman',
          email: 'amina@example.com',
          role: 'Viewer',
          status: 'active',
        }),
      'حدث خطأ في الخدمة. يرجى المحاولة لاحقاً.',
    ],
    [
      'update',
      () =>
        updateUser('user-1', {
          name: 'Amina Rahman',
          email: 'amina@example.com',
          role: 'Viewer',
          status: 'active',
        }),
      'حدث خطأ في الخدمة. يرجى المحاولة لاحقاً.',
    ],
  ])('returns the fallback when %s gets a non-JSON error', async (_action, run, message) => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        new Response('Service unavailable', {
          status: 503,
          headers: { 'Content-Type': 'text/plain' },
        }),
      ),
    )

    await expect(run()).rejects.toThrow(message)
  })
})
