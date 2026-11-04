import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'

import type {
  AccessRequest,
  AccessRequestStatus,
} from '../data/accessRequests'
import { resolveEntitlement } from '../data/resources'
import type { User } from '../data/users'
import type { AccessRequestDecision } from '../utils/accessRequests'
import { getAccessRequestDisplayStatus } from '../utils/accessRequests'
import {
  formatLocalDateTime,
  formatNumber,
  getRequestStatusLabel,
} from '../utils/arabicPresentation'

interface AccessRequestsPageProps {
  requests: AccessRequest[]
  users: User[]
  currentRequesterId: string
  canReviewRequests: boolean
  actionError?: string | null
  onReviewRequest: (
    requestId: string,
    decision: AccessRequestDecision,
  ) => void | Promise<void>
  onCancelRequest: (
    requestId: string,
  ) => void | Promise<void>
}

const statusBorderClasses: Record<AccessRequestStatus | 'all', string> = {
  all: 'border-t-haseen-teal',
  pending: 'border-t-haseen-amber-line',
  approved: 'border-t-haseen-green',
  rejected: 'border-t-haseen-red',
  cancelled: 'border-t-haseen-gray',
  expired: 'border-t-haseen-blue',
}

const statusBadgeClasses: Record<AccessRequestStatus, string> = {
  pending: 'border-haseen-amber-soft bg-haseen-amber-soft text-haseen-amber-dark',
  approved: 'border-haseen-green-soft bg-haseen-green-soft text-haseen-green-dark',
  rejected: 'border-haseen-red-soft bg-haseen-red-soft text-haseen-red-dark',
  cancelled: 'border-haseen-gray-soft bg-haseen-gray-soft text-haseen-muted',
  expired: 'border-haseen-blue-soft bg-haseen-blue-soft text-haseen-blue',
}

function resolveAccessRequestAccessDetails(request: AccessRequest) {
  return resolveEntitlement(request.entitlementId)
}

function AccessRequestsPage({
  requests,
  users,
  currentRequesterId,
  canReviewRequests,
  actionError = null,
  onReviewRequest,
  onCancelRequest,
}: AccessRequestsPageProps) {
  const [now, setNow] = useState(() => new Date())
  const [processingRequestId, setProcessingRequestId] =
    useState<string | null>(null)
  const [statusFilter, setStatusFilter] =
    useState<AccessRequestStatus | 'all'>('all')
  const [searchQuery, setSearchQuery] = useState('')
  const [sortOrder, setSortOrder] = useState<'newest' | 'oldest'>('newest')

  useEffect(() => {
    const intervalId = window.setInterval(() => {
      setNow(new Date())
    }, 15_000)

    return () => {
      window.clearInterval(intervalId)
    }
  }, [])

  async function handleRequestAction(
    requestId: string,
    action: () => void | Promise<void>,
  ): Promise<void> {
    if (processingRequestId !== null) {
      return
    }

    setProcessingRequestId(requestId)

    try {
      await action()
    } finally {
      setProcessingRequestId(null)
    }
  }

  const normalizedQuery = searchQuery.trim().toLowerCase()
  const hasActiveFilters = statusFilter !== 'all' || normalizedQuery !== ''
  const filteredRequests = requests.filter((request) => {
    const displayStatus = getAccessRequestDisplayStatus(request, now)
    const matchesStatus =
      statusFilter === 'all' || displayStatus === statusFilter

    if (!matchesStatus) return false
    if (!normalizedQuery) return true

    const requester = users.find((user) => user.id === request.requesterId)
    const accessDetails = resolveAccessRequestAccessDetails(request)
    const searchableValues = [
      request.id,
      request.requesterId,
      request.entitlementId,
      requester?.name,
      accessDetails.entitlementLabel,
      accessDetails.resourceLabel,
      request.reason,
      displayStatus,
    ]

    return searchableValues.some((value) =>
      value?.toLowerCase().includes(normalizedQuery),
    )
  }).sort((first, second) => {
    const firstTime = Date.parse(first.requestedAt)
    const secondTime = Date.parse(second.requestedAt)
    return sortOrder === 'newest'
      ? secondTime - firstTime
      : firstTime - secondTime
  })

  const statusCounts = requests.reduce<Record<AccessRequestStatus, number>>(
    (counts, request) => {
      const status = getAccessRequestDisplayStatus(request, now)
      counts[status] += 1
      return counts
    },
    {
      pending: 0,
      approved: 0,
      rejected: 0,
      cancelled: 0,
      expired: 0,
    },
  )

  const summaries: Array<{
    status: AccessRequestStatus | 'all'
    label: string
    count: number
  }> = [
    { status: 'all', label: 'إجمالي الطلبات', count: requests.length },
    { status: 'pending', label: 'قيد الانتظار', count: statusCounts.pending },
    { status: 'approved', label: 'تمت الموافقة', count: statusCounts.approved },
    { status: 'rejected', label: 'مرفوضة', count: statusCounts.rejected },
    { status: 'cancelled', label: 'ملغاة', count: statusCounts.cancelled },
    { status: 'expired', label: 'منتهية الصلاحية', count: statusCounts.expired },
  ]

  return (
    <div className="grid gap-6 pb-9">
      <header className="flex flex-wrap items-center justify-between gap-5">
        <div>
          <span className="text-xs font-extrabold text-haseen-teal">إدارة الوصول</span>
          <h1 className="my-1 text-[clamp(1.65rem,3vw,2rem)] font-extrabold leading-[1.4] text-haseen-heading">
            طلبات الوصول
          </h1>
          <p className="m-0 text-haseen-muted">
            تابع طلبات الوصول المؤقتة واتخذ الإجراء المناسب.
          </p>
        </div>
        <Link
          className="inline-flex min-h-11 items-center justify-center rounded-control border border-haseen-primary bg-haseen-primary px-5 py-2 font-bold text-white no-underline transition-colors hover:border-haseen-primary-hover hover:bg-haseen-primary-hover hover:text-white"
          to="/access-requests/create"
        >
          إنشاء طلب وصول
        </Link>
      </header>

      {actionError && (
        <p
          className="m-0 rounded-control border border-haseen-red-soft bg-haseen-red-soft px-4 py-3 font-semibold text-haseen-red-dark"
          role="alert"
        >
          {actionError}
        </p>
      )}

      <section
        className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,145px),1fr))] gap-3"
        aria-label="ملخص طلبات الوصول"
      >
        {summaries.map(({ status, label, count }) => (
          <button
            key={status}
            type="button"
            className={`flex min-h-[94px] w-full flex-col items-start gap-1.5 rounded-xl border border-haseen-line border-t-[3px] bg-haseen-surface px-4 py-3.5 text-start shadow-haseen-card transition hover:border-x-[#a6bacb] hover:bg-[#fbfdff] aria-pressed:ring-2 aria-pressed:ring-[#77adbd] ${statusBorderClasses[status]}`}
            aria-pressed={statusFilter === status}
            onClick={() => setStatusFilter(status)}
          >
            <span className="text-sm font-semibold text-haseen-muted">{label}</span>
            <strong className="text-2xl font-extrabold leading-tight text-haseen-heading">
              {formatNumber(count)}
            </strong>
          </button>
        ))}
      </section>

      <section
        className="grid grid-cols-[minmax(220px,2fr)_minmax(160px,1fr)_minmax(160px,1fr)_auto] items-end gap-3 rounded-haseen-card border border-haseen-line bg-haseen-surface p-4 shadow-haseen-card max-[760px]:grid-cols-2 max-[520px]:grid-cols-1"
        aria-label="البحث والتصفية"
      >
        <div className="grid gap-1.5">
          <label className="text-sm font-bold text-haseen-heading" htmlFor="request-search">
            البحث في الطلبات
          </label>
          <input
            className="min-w-0 rounded-control border border-haseen-line bg-white px-3 py-2 text-haseen-ink placeholder:text-haseen-muted focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-[#68b6cc]"
            id="request-search"
            type="search"
            value={searchQuery}
            onChange={(event) => setSearchQuery(event.target.value)}
            placeholder="ابحث باسم مقدم الطلب أو الصلاحية أو السبب..."
            dir="auto"
          />
        </div>

        <div className="grid gap-1.5">
          <label className="text-sm font-bold text-haseen-heading" htmlFor="status-filter">
            تصفية حسب الحالة
          </label>
          <select
            className="min-w-0 rounded-control border border-haseen-line bg-white px-3 py-2 text-haseen-ink focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-[#68b6cc]"
            id="status-filter"
            value={statusFilter}
            onChange={(event) => {
              const value = event.target.value
              if (
                value === 'all' ||
                value === 'pending' ||
                value === 'approved' ||
                value === 'rejected' ||
                value === 'cancelled' ||
                value === 'expired'
              ) {
                setStatusFilter(value)
              }
            }}
          >
            <option value="all">كل الحالات</option>
            <option value="pending">قيد الانتظار</option>
            <option value="approved">تمت الموافقة</option>
            <option value="rejected">مرفوض</option>
            <option value="cancelled">ملغي</option>
            <option value="expired">منتهي الصلاحية</option>
          </select>
        </div>

        <div className="grid gap-1.5">
          <label className="text-sm font-bold text-haseen-heading" htmlFor="sort-order">
            الترتيب حسب التاريخ
          </label>
          <select
            className="min-w-0 rounded-control border border-haseen-line bg-white px-3 py-2 text-haseen-ink focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-[#68b6cc]"
            id="sort-order"
            value={sortOrder}
            onChange={(event) => {
              const value = event.target.value
              if (value === 'newest' || value === 'oldest') {
                setSortOrder(value)
              }
            }}
          >
            <option value="newest">الأحدث أولاً</option>
            <option value="oldest">الأقدم أولاً</option>
          </select>
        </div>

        {hasActiveFilters && (
          <button
            className="min-h-11 rounded-control border border-haseen-line bg-haseen-gray-soft px-4 py-2 font-bold text-haseen-heading hover:bg-[#e7edf3]"
            type="button"
            onClick={() => {
              setSearchQuery('')
              setStatusFilter('all')
            }}
          >
            مسح عوامل التصفية
          </button>
        )}
      </section>

      {requests.length > 0 && (
        <p className="m-0 text-sm text-haseen-muted" aria-live="polite">
          عرض {formatNumber(filteredRequests.length)} من أصل {formatNumber(requests.length)} طلب
        </p>
      )}

      {requests.length === 0 ? (
        <div className="grid min-h-48 place-items-center rounded-haseen-card border border-dashed border-haseen-line bg-haseen-surface px-6 py-10 text-center shadow-haseen-card">
          <p className="m-0 font-semibold text-haseen-muted">
            لم يتم تقديم أي طلب وصول حتى الآن.
          </p>
        </div>
      ) : (
        <div className="w-full overflow-x-auto rounded-[14px] border border-haseen-line bg-haseen-surface shadow-haseen-card">
          <table className="w-full min-w-[1080px] border-collapse text-start text-[0.92rem]">
            <caption className="px-4 py-3.5 text-start text-base font-extrabold text-haseen-heading">
              طلبات الوصول المقدمة
            </caption>

            <thead className="bg-[#f3f7fa] text-haseen-heading">
              <tr>
                <th className="whitespace-nowrap px-3.5 py-3 text-start font-extrabold" scope="col">الصلاحية المطلوبة</th>
                <th className="whitespace-nowrap px-3.5 py-3 text-start font-extrabold" scope="col">مقدم الطلب</th>
                <th className="whitespace-nowrap px-3.5 py-3 text-start font-extrabold" scope="col">المدة</th>
                <th className="whitespace-nowrap px-3.5 py-3 text-start font-extrabold" scope="col">الحالة</th>
                <th className="whitespace-nowrap px-3.5 py-3 text-start font-extrabold" scope="col">السبب</th>
                <th className="whitespace-nowrap px-3.5 py-3 text-start font-extrabold" scope="col">تاريخ الطلب</th>
                <th className="whitespace-nowrap px-3.5 py-3 text-start font-extrabold" scope="col">تاريخ الانتهاء</th>
                <th className="whitespace-nowrap px-3.5 py-3 text-start font-extrabold" scope="col">الإجراءات</th>
              </tr>
            </thead>

            <tbody>
              {filteredRequests.length === 0 ? (
                <tr>
                  <td className="border-b border-haseen-divider px-3.5 py-8 text-center text-haseen-muted" colSpan={8}>
                    لا توجد طلبات تطابق البحث أو الحالة المحددة.
                  </td>
                </tr>
              ) : (
                filteredRequests.map((request) => {
                  const requester = users.find(
                    (user) => user.id === request.requesterId,
                  )
                  const accessDetails = resolveAccessRequestAccessDetails(request)
                  const displayStatus = getAccessRequestDisplayStatus(request, now)
                  const isProcessing = processingRequestId === request.id
                  const actionButtonClass =
                    'm-0.5 min-h-9 rounded-control px-3 py-1.5 text-sm font-bold disabled:cursor-not-allowed disabled:opacity-60'

                  return (
                    <tr className="hover:bg-[#f8fbfd] [&:last-child>td]:border-b-0" key={request.id}>
                      <td className="border-b border-haseen-divider px-3.5 py-3 align-top text-haseen-heading">
                        {accessDetails.displayLabel}
                      </td>
                      <td className="border-b border-haseen-divider px-3.5 py-3 align-top">
                        <bdi dir="auto">{requester?.name ?? 'مستخدم غير معروف'}</bdi>
                        <br />
                        <small><bdi dir="ltr">{request.requesterId}</bdi></small>
                      </td>
                      <td className="border-b border-haseen-divider px-3.5 py-3 align-top whitespace-nowrap">
                        {formatNumber(request.requestedDurationHours)} ساعة
                      </td>
                      <td className="border-b border-haseen-divider px-3.5 py-3 align-top">
                        <span className={`inline-flex items-center justify-center whitespace-nowrap rounded-full border px-2.5 py-1 text-[0.82rem] font-bold leading-relaxed ${statusBadgeClasses[displayStatus]}`}>
                          {getRequestStatusLabel(displayStatus)}
                        </span>
                      </td>
                      <td className="max-w-[280px] border-b border-haseen-divider px-3.5 py-3 align-top">
                        <bdi className="break-words" dir="auto">{request.reason}</bdi>
                      </td>
                      <td className="border-b border-haseen-divider px-3.5 py-3 align-top whitespace-nowrap">
                        <bdi dir="auto">{formatLocalDateTime(request.requestedAt)}</bdi>
                      </td>
                      <td className="border-b border-haseen-divider px-3.5 py-3 align-top whitespace-nowrap">
                        {request.status === 'approved' || request.status === 'expired'
                          ? <bdi dir="auto">{formatLocalDateTime(request.expiresAt)}</bdi>
                          : '—'}
                      </td>
                      <td className="min-w-[190px] border-b border-haseen-divider px-3.5 py-3 align-top">
                        {request.status === 'pending' ? (
                          <div className="flex flex-wrap items-center gap-1">
                            {isProcessing && (
                              <span className="basis-full text-sm font-semibold text-haseen-primary-hover" role="status">
                                جارٍ تنفيذ الإجراء...
                              </span>
                            )}
                            {canReviewRequests && (
                              <>
                                <button
                                  className={`${actionButtonClass} border border-haseen-green bg-haseen-green-soft text-haseen-green-dark hover:bg-[#d8eee2]`}
                                  type="button"
                                  disabled={processingRequestId !== null}
                                  onClick={() => {
                                    void handleRequestAction(request.id, () =>
                                      onReviewRequest(request.id, 'approve'),
                                    )
                                  }}
                                >
                                  موافقة
                                </button>
                                <button
                                  className={`${actionButtonClass} border border-haseen-red bg-haseen-red-soft text-haseen-red-dark hover:bg-[#f5e1e1]`}
                                  type="button"
                                  disabled={processingRequestId !== null}
                                  onClick={() => {
                                    void handleRequestAction(request.id, () =>
                                      onReviewRequest(request.id, 'reject'),
                                    )
                                  }}
                                >
                                  رفض
                                </button>
                              </>
                            )}
                            {request.requesterId === currentRequesterId && (
                              <button
                                className={`${actionButtonClass} border border-haseen-line bg-white text-haseen-heading hover:bg-haseen-gray-soft`}
                                type="button"
                                disabled={processingRequestId !== null}
                                onClick={() => {
                                  void handleRequestAction(request.id, () =>
                                    onCancelRequest(request.id),
                                  )
                                }}
                              >
                                إلغاء الطلب
                              </button>
                            )}
                            {!canReviewRequests &&
                              request.requesterId !== currentRequesterId && (
                                <span className="text-sm text-haseen-muted">
                                  لا توجد إجراءات متاحة
                                </span>
                              )}
                          </div>
                        ) : (
                          <span className="text-sm text-haseen-muted">
                            لا توجد إجراءات متاحة
                          </span>
                        )}
                      </td>
                    </tr>
                  )
                })
              )}
            </tbody>
          </table>
        </div>
      )}
    </div>
  )
}

export default AccessRequestsPage
