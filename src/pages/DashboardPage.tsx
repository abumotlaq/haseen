import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { getAccessReviewCampaigns } from '../api/accessReviews'
import type { AccessRequest } from '../data/accessRequests'
import type {
  AccessReviewCampaignSummary,
} from '../data/accessReviews'
import type { User, UserRole } from '../data/users'
import {
  formatLocalDateTime,
  formatNumber,
  getRoleLabel,
} from '../utils/arabicPresentation'

const roles: UserRole[] = [
  'Administrator',
  'Manager',
  'Developer',
  'Analyst',
  'Viewer',
]

const requestStatusLabels: Record<AccessRequest['status'], string> = {
  pending: 'قيد الانتظار',
  approved: 'تمت الموافقة',
  rejected: 'مرفوض',
  cancelled: 'ملغي',
  expired: 'منتهي الصلاحية',
}

type CampaignLoadState =
  | { kind: 'loading' }
  | { kind: 'error' }
  | { kind: 'success'; campaigns: AccessReviewCampaignSummary[] }

interface DashboardPageProps {
  users: User[]
  usersLoading: boolean
  usersError: string | null
  retryUsers: () => void
  canReadUsers: boolean
  requests: AccessRequest[]
  requestsLoading: boolean
  requestsError: string | null
  retryRequests: () => void
  permissions: readonly string[]
}

interface DashboardIconProps {
  name: 'users' | 'requests' | 'reviews' | 'arrow' | 'clock'
  className?: string
}

function DashboardIcon({ name, className = 'size-5 shrink-0' }: DashboardIconProps) {
  const paths: Record<DashboardIconProps['name'], string> = {
    users: 'M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2 M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8 M22 21v-2a4 4 0 0 0-3-3.87 M16 3.13a4 4 0 0 1 0 7.75',
    requests: 'M8 6h13 M8 12h13 M8 18h13 M3 6h.01 M3 12h.01 M3 18h.01',
    reviews: 'M9 11l3 3L22 4 M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11',
    arrow: 'M5 12h14 M12 5l7 7-7 7',
    clock: 'M12 8v4l3 2 M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0',
  }

  return (
    <svg
      aria-hidden="true"
      className={className}
      fill="none"
      viewBox="0 0 24 24"
    >
      <path
        d={paths[name]}
        stroke="currentColor"
        strokeLinecap="round"
        strokeLinejoin="round"
        strokeWidth="1.8"
      />
    </svg>
  )
}

function DashboardPage({
  users,
  usersLoading,
  usersError,
  retryUsers,
  canReadUsers,
  requests,
  requestsLoading,
  requestsError,
  retryRequests,
  permissions,
}: DashboardPageProps) {
  const canReadReviews = permissions.includes('access-reviews.read')
  const [campaignRetry, setCampaignRetry] = useState(0)
  const [campaignState, setCampaignState] =
    useState<CampaignLoadState>({ kind: 'loading' })

  useEffect(() => {
    if (!canReadReviews) return

    let active = true
    void getAccessReviewCampaigns('all')
      .then((campaigns) => {
        if (active) setCampaignState({ kind: 'success', campaigns })
      })
      .catch(() => {
        if (active) setCampaignState({ kind: 'error' })
      })

    return () => {
      active = false
    }
  }, [canReadReviews, campaignRetry])

  const activeUsers = users.filter((user) => user.status === 'active').length
  const inactiveUsers = users.filter((user) => user.status === 'inactive').length
  const pendingRequests = requests.filter(
    (request) => request.status === 'pending',
  ).length
  const activeCampaigns = campaignState.kind === 'success'
    ? campaignState.campaigns.filter(
      (campaign) => campaign.status === 'in_progress',
    ).length
    : null
  const roleCounts = roles.map((role) => ({
    role,
    count: users.filter((user) => user.role === role).length,
  }))
  const userById = new Map(users.map((user) => [user.id, user]))
  const recentRequests = [...requests]
    .sort((first, second) => {
      const firstTime = Date.parse(first.requestedAt)
      const secondTime = Date.parse(second.requestedAt)
      return (Number.isNaN(secondTime) ? 0 : secondTime) -
        (Number.isNaN(firstTime) ? 0 : firstTime)
    })
    .slice(0, 5)

  const quickLinks = [
    {
      label: 'طلبات الوصول',
      description: 'متابعة الطلبات المقدمة ومعالجتها',
      to: '/access-requests',
      icon: 'requests' as const,
      visible: true,
    },
    {
      label: 'طلب صلاحية',
      description: 'تقديم طلب وصول جديد',
      to: '/access-requests/create',
      icon: 'arrow' as const,
      visible: true,
    },
    {
      label: 'إدارة المستخدمين',
      description: 'استعراض المستخدمين وحالة حساباتهم',
      to: '/users',
      icon: 'users' as const,
      visible: permissions.includes('users.read'),
    },
    {
      label: 'الأدوار والصلاحيات',
      description: 'استعراض الأدوار وصلاحياتها',
      to: '/roles',
      icon: 'reviews' as const,
      visible: permissions.includes('roles.read'),
    },
    {
      label: 'مصفوفة الصلاحيات',
      description: 'إدارة الصلاحيات الممنوحة للأدوار',
      to: '/permission-matrix',
      icon: 'reviews' as const,
      visible: permissions.includes('roles.update'),
    },
    {
      label: 'مراجعات الوصول',
      description: 'عرض حملات اعتماد الصلاحيات',
      to: '/access-reviews',
      icon: 'reviews' as const,
      visible: canReadReviews,
    },
    {
      label: 'سجل التدقيق',
      description: 'متابعة الأنشطة المسجلة',
      to: '/audit-logs',
      icon: 'clock' as const,
      visible: permissions.includes('audit-logs.read'),
    },
  ].filter((item) => item.visible)

  return (
    <div className="grid gap-6 pb-9 max-[760px]:gap-4">
      <header className="flex items-center justify-between gap-6 rounded-[22px] border border-haseen-line bg-linear-to-br from-white via-haseen-teal-soft to-white p-[clamp(22px,4vw,38px)] shadow-haseen-card max-[760px]:p-[22px] max-[420px]:items-start max-[420px]:gap-3 max-[420px]:p-[18px]">
        <div>
          <span className="text-xs font-extrabold text-haseen-teal">مركز الحوكمة</span>
          <h1 className="my-1 text-[clamp(1.65rem,3vw,2.1rem)] font-extrabold leading-[1.4] text-haseen-heading">لوحة المعلومات</h1>
          <p className="m-0 text-haseen-muted">
            نظرة تنفيذية على الهويات وطلبات الوصول ومراجعات الصلاحيات.
          </p>
        </div>
        <div className="grid size-[76px] shrink-0 place-items-center rounded-[22px] border border-[#c8e0e5] bg-[#e7f4f6] text-haseen-primary max-[760px]:size-[58px] max-[760px]:rounded-[17px] max-[420px]:size-11 max-[420px]:rounded-[13px]" aria-hidden="true">
          <DashboardIcon name="reviews" className="size-[38px] max-[760px]:size-[30px] max-[420px]:size-6" />
        </div>
      </header>

      <section className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,230px),1fr))] gap-4 max-[760px]:gap-[11px]" aria-label="مؤشرات الحوكمة">
        {canReadUsers && (
          <article className="grid min-h-[162px] gap-[15px] rounded-haseen-card border border-haseen-line border-t-4 border-t-haseen-teal bg-haseen-surface p-5 shadow-haseen-card max-[760px]:min-h-[145px] max-[760px]:p-[17px]">
            <div className="flex items-center justify-between gap-3 text-[0.94rem] font-bold text-haseen-muted">
              <span>المستخدمون النشطون</span>
              <span className="grid size-[42px] shrink-0 place-items-center rounded-[13px] bg-haseen-teal-soft text-haseen-teal"><DashboardIcon name="users" /></span>
            </div>
            {usersLoading
              ? <span className="text-2xl font-extrabold text-haseen-heading" role="status">جارٍ التحميل...</span>
              : usersError
                ? (
                  <div className="flex items-center justify-between gap-2 text-haseen-muted">
                    <span>غير متاح</span>
                    <button className="min-h-9 px-2 py-1 text-sm font-bold text-haseen-primary-hover" type="button" onClick={retryUsers}>إعادة المحاولة</button>
                  </div>
                )
                : (
                  <>
                    <strong className="text-[2rem] font-extrabold leading-tight text-haseen-heading">{formatNumber(activeUsers)}</strong>
                    <span className="self-end text-[0.85rem] text-haseen-muted">
                      من أصل {formatNumber(users.length)} مستخدم
                      {' · '}
                      {formatNumber(inactiveUsers)} غير نشط
                    </span>
                  </>
                )}
          </article>
        )}

        <article className="grid min-h-[162px] gap-[15px] rounded-haseen-card border border-haseen-line border-t-4 border-t-haseen-amber-line bg-haseen-surface p-5 shadow-haseen-card max-[760px]:min-h-[145px] max-[760px]:p-[17px]">
          <div className="flex items-center justify-between gap-3 text-[0.94rem] font-bold text-haseen-muted">
            <span>طلبات تنتظر الإجراء</span>
            <span className="grid size-[42px] shrink-0 place-items-center rounded-[13px] bg-haseen-amber-soft text-haseen-amber"><DashboardIcon name="requests" /></span>
          </div>
          {requestsLoading
            ? <span className="text-2xl font-extrabold text-haseen-heading" role="status">جارٍ التحميل...</span>
            : requestsError
              ? (
                <div className="flex items-center justify-between gap-2 text-haseen-muted">
                  <span>غير متاح</span>
                  <button className="min-h-9 px-2 py-1 text-sm font-bold text-haseen-primary-hover" type="button" onClick={retryRequests}>إعادة المحاولة</button>
                </div>
              )
              : (
                <>
                  <strong className="text-[2rem] font-extrabold leading-tight text-haseen-heading">{formatNumber(pendingRequests)}</strong>
                  <span className="self-end text-[0.85rem] text-haseen-muted">طلبات بحالة قيد الانتظار</span>
                </>
              )}
        </article>

        {canReadReviews && (
          <article className="grid min-h-[162px] gap-[15px] rounded-haseen-card border border-haseen-line border-t-4 border-t-haseen-blue bg-haseen-surface p-5 shadow-haseen-card max-[760px]:min-h-[145px] max-[760px]:p-[17px]">
            <div className="flex items-center justify-between gap-3 text-[0.94rem] font-bold text-haseen-muted">
              <span>حملات مراجعة نشطة</span>
              <span className="grid size-[42px] shrink-0 place-items-center rounded-[13px] bg-haseen-blue-soft text-haseen-blue"><DashboardIcon name="reviews" /></span>
            </div>
            {campaignState.kind === 'loading'
              ? <span className="text-2xl font-extrabold text-haseen-heading" role="status">جارٍ التحميل...</span>
              : campaignState.kind === 'error'
                ? (
                  <div className="flex items-center justify-between gap-2 text-haseen-muted">
                    <span>غير متاح</span>
                    <button
                      className="min-h-9 px-2 py-1 text-sm font-bold text-haseen-primary-hover"
                      type="button"
                      onClick={() => {
                        setCampaignState({ kind: 'loading' })
                        setCampaignRetry((retry) => retry + 1)
                      }}
                    >
                      إعادة المحاولة
                    </button>
                  </div>
                )
                : (
                  <>
                    <strong className="text-[2rem] font-extrabold leading-tight text-haseen-heading">{formatNumber(activeCampaigns ?? 0)}</strong>
                    <span className="self-end text-[0.85rem] text-haseen-muted">حملات قيد التنفيذ</span>
                  </>
                )}
          </article>
        )}
      </section>

      <div className="grid grid-cols-[minmax(0,1.35fr)_minmax(280px,0.85fr)] items-start gap-5 max-[900px]:grid-cols-1">
        <section className="min-w-0 rounded-haseen-card border border-haseen-line bg-haseen-surface p-[clamp(18px,2.5vw,26px)] shadow-haseen-card" aria-labelledby="dashboard-activity-title">
          <div className="mb-[18px] flex items-center justify-between gap-3.5">
            <div>
              <span className="text-xs font-extrabold text-haseen-teal">آخر المستجدات</span>
              <h2 className="mt-1 text-lg text-haseen-heading" id="dashboard-activity-title">طلبات الوصول الأخيرة</h2>
            </div>
            <Link className="inline-flex shrink-0 items-center gap-2 text-sm font-bold text-haseen-primary no-underline hover:text-haseen-primary-hover" to="/access-requests">
              عرض الطلبات <DashboardIcon name="arrow" className="size-[17px] -scale-x-100" />
            </Link>
          </div>

          {requestsLoading ? (
            <p className="my-0 flex min-h-[76px] items-center text-haseen-muted" role="status">جارٍ تحميل الطلبات...</p>
          ) : requestsError ? (
            <div className="flex min-h-[76px] flex-wrap items-center justify-between gap-2 text-haseen-muted">
              <p role="alert">تعذر تحميل نشاط الطلبات.</p>
              <button className="min-h-9 px-2 py-1 text-sm font-bold text-haseen-primary-hover" type="button" onClick={retryRequests}>إعادة تحميل الطلبات</button>
            </div>
          ) : recentRequests.length === 0 ? (
            <p className="my-0 flex min-h-[76px] items-center text-haseen-muted">لا توجد طلبات وصول لعرضها حالياً.</p>
          ) : (
            <ul className="m-0 list-none p-0">
              {recentRequests.map((request) => {
                const requester = userById.get(request.requesterId)
                return (
                  <li className="flex min-w-0 items-center gap-[13px] border-t border-haseen-divider py-3.5 max-[420px]:flex-wrap max-[420px]:items-start" key={request.id}>
                    <span className={`size-2.5 shrink-0 rounded-full ${request.status === 'pending' ? 'bg-haseen-amber shadow-[0_0_0_4px_#fcf4e5]' : request.status === 'approved' ? 'bg-haseen-green shadow-[0_0_0_4px_#e8f5ee]' : request.status === 'rejected' || request.status === 'expired' ? 'bg-haseen-red shadow-[0_0_0_4px_#fbefef]' : 'bg-haseen-gray shadow-[0_0_0_4px_#f0f3f6]'}`} />
                    <div className="grid min-w-0 flex-1 gap-0.5">
                      <strong className="overflow-hidden text-ellipsis whitespace-nowrap text-[0.94rem] text-haseen-heading">{request.entitlementId.replaceAll('-', ' ')}</strong>
                      <span className="text-[0.8rem] text-haseen-muted">
                        {requester?.name ?? 'مقدم الطلب'}
                        {' · '}
                        {formatLocalDateTime(request.requestedAt)}
                      </span>
                    </div>
                    <span className={`shrink-0 rounded-full px-2.5 py-1 text-xs font-bold ${request.status === 'pending' ? 'bg-haseen-amber-soft text-haseen-amber-dark' : request.status === 'approved' ? 'bg-haseen-green-soft text-haseen-green-dark' : request.status === 'rejected' || request.status === 'expired' ? 'bg-haseen-red-soft text-haseen-red-dark' : 'bg-haseen-gray-soft text-haseen-muted'} max-[420px]:ms-[23px]`}>
                      {requestStatusLabels[request.status]}
                    </span>
                  </li>
                )
              })}
            </ul>
          )}
        </section>

        <section className="min-w-0 rounded-haseen-card border border-haseen-line bg-haseen-surface p-[clamp(18px,2.5vw,26px)] shadow-haseen-card" aria-labelledby="dashboard-links-title">
          <div className="mb-[18px] flex items-center justify-between gap-3.5">
            <div>
              <span className="text-xs font-extrabold text-haseen-teal">وصول سريع</span>
              <h2 className="mt-1 text-lg text-haseen-heading" id="dashboard-links-title">المهام والمسارات</h2>
            </div>
          </div>
          <ul>
            {quickLinks.map((item) => (
              <li className="border-t border-haseen-divider first:border-0" key={item.to}>
                <Link className="flex min-w-0 items-center gap-3 py-3 text-inherit no-underline" to={item.to}>
                  <span className="grid size-[38px] shrink-0 place-items-center rounded-[11px] bg-haseen-teal-soft text-haseen-teal"><DashboardIcon name={item.icon} /></span>
                  <span className="grid min-w-0 flex-1 gap-px">
                    <strong className="text-[0.9rem] text-haseen-heading">{item.label}</strong>
                    <small className="overflow-hidden text-ellipsis whitespace-nowrap text-xs text-haseen-muted">{item.description}</small>
                  </span>
                  <DashboardIcon name="arrow" className="size-[17px] -scale-x-100 text-haseen-gray" />
                </Link>
              </li>
            ))}
          </ul>
        </section>
      </div>

      {canReadUsers && (
        <section className="min-w-0 rounded-haseen-card border border-haseen-line bg-haseen-surface p-[clamp(18px,2.5vw,26px)] shadow-haseen-card" aria-labelledby="dashboard-roles-title">
          <div className="mb-[18px] flex items-center justify-between gap-3.5">
            <div>
              <span className="text-xs font-extrabold text-haseen-teal">توزيع الهوية</span>
              <h2 className="mt-1 text-lg text-haseen-heading" id="dashboard-roles-title">المستخدمون حسب الدور</h2>
            </div>
          </div>
          {usersLoading ? (
            <p className="my-0 flex min-h-[76px] items-center text-haseen-muted" role="status">جارٍ تحميل بيانات المستخدمين...</p>
          ) : usersError ? (
            <div className="flex min-h-[76px] flex-wrap items-center justify-between gap-2 text-haseen-muted">
              <p role="alert">تعذر تحميل توزيع المستخدمين.</p>
              <button className="min-h-9 px-2 py-1 text-sm font-bold text-haseen-primary-hover" type="button" onClick={retryUsers}>إعادة تحميل المستخدمين</button>
            </div>
          ) : (
            <ul className="m-0 grid list-none grid-cols-[repeat(auto-fit,minmax(min(100%,220px),1fr))] gap-x-7 gap-y-[18px] p-0">
              {roleCounts.map(({ role, count }) => {
                const share = users.length === 0 ? 0 : count / users.length * 100
                return (
                  <li key={role}>
                    <div className="mb-2 flex justify-between gap-3 text-sm text-haseen-muted">
                      <span>{getRoleLabel(role)}</span>
                      <strong className="text-haseen-heading">{formatNumber(count)}</strong>
                    </div>
                    <div
                      className="h-2 overflow-hidden rounded-full bg-haseen-track"
                      role="progressbar"
                      aria-label={`نسبة ${getRoleLabel(role)}`}
                      aria-valuemin={0}
                      aria-valuemax={100}
                      aria-valuenow={Math.round(share)}
                    >
                      <span className="block h-full rounded-full bg-linear-to-l from-haseen-teal to-haseen-teal-light" style={{ inlineSize: `${share}%` }} />
                    </div>
                  </li>
                )
              })}
            </ul>
          )}
        </section>
      )}
    </div>
  )
}

export default DashboardPage
