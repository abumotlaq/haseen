import { useEffect, useState } from 'react'

import { getAuditLogs } from '../api/auditLogs'
import type {
  AuditEventType,
  AuditLogPage as AuditLogPageData,
} from '../data/auditLogs'
import { auditEventTypes } from '../data/auditLogs'
import {
  formatLocalDateTime,
  formatNumber,
} from '../utils/arabicPresentation'

type LoadState =
  | { kind: 'loading' }
  | { kind: 'error'; message: string }
  | { kind: 'success'; data: AuditLogPageData }

const eventLabels: Record<AuditEventType, string> = {
  'request.created': 'إنشاء طلب',
  'request.approved': 'الموافقة على طلب',
  'request.rejected': 'رفض طلب',
  'request.cancelled': 'إلغاء طلب',
  'request.expired': 'انتهاء صلاحية طلب',
  'access_review.campaign_created': 'إنشاء حملة مراجعة وصول',
  'access_review.access_retained': 'الإبقاء على الصلاحية',
  'access_review.revocation_recommended': 'التوصية بإلغاء الصلاحية',
  'account_access.authorization_denied': 'رفض طلب رابط دخول الحساب',
  'account_access.delivery_unavailable': 'تعذر إرسال رابط دخول الحساب',
  'permission.assignment_granted': 'منح صلاحية مباشرة',
  'permission.assignment_revoked': 'إلغاء صلاحية',
  'access_review.remediation_completed': 'إكمال معالجة مراجعة الوصول',
  'system_admin.bootstrap': 'تهيئة مسؤول النظام',
}

function isAuditEventType(value: string): value is AuditEventType {
  return auditEventTypes.some((eventType) => eventType === value)
}

function AuditLogPage() {
  const [eventFilter, setEventFilter] = useState<AuditEventType | 'all'>('all')
  const [page, setPage] = useState(1)
  const [retryVersion, setRetryVersion] = useState(0)
  const requestKey = JSON.stringify([page, eventFilter, retryVersion])
  const [loadResult, setLoadResult] = useState<{
    key: string
    state: LoadState
  }>({
    key: '',
    state: { kind: 'loading' },
  })
  const state = loadResult.key === requestKey
    ? loadResult.state
    : { kind: 'loading' as const }

  useEffect(() => {
    let active = true

    void getAuditLogs(page, eventFilter)
      .then((data) => {
        if (active) {
          setLoadResult({
            key: requestKey,
            state: { kind: 'success', data },
          })
        }
      })
      .catch(() => {
        if (active) {
          setLoadResult({
            key: requestKey,
            state: {
              kind: 'error',
              message: 'تعذر تحميل سجل التدقيق. يرجى المحاولة مجدداً.',
            },
          })
        }
      })

    return () => {
      active = false
    }
  }, [eventFilter, page, requestKey, retryVersion])

  const totalPages = state.kind === 'success'
    ? Math.ceil(state.data.total / state.data.pageSize)
    : 0

  return (
    <>
      <h1>سجل التدقيق</h1>
      <p>سجل موثق للتغييرات التي طرأت على طلبات الوصول.</p>

      <div className="request-filters">
        <label htmlFor="audit-event-filter">تصفية حسب الحدث</label>
        <select
          id="audit-event-filter"
          value={eventFilter}
          onChange={(event) => {
            const value = event.target.value
            if (value === 'all' || isAuditEventType(value)) {
              setEventFilter(value)
              setPage(1)
            }
          }}
        >
          <option value="all">كل الأحداث</option>
          {auditEventTypes.map((eventType) => (
            <option key={eventType} value={eventType}>
              {eventLabels[eventType]}
            </option>
          ))}
        </select>
      </div>

      {state.kind === 'loading' && (
        <p role="status">جارٍ تحميل سجل التدقيق...</p>
      )}

      {state.kind === 'error' && (
        <>
          <p role="alert">{state.message}</p>
          <button
            type="button"
            onClick={() => setRetryVersion((version) => version + 1)}
          >
            إعادة تحميل سجل التدقيق
          </button>
        </>
      )}

      {state.kind === 'success' && state.data.entries.length === 0 && (
        <p>لا توجد أحداث مسجلة.</p>
      )}

      {state.kind === 'success' && state.data.entries.length > 0 && (
        <>
          <div className="table-container">
            <table
              className="permissions-table"
              aria-label="سجلات التدقيق"
            >
              <thead>
                <tr>
                  <th scope="col">الحدث</th>
                  <th scope="col">المنفذ</th>
                  <th scope="col">العنصر المستهدف</th>
                  <th scope="col">السبب</th>
                  <th scope="col">التاريخ والوقت</th>
                </tr>
              </thead>
              <tbody>
                {state.data.entries.map((entry) => (
                  <tr key={entry.id}>
                    <td>{eventLabels[entry.eventType]}</td>
                    <td>
                      <bdi dir="auto">{entry.actorName}</bdi>
                      {entry.actorId && (
                        <bdi className="audit-actor-id" dir="ltr"> ({entry.actorId})</bdi>
                      )}
                    </td>
                    <td>
                      <span>
                        {entry.targetType === 'access_review_campaign'
                          ? 'حملة مراجعة'
                          : entry.targetType === 'access_review_item'
                            ? 'بند مراجعة'
                            : entry.targetType === 'account_access'
                              ? 'دخول حساب'
                                : entry.targetType === 'permission_assignment'
                                  ? 'تعيين صلاحية'
                                  : entry.targetType === 'role_permission'
                                    ? 'صلاحية دور'
                                    : entry.targetType === 'system_admin'
                                      ? 'مسؤول النظام'
                              : 'طلب وصول'}
                      </span>{' '}
                      <bdi dir="ltr">
                        {entry.targetId ?? entry.targetRequestId ?? '—'}
                      </bdi>
                    </td>
                    <td>{entry.reason ?? '—'}</td>
                    <td>
                      <time dateTime={entry.occurredAt} dir="auto">
                        {formatLocalDateTime(entry.occurredAt)}
                      </time>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p aria-live="polite">
            عرض {formatNumber((page - 1) * state.data.pageSize + 1)}–
            {formatNumber((page - 1) * state.data.pageSize + state.data.entries.length)} من أصل{' '}
            {formatNumber(state.data.total)} حدث
          </p>
          <div>
            <button
              type="button"
              disabled={page <= 1}
              onClick={() => setPage((current) => current - 1)}
            >
              الصفحة السابقة
            </button>
            <span> الصفحة {formatNumber(page)} من {formatNumber(totalPages)} </span>
            <button
              type="button"
              disabled={page >= totalPages}
              onClick={() => setPage((current) => current + 1)}
            >
              الصفحة التالية
            </button>
          </div>
        </>
      )}
    </>
  )
}

export default AuditLogPage
