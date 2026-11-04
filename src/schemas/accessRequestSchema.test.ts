import { describe, expect, it } from 'vitest'
import { MAX_ACCESS_DURATION_HOURS } from '../data/accessRequests'
import { accessRequestSchema } from './accessRequestSchema'

const validRequest = {
  entitlementId: 'production-server-shell',
  reason: 'Investigating a production incident.',
  requestedDurationHours: '48',
}

describe('accessRequestSchema', () => {
    
  it('accepts valid request data and coerces duration to a number', () => {
    const result = accessRequestSchema.safeParse(validRequest)

    expect(result.success).toBe(true)

    if (!result.success) {
      return
    }

    expect(result.data.requestedDurationHours).toBe(48)
    expect(typeof result.data.requestedDurationHours).toBe('number')
  })

  it('rejects an empty entitlement ID', () => {
    const result = accessRequestSchema.safeParse({
      ...validRequest,
      entitlementId: '   ',
    })

    expect(result.success).toBe(false)
  })

  it('rejects a reason shorter than 10 characters', () => {
    const result = accessRequestSchema.safeParse({
      ...validRequest,
      reason: 'Too short',
    })

    expect(result.success).toBe(false)
  })

  it('rejects a reason longer than 500 characters', () => {
    const result = accessRequestSchema.safeParse({
      ...validRequest,
      reason: 'a'.repeat(501),
    })

    expect(result.success).toBe(false)
  })

  it('accepts the minimum duration of 1 hour', () => {
    const result = accessRequestSchema.safeParse({
      ...validRequest,
      requestedDurationHours: '1',
    })

    expect(result.success).toBe(true)
  })

  it('accepts the maximum allowed duration', () => {
    const result = accessRequestSchema.safeParse({
      ...validRequest,
      requestedDurationHours: String(MAX_ACCESS_DURATION_HOURS),
    })

    expect(result.success).toBe(true)
  })

  it('rejects a duration above the maximum', () => {
    const result = accessRequestSchema.safeParse({
      ...validRequest,
      requestedDurationHours: String(MAX_ACCESS_DURATION_HOURS + 1),
    })

    expect(result.success).toBe(false)
  })

  it('rejects fractional durations', () => {
    const result = accessRequestSchema.safeParse({
      ...validRequest,
      requestedDurationHours: '1.5',
    })

    expect(result.success).toBe(false)
  })

  it('rejects non-numeric durations', () => {
    const result = accessRequestSchema.safeParse({
      ...validRequest,
      requestedDurationHours: 'abc',
    })

    expect(result.success).toBe(false)
  })
})