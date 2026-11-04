
import type { AccessRequest } from '../data/accessRequests'
import type { AccessRequestFormValues } from '../schemas/accessRequestSchema'
import type { AccessRequestDecision } from '../utils/accessRequests'
import { apiFetch, getApiErrorMessage } from './http'

function isRecord(value: unknown): value is Record<string, unknown> {
  return (
    typeof value === 'object' &&
    value !== null &&
    !Array.isArray(value)
  )
}

function isValidDate(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    !Number.isNaN(Date.parse(value))
  )
}

function isAccessRequest(value: unknown): value is AccessRequest {
  if (!isRecord(value)) {
    return false
  }

  if (
    typeof value.id !== 'string' ||
    typeof value.requesterId !== 'string' ||
    typeof value.entitlementId !== 'string' ||
    typeof value.reason !== 'string' ||
    !isValidDate(value.requestedAt) ||
    typeof value.requestedDurationHours !== 'number' ||
    !Number.isInteger(value.requestedDurationHours) ||
    value.requestedDurationHours < 1 ||
    value.requestedDurationHours > 48
  ) {
    return false
  }

  switch (value.status) {
    case 'pending':
      return true

    case 'approved':
    case 'expired':
      return (
        typeof value.reviewedBy === 'string' &&
        isValidDate(value.reviewedAt) &&
        isValidDate(value.expiresAt)
      )

    case 'rejected':
      return (
        typeof value.reviewedBy === 'string' &&
        isValidDate(value.reviewedAt)
      )

    case 'cancelled':
      return isValidDate(value.cancelledAt)

    default:
      return false
  }
}

export async function getAccessRequests(): Promise<AccessRequest[]> {
  const response = await apiFetch('/api/access-requests')

  if (!response.ok) {
    throw new Error(
      await getApiErrorMessage(
        response,
        'تعذر تحميل طلبات الوصول. يرجى المحاولة مجدداً.',
      ),
    )
  }

  const data: unknown = await response.json()

  if (
    !isRecord(data) ||
    !Array.isArray(data.requests) ||
    !data.requests.every(isAccessRequest)
  ) {
    throw new Error('Invalid access requests API response.')
  }

  return data.requests
}

export async function createAccessRequestApi(
  values: AccessRequestFormValues,
): Promise<AccessRequest> {
  const response = await apiFetch('/api/access-requests', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      ...values,
    }),
  })

  if (!response.ok) {
    throw new Error(await getApiErrorMessage(
      response,
      'تعذر إرسال طلب الوصول. يرجى المحاولة مجدداً.',
    ))
  }

  const data: unknown = await response.json()

  if (!isRecord(data) || !isAccessRequest(data.request)) {
    throw new Error('Invalid create access request API response.')
  }

  return data.request
}


export async function reviewAccessRequestApi(
  requestId: string,
  decision: AccessRequestDecision,
): Promise<AccessRequest> {
  const response = await apiFetch(
    `/api/access-requests/${encodeURIComponent(requestId)}/review`,
    {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        decision,
      }),
    },
  )

  if (!response.ok) {
    throw new Error(await getApiErrorMessage(
      response,
      'تعذر مراجعة طلب الوصول. يرجى المحاولة مجدداً.',
    ))
  }

  const data: unknown = await response.json()

  if (!isRecord(data) || !isAccessRequest(data.request)) {
    throw new Error('Invalid review access request API response.')
  }

  return data.request
}


export async function cancelAccessRequestApi(
  requestId: string,
): Promise<AccessRequest> {
  const response = await apiFetch(
    `/api/access-requests/${encodeURIComponent(requestId)}/cancel`,
    {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
      },
    },
  )

  if (!response.ok) {
    throw new Error(await getApiErrorMessage(
      response,
      'تعذر إلغاء طلب الوصول. يرجى المحاولة مجدداً.',
    ))
  }

  const data: unknown = await response.json()

  if (!isRecord(data) || !isAccessRequest(data.request)) {
    throw new Error('Invalid cancel access request API response.')
  }

  return data.request
}
