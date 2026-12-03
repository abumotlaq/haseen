export const auditEventTypes = [
  'request.created',
  'request.approved',
  'request.rejected',
  'request.cancelled',
  'request.expired',
  'access_review.campaign_created',
  'access_review.access_retained',
  'access_review.revocation_recommended',
  'account_access.authorization_denied',
  'account_access.delivery_unavailable',
  'permission.assignment_granted',
  'permission.assignment_revoked',
  'access_review.remediation_completed',
  'system_admin.bootstrap',
] as const

export type AuditEventType = (typeof auditEventTypes)[number]

export interface AuditLogEntry {
  id: string
  eventType: AuditEventType
  actorId: string | null
  actorName: string
  targetRequestId: string
  targetType: string
  targetId: string
  reason: string | null
  occurredAt: string
}

export interface AuditLogPage {
  entries: AuditLogEntry[]
  page: number
  pageSize: number
  total: number
}
