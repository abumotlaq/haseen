import type { AccessRequest,  AccessRequestStatus } from '../data/accessRequests'
import { MAX_ACCESS_DURATION_HOURS } from '../data/accessRequests'

export function isExpired(
  request: AccessRequest,
  now: Date,
): boolean {
  if (request.status === 'expired') {
    return true
  }

  if (request.status !== 'approved') {
    return false
  }

  const expiresAt = Date.parse(request.expiresAt)

  if (!Number.isFinite(expiresAt)) {
    return true
  }

  return expiresAt <= now.getTime()
}
export function getAccessRequestDisplayStatus(
  request: AccessRequest,
  now: Date,
): AccessRequestStatus {
  if (request.status === 'approved' && isExpired(request, now)) {
    return 'expired'
  }

  return request.status
}

export function isValidRequestedDuration(
  durationHours: number,
): boolean {
  return (
    Number.isInteger(durationHours) &&
    durationHours >= 1 &&
    durationHours <= MAX_ACCESS_DURATION_HOURS
  )
}
export interface CreateAccessRequestInput {
  id: string
  requesterId: string
  entitlementId: string
  reason: string
  requestedDurationHours: number
}

export function createAccessRequest(
  input: CreateAccessRequestInput,
  now: Date,
): AccessRequest {
  const id = input.id.trim()
  const requesterId = input.requesterId.trim()
  const entitlementId = input.entitlementId.trim()
  const reason = input.reason.trim()

  if (!id) {
    throw new Error('Request ID is required.')
  }

  if (!requesterId) {
    throw new Error('Requester ID is required.')
  }

  if (!entitlementId) {
    throw new Error('Entitlement ID is required.')
  }

  if (reason.length < 10 || reason.length > 500) {
    throw new Error('Reason must be between 10 and 500 characters.')
  }

  if (!isValidRequestedDuration(input.requestedDurationHours)) {
    throw new Error('Requested duration is invalid.')
  }

  if (!Number.isFinite(now.getTime())) {
    throw new Error('Request time must be a valid date.')
  }

  return {
    id,
    requesterId,
    entitlementId,
    reason,
    requestedAt: now.toISOString(),
    requestedDurationHours: input.requestedDurationHours,
    status: 'pending',
  }
}


export type AccessRequestDecision = 'approve' | 'reject'

export function reviewAccessRequest(
  request: AccessRequest,
  decision: AccessRequestDecision,
  reviewerId: string,
  now: Date,
): AccessRequest {
  if (request.status !== 'pending') {
    throw new Error('Only pending requests can be reviewed.')
  }

  if (!reviewerId.trim()) {
    throw new Error('Reviewer ID is required.')
  }

  if (!Number.isFinite(now.getTime())) {
    throw new Error('Review time must be a valid date.')
  }

  if (!isValidRequestedDuration(request.requestedDurationHours)) {
    throw new Error('Requested duration is invalid.')
  }

  const reviewedAt = now.toISOString()
  const reviewedBy = reviewerId.trim()

  if (decision === 'approve') {
    const expiresAt = new Date(
      now.getTime() +
        request.requestedDurationHours * 60 * 60 * 1000,
    ).toISOString()

    return {
      ...request,
      status: 'approved',
      reviewedBy,
      reviewedAt,
      expiresAt,
    }
  }

  return {
    ...request,
    status: 'rejected',
    reviewedBy,
    reviewedAt,
  }
}
export function cancelAccessRequest(
  request: AccessRequest,
  requesterId: string,
  now: Date,
): AccessRequest {
  if (request.status !== 'pending') {
    throw new Error('Only pending requests can be cancelled.')
  }

  const normalizedRequesterId = requesterId.trim()

  if (!normalizedRequesterId) {
    throw new Error('Requester ID is required.')
  }

  if (request.requesterId !== normalizedRequesterId) {
    throw new Error('Only the requester can cancel this request.')
  }

  if (!Number.isFinite(now.getTime())) {
    throw new Error('Cancellation time must be a valid date.')
  }

  return {
    ...request,
    status: 'cancelled',
    cancelledAt: now.toISOString(),
  }
}