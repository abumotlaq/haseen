import { describe, expect, it } from 'vitest'
import type { AccessRequest } from '../data/accessRequests'
import { isExpired , isValidRequestedDuration, reviewAccessRequest,createAccessRequest,  getAccessRequestDisplayStatus, cancelAccessRequest} from './accessRequests'

const baseRequest = {
  id: 'request-1',
  requesterId: 'user-1',
  entitlementId: 'production-server-shell',
  reason: 'Temporary access for incident investigation',
  requestedAt: '2026-10-11T08:00:00.000Z',
  requestedDurationHours: 48,
}

function createApprovedRequest(
  expiresAt: string,
): AccessRequest {
  return {
    ...baseRequest,
    status: 'approved',
    reviewedBy: 'admin-1',
    reviewedAt: '2026-10-11T08:00:00.000Z',
    expiresAt,
  }
}

describe('isExpired', () => {
  const expiresAt = '2026-10-11T12:00:00.000Z'

  it('returns false one second before expiration', () => {
    const request = createApprovedRequest(expiresAt)
    const now = new Date('2026-10-11T11:59:59.000Z')

    expect(isExpired(request, now)).toBe(false)
  })

  it('returns true exactly at expiration', () => {
    const request = createApprovedRequest(expiresAt)
    const now = new Date('2026-10-11T12:00:00.000Z')

    expect(isExpired(request, now)).toBe(true)
  })

  it('returns true after expiration', () => {
    const request = createApprovedRequest(expiresAt)
    const now = new Date('2026-10-11T12:00:01.000Z')

    expect(isExpired(request, now)).toBe(true)
  })

  it('returns true for an invalid expiration timestamp', () => {
    const request = createApprovedRequest('invalid-date')
    const now = new Date('2026-10-11T10:00:00.000Z')

    expect(isExpired(request, now)).toBe(true)
  })

  it('returns true when the status is already expired', () => {
    const request: AccessRequest = {
      ...baseRequest,
      status: 'expired',
      reviewedBy: 'admin-1',
      reviewedAt: '2026-10-11T08:00:00.000Z',
      expiresAt,
    }

    expect(isExpired(request, new Date('2026-10-11T10:00:00.000Z')))
      .toBe(true)
  })

  it('returns false for a pending request', () => {
    const request: AccessRequest = {
      ...baseRequest,
      status: 'pending',
    }

    expect(isExpired(request, new Date('2026-10-11T13:00:00.000Z')))
      .toBe(false)
  })

  it('returns false for a rejected request', () => {
    const request: AccessRequest = {
      ...baseRequest,
      status: 'rejected',
      reviewedBy: 'admin-1',
      reviewedAt: '2026-10-11T09:00:00.000Z',
    }

    expect(isExpired(request, new Date('2026-10-11T13:00:00.000Z')))
      .toBe(false)
  })

  it('returns false for a cancelled request', () => {
    const request: AccessRequest = {
      ...baseRequest,
      status: 'cancelled',
      cancelledAt: '2026-10-11T09:00:00.000Z',
    }

    expect(isExpired(request, new Date('2026-10-11T13:00:00.000Z')))
      .toBe(false)
  })
})

describe('isValidRequestedDuration', () => {
  it('accepts the minimum duration of 1 hour', () => {
    expect(isValidRequestedDuration(1)).toBe(true)
  })

  it('accepts a typical duration of 24 hours', () => {
    expect(isValidRequestedDuration(24)).toBe(true)
  })

  it('accepts the maximum duration of 48 hours', () => {
    expect(isValidRequestedDuration(48)).toBe(true)
  })

  it('rejects a duration below the minimum', () => {
    expect(isValidRequestedDuration(0)).toBe(false)
  })

  it('rejects a duration above the maximum', () => {
    expect(isValidRequestedDuration(49)).toBe(false)
  })

  it('rejects fractional and invalid numbers', () => {
    expect(isValidRequestedDuration(1.5)).toBe(false)
    expect(isValidRequestedDuration(Number.NaN)).toBe(false)
  })
})
describe('reviewAccessRequest', () => {
  const pendingRequest: AccessRequest = {
    ...baseRequest,
    status: 'pending',
  }

  const now = new Date('2026-10-11T12:00:00.000Z')

  it('approves a pending request and calculates its expiration', () => {
    const result = reviewAccessRequest(
      pendingRequest,
      'approve',
      'admin-1',
      now,
    )

    expect(result.status).toBe('approved')

    if (result.status !== 'approved') return

    expect(result.reviewedBy).toBe('admin-1')
    expect(result.reviewedAt).toBe('2026-10-11T12:00:00.000Z')
    expect(result.expiresAt).toBe('2026-10-13T12:00:00.000Z')
  })

  it('rejects a pending request without expiration', () => {
    const result = reviewAccessRequest(
      pendingRequest,
      'reject',
      'admin-1',
      now,
    )

    expect(result.status).toBe('rejected')

    if (result.status !== 'rejected') return

    expect(result.reviewedBy).toBe('admin-1')
    expect(result.reviewedAt).toBe('2026-10-11T12:00:00.000Z')
    expect('expiresAt' in result).toBe(false)
  })

  it('rejects reviewing a request that is not pending', () => {
    const approvedRequest = createApprovedRequest(
      '2026-10-13T12:00:00.000Z',
    )

    expect(() =>
      reviewAccessRequest(approvedRequest, 'approve', 'admin-1', now),
    ).toThrow('Only pending requests can be reviewed.')
  })

  it('rejects an empty reviewer ID', () => {
    expect(() =>
      reviewAccessRequest(pendingRequest, 'approve', '   ', now),
    ).toThrow('Reviewer ID is required.')
  })

  it('rejects an invalid review time', () => {
    const invalidDate = new Date(Number.NaN)

    expect(() =>
      reviewAccessRequest(
        pendingRequest,
        'approve',
        'admin-1',
        invalidDate,
      ),
    ).toThrow('Review time must be a valid date.')
  })

  it('rejects an invalid requested duration', () => {
    const invalidRequest: AccessRequest = {
      ...pendingRequest,
      requestedDurationHours: 49,
    }

    expect(() =>
      reviewAccessRequest(invalidRequest, 'approve', 'admin-1', now),
    ).toThrow('Requested duration is invalid.')
  })
})

describe('createAccessRequest', () => {
  const validInput = {
    id: 'request-2',
    requesterId: 'user-1',
    entitlementId: 'production-server-shell',
    reason: 'Investigating a production incident.',
    requestedDurationHours: 48,
  }

  const now = new Date('2026-10-11T12:00:00.000Z')

  it('creates a pending request with the provided timestamp', () => {
    const result = createAccessRequest(validInput, now)

    expect(result).toEqual({
      ...validInput,
      requestedAt: '2026-10-11T12:00:00.000Z',
      status: 'pending',
    })
  })

  it('trims whitespace from string fields', () => {
    const result = createAccessRequest(
      {
        ...validInput,
        id: ' request-2 ',
        requesterId: ' user-1 ',
        entitlementId: ' production-server-shell ',
        reason: '  Investigating a production incident.  ',
      },
      now,
    )

    expect(result.id).toBe('request-2')
    expect(result.requesterId).toBe('user-1')
    expect(result.entitlementId).toBe('production-server-shell')
    expect(result.reason).toBe('Investigating a production incident.')
  })

  it('rejects an empty request ID', () => {
    expect(() =>
      createAccessRequest({ ...validInput, id: '  ' }, now),
    ).toThrow('Request ID is required.')
  })

  it('rejects an empty requester ID', () => {
    expect(() =>
      createAccessRequest({ ...validInput, requesterId: '  ' }, now),
    ).toThrow('Requester ID is required.')
  })

  it('rejects an empty entitlement ID', () => {
    expect(() =>
      createAccessRequest({ ...validInput, entitlementId: '  ' }, now),
    ).toThrow('Entitlement ID is required.')
  })

  it('rejects a reason outside the allowed length', () => {
    expect(() =>
      createAccessRequest({ ...validInput, reason: 'Too short' }, now),
    ).toThrow('Reason must be between 10 and 500 characters.')

    expect(() =>
      createAccessRequest(
        { ...validInput, reason: 'a'.repeat(501) },
        now,
      ),
    ).toThrow('Reason must be between 10 and 500 characters.')
  })

  it('rejects an invalid requested duration', () => {
    expect(() =>
      createAccessRequest(
        { ...validInput, requestedDurationHours: 49 },
        now,
      ),
    ).toThrow('Requested duration is invalid.')
  })

  it('rejects an invalid request time', () => {
    expect(() =>
      createAccessRequest(validInput, new Date(Number.NaN)),
    ).toThrow('Request time must be a valid date.')
  })
})

describe('getAccessRequestDisplayStatus', () => {
  const now = new Date('2026-10-11T12:00:00.000Z')

  it('displays an approved request as expired at its expiration time', () => {
    const request = createApprovedRequest(
      '2026-10-11T12:00:00.000Z',
    )

    expect(getAccessRequestDisplayStatus(request, now)).toBe('expired')
  })

  it('keeps an approved request active before expiration', () => {
    const request = createApprovedRequest(
      '2026-10-11T13:00:00.000Z',
    )

    expect(getAccessRequestDisplayStatus(request, now)).toBe('approved')
  })

  it('keeps pending requests pending', () => {
    const request: AccessRequest = {
      ...baseRequest,
      status: 'pending',
    }

    expect(getAccessRequestDisplayStatus(request, now)).toBe('pending')
  })
})

describe('cancelAccessRequest', () => {
  const pendingRequest: AccessRequest = {
    ...baseRequest,
    status: 'pending',
  }

  const now = new Date('2026-10-11T12:00:00.000Z')

  it('cancels a pending request and records the time', () => {
    const result = cancelAccessRequest(
      pendingRequest,
      'user-1',
      now,
    )

    expect(result.status).toBe('cancelled')

    if (result.status !== 'cancelled') return

    expect(result.cancelledAt).toBe('2026-10-11T12:00:00.000Z')
  })

  it('rejects cancellation by another requester', () => {
    expect(() =>
      cancelAccessRequest(pendingRequest, 'user-2', now),
    ).toThrow('Only the requester can cancel this request.')
  })

  it('rejects an empty requester ID', () => {
    expect(() =>
      cancelAccessRequest(pendingRequest, '   ', now),
    ).toThrow('Requester ID is required.')
  })

  it('rejects cancellation of an approved request', () => {
    const approvedRequest = createApprovedRequest(
      '2026-10-13T12:00:00.000Z',
    )

    expect(() =>
      cancelAccessRequest(approvedRequest, 'user-1', now),
    ).toThrow('Only pending requests can be cancelled.')
  })

  it('rejects an invalid cancellation time', () => {
    expect(() =>
      cancelAccessRequest(
        pendingRequest,
        'user-1',
        new Date(Number.NaN),
      ),
    ).toThrow('Cancellation time must be a valid date.')
  })
})