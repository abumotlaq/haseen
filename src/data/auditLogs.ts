export const auditEventTypes = [
  'request.created',
  'request.approved',
  'request.rejected',
  'request.cancelled',
  'request.expired',
  'access_review.campaign_created',
  'access_review.access_retained',
  'access_review.revocation_recommended',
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
  occurredAt: string
}

export interface AuditLogPage {
  entries: AuditLogEntry[]
  page: number
  pageSize: number
  total: number
}
