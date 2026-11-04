import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  cancelAccessRequestApi,
  createAccessRequestApi,
  reviewAccessRequestApi,
} from './accessRequests'

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('access request API errors', () => {
  it.each([
    [
      'create',
      () =>
        createAccessRequestApi({
          entitlementId: 'hr-employee-records-read',
          reason: 'Temporary project access needed.',
          requestedDurationHours: 24,
        }),
      'حدث خطأ في الخدمة. يرجى المحاولة لاحقاً.',
    ],
    [
      'review',
      () => reviewAccessRequestApi('request-1', 'approve'),
      'حدث خطأ في الخدمة. يرجى المحاولة لاحقاً.',
    ],
    [
      'cancel',
      () => cancelAccessRequestApi('request-1'),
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
