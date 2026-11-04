export type AccessRequestStatus =
  | 'pending'
  | 'approved'
  | 'rejected'
  | 'cancelled'
  | 'expired'

/**
 * UTC timestamp represented as an ISO 8601 string.
 * Runtime validation will be added separately.
 */
export type UtcDateTime = string
export const MAX_ACCESS_DURATION_HOURS = 48

interface AccessRequestBase {
  id: string
  requesterId: string
  entitlementId: string
  reason: string
  requestedAt: UtcDateTime
  requestedDurationHours: number
}

export type AccessRequest =
  | (AccessRequestBase & {
      status: 'pending'
      reviewedBy?: never
      reviewedAt?: never
      expiresAt?: never
      cancelledAt?: never
    })
  | (AccessRequestBase & {
      status: 'approved'
      reviewedBy: string
      reviewedAt: UtcDateTime
      expiresAt: UtcDateTime
      cancelledAt?: never
    })
  | (AccessRequestBase & {
      status: 'rejected'
      reviewedBy: string
      reviewedAt: UtcDateTime
      expiresAt?: never
      cancelledAt?: never
    })
  | (AccessRequestBase & {
      status: 'cancelled'
      cancelledAt: UtcDateTime
      reviewedBy?: never
      reviewedAt?: never
      expiresAt?: never
    })
  | (AccessRequestBase & {
      status: 'expired'
      reviewedBy: string
      reviewedAt: UtcDateTime
      expiresAt: UtcDateTime
      cancelledAt?: never
    })