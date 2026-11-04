import type {
  AuditEventType,
  AuditLogEntry,
  AuditLogPage,
} from '../data/auditLogs'
import { auditEventTypes } from '../data/auditLogs'
import { apiFetch, getApiErrorMessage } from './http'

const auditEventTypeSet = new Set<string>(auditEventTypes)

function isAuditEventType(value: string): boolean {
  return auditEventTypeSet.has(value)
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return (
    typeof value === 'object' &&
    value !== null &&
    !Array.isArray(value)
  )
}

function isAuditLogEntry(value: unknown): value is AuditLogEntry {
  return (
    isRecord(value) &&
    typeof value.id === 'string' &&
    typeof value.eventType === 'string' &&
    isAuditEventType(value.eventType) &&
    (value.actorId === null || typeof value.actorId === 'string') &&
    typeof value.actorName === 'string' &&
    typeof value.targetRequestId === 'string' &&
    typeof value.targetType === 'string' &&
    typeof value.targetId === 'string' &&
    typeof value.occurredAt === 'string' &&
    !Number.isNaN(Date.parse(value.occurredAt))
  )
}

export async function getAuditLogs(
  page: number,
  eventType: AuditEventType | 'all',
): Promise<AuditLogPage> {
  const query = new URLSearchParams({ page: String(page) })
  if (eventType !== 'all') {
    query.set('eventType', eventType)
  }

  const response = await apiFetch(`/api/audit-logs?${query.toString()}`)
  if (!response.ok) {
    throw new Error(
      await getApiErrorMessage(
        response,
        'تعذر تحميل سجل التدقيق. يرجى المحاولة مجدداً.',
      ),
    )
  }

  const data: unknown = await response.json()
  if (
    !isRecord(data) ||
    !Array.isArray(data.entries) ||
    !data.entries.every(isAuditLogEntry) ||
    typeof data.page !== 'number' ||
    !Number.isInteger(data.page) ||
    typeof data.pageSize !== 'number' ||
    !Number.isInteger(data.pageSize) ||
    typeof data.total !== 'number' ||
    !Number.isInteger(data.total) ||
    data.total < 0
  ) {
    throw new Error('Invalid audit logs API response.')
  }

  return {
    entries: data.entries,
    page: data.page,
    pageSize: data.pageSize,
    total: data.total,
  }
}
