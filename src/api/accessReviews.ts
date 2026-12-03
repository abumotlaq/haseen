import type {
  AccessReviewCampaign,
  AccessReviewCampaignDetail,
  AccessReviewCampaignSummary,
  AccessReviewCampaignStatus,
  AccessReviewDecision,
  AccessReviewItem,
} from '../data/accessReviews'
import { apiFetch, getApiErrorMessage } from './http'

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function isNullableString(value: unknown): value is string | null {
  return value === null || typeof value === 'string'
}

function isValidDate(value: unknown): value is string {
  return typeof value === 'string' && !Number.isNaN(Date.parse(value))
}

function isValidDateOnlyOrIsoTimestamp(value: unknown): value is string {
  if (typeof value !== 'string') return false
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    const parsed = new Date(`${value}T00:00:00.000Z`)
    return !Number.isNaN(parsed.getTime()) &&
      parsed.toISOString().slice(0, 10) === value
  }
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(value)) {
    return false
  }
  const parsed = new Date(value)
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString() === value
}

function campaignSummaryValidationError(value: unknown): string | null {
  if (!isRecord(value)) return 'campaign must be an object'
  if (typeof value.id !== 'string') return 'id must be a string'
  if (typeof value.title !== 'string') return 'title must be a string'
  if (value.status !== 'in_progress' && value.status !== 'completed') {
    return 'status has an unsupported value'
  }
  if (!Number.isInteger(value.totalItems) || Number(value.totalItems) < 0) {
    return 'totalItems must be a non-negative integer'
  }
  if (
    !Number.isInteger(value.completedItems) ||
    Number(value.completedItems) < 0 ||
    Number(value.completedItems) > Number(value.totalItems)
  ) {
    return 'completedItems must be an integer between zero and totalItems'
  }
  if (
    'dueAt' in value &&
    value.dueAt !== null &&
    !isValidDateOnlyOrIsoTimestamp(value.dueAt)
  ) {
    return 'dueAt must be null, a date, or an ISO timestamp'
  }
  if ('createdBy' in value && typeof value.createdBy !== 'string') {
    return 'createdBy must be a string'
  }
  if ('creatorName' in value && typeof value.creatorName !== 'string') {
    return 'creatorName must be a string'
  }
  if ('createdAt' in value && !isValidDate(value.createdAt)) {
    return 'createdAt must be a valid timestamp'
  }
  if (
    'completedAt' in value &&
    value.completedAt !== null &&
    !isValidDate(value.completedAt)
  ) {
    return 'completedAt must be null or a valid timestamp'
  }
  return null
}

function isCampaignSummary(value: unknown): value is AccessReviewCampaignSummary {
  return campaignSummaryValidationError(value) === null
}

function isCampaign(value: unknown): value is AccessReviewCampaign {
  return (
    isRecord(value) &&
    isCampaignSummary(value) &&
    typeof value.createdBy === 'string' &&
    typeof value.creatorName === 'string' &&
    isValidDate(value.createdAt) &&
    isNullableString(value.completedAt) &&
    isNullableString(value.dueAt)
  )
}

function isItem(value: unknown): value is AccessReviewItem {
  return (
    isRecord(value) &&
    typeof value.id === 'string' &&
    typeof value.targetUserId === 'string' &&
    typeof value.targetUserName === 'string' &&
    typeof value.targetUserEmail === 'string' &&
    typeof value.roleName === 'string' &&
    typeof value.permissionId === 'string' &&
    typeof value.permissionName === 'string' &&
    typeof value.permissionDescription === 'string' &&
    typeof value.permissionResource === 'string' &&
    typeof value.permissionAction === 'string' &&
    (value.permissionSource === 'role' ||
      value.permissionSource === 'direct' ||
      value.permissionSource === 'role_and_direct') &&
    (value.decision === null ||
      value.decision === 'retain' ||
      value.decision === 'revoke_recommended') &&
    isNullableString(value.reason) &&
    isNullableString(value.reviewerId) &&
    isNullableString(value.reviewerName) &&
    (value.decidedAt === null || isValidDate(value.decidedAt)) &&
    (value.remediationStatus === null ||
      value.remediationStatus === 'not_required' ||
      value.remediationStatus === 'required' ||
      value.remediationStatus === 'completed') &&
    isNullableString(value.remediationCompletedAt)
  )
}

function isCampaignDetail(
  value: unknown,
): value is AccessReviewCampaignDetail {
  return (
    isCampaign(value) &&
    isRecord(value) &&
    Array.isArray(value.items) &&
    value.items.every(isItem)
  )
}

async function readError(response: Response, fallback: string): Promise<Error> {
  return new Error(await getApiErrorMessage(response, fallback))
}

export async function getAccessReviewCampaigns(
  status: AccessReviewCampaignStatus | 'all',
): Promise<AccessReviewCampaignSummary[]> {
  const query = status === 'all' ? '' : `?status=${encodeURIComponent(status)}`
  const response = await apiFetch(`/api/access-reviews${query}`)
  if (!response.ok) {
    throw await readError(response, 'تعذر تحميل حملات مراجعة الوصول.')
  }
  const data: unknown = await response.json()
  if (!isRecord(data)) {
    if (import.meta.env.DEV) {
      console.error('Invalid access review campaigns response:', {
        reason: 'response envelope must be an object',
      })
    }
    throw new Error('Invalid access review campaigns response.')
  }
  if (!Array.isArray(data.campaigns)) {
    if (import.meta.env.DEV) {
      console.error('Invalid access review campaigns response:', {
        reason: 'campaigns must be an array',
      })
    }
    throw new Error('Invalid access review campaigns response.')
  }
  const campaigns: AccessReviewCampaignSummary[] = []
  for (const [index, campaign] of data.campaigns.entries()) {
    if (!isCampaignSummary(campaign)) {
      const reason = campaignSummaryValidationError(campaign) ?? 'campaign is invalid'
      if (import.meta.env.DEV) {
        console.error('Invalid access review campaigns response:', {
          index,
          reason,
        })
      }
      throw new Error('Invalid access review campaigns response.')
    }
    campaigns.push(campaign)
  }
  return campaigns
}

export async function createAccessReviewCampaign(
  title: string,
  dueAt: string | null,
): Promise<AccessReviewCampaign> {
  const response = await apiFetch('/api/access-reviews', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ title, dueAt }),
  })
  if (!response.ok) {
    throw await readError(response, 'تعذر إنشاء حملة مراجعة الوصول.')
  }
  const data: unknown = await response.json()
  if (!isRecord(data) || !isCampaign(data.campaign)) {
    throw new Error('Invalid create access review response.')
  }
  return data.campaign
}

export async function getAccessReviewCampaign(
  campaignId: string,
): Promise<AccessReviewCampaignDetail> {
  const response = await apiFetch(
    `/api/access-reviews/${encodeURIComponent(campaignId)}`,
  )
  if (!response.ok) {
    throw await readError(response, 'تعذر تحميل حملة مراجعة الوصول.')
  }
  const data: unknown = await response.json()
  if (!isRecord(data) || !isCampaignDetail(data.campaign)) {
    throw new Error('Invalid access review campaign response.')
  }
  return data.campaign
}

export async function recordAccessReviewDecision(
  campaignId: string,
  itemId: string,
  decision: AccessReviewDecision,
  reason: string | null,
): Promise<void> {
  const response = await apiFetch(
    `/api/access-reviews/${encodeURIComponent(campaignId)}/items/${encodeURIComponent(itemId)}/decision`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ decision, reason }),
    },
  )
  if (!response.ok) {
    throw await readError(response, 'تعذر حفظ قرار المراجعة.')
  }
}

export async function remediateAccessReviewItem(
  campaignId: string,
  itemId: string,
  confirmRoleRemoval: boolean,
): Promise<AccessReviewItem> {
  const response = await apiFetch(
    `/api/access-reviews/${encodeURIComponent(campaignId)}/items/${encodeURIComponent(itemId)}/remediate`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ confirmRoleRemoval }),
    },
  )
  if (!response.ok) {
    throw await readError(response, 'تعذر تنفيذ معالجة الصلاحية.')
  }
  const data: unknown = await response.json()
  if (!isRecord(data) || !isItem(data.item)) {
    throw new Error('Invalid access review remediation response.')
  }
  return data.item
}
