import { useEffect, useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import {
  createAccessReviewCampaign,
  getAccessReviewCampaigns,
} from '../api/accessReviews'
import type {
  AccessReviewCampaignSummary,
  AccessReviewCampaignStatus,
} from '../data/accessReviews'
import {
  formatLocalDate,
  formatLocalDateTime,
  formatNumber,
} from '../utils/arabicPresentation'

type LoadResult =
  | { kind: 'loading' }
  | { kind: 'error' }
  | { kind: 'success'; campaigns: AccessReviewCampaignSummary[] }

const statusLabels: Record<AccessReviewCampaignStatus, string> = {
  in_progress: 'قيد التنفيذ',
  completed: 'مكتملة',
}

interface AccessReviewsPageProps {
  canCreateCampaign: boolean
}

function AccessReviewsPage({ canCreateCampaign }: AccessReviewsPageProps) {
  const [statusFilter, setStatusFilter] =
    useState<AccessReviewCampaignStatus | 'all'>('all')
  const [retryKey, setRetryKey] = useState(0)
  const requestKey = `${statusFilter}:${retryKey}`
  const [loadResult, setLoadResult] = useState<{
    key: string
    state: LoadResult
  }>({ key: '', state: { kind: 'loading' } })
  const loadState = loadResult.key === requestKey
    ? loadResult.state
    : { kind: 'loading' as const }
  const [title, setTitle] = useState('')
  const [dueAt, setDueAt] = useState('')
  const [formError, setFormError] = useState<string | null>(null)
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [successMessage, setSuccessMessage] = useState<string | null>(null)

  useEffect(() => {
    let active = true
    void getAccessReviewCampaigns(statusFilter)
      .then((campaigns) => {
        if (active) {
          setLoadResult({
            key: requestKey,
            state: { kind: 'success', campaigns },
          })
        }
      })
      .catch((error: unknown) => {
        if (import.meta.env.DEV) {
          console.error('Failed to load access review campaigns:', error)
        }
        if (active) setLoadResult({ key: requestKey, state: { kind: 'error' } })
      })
    return () => {
      active = false
    }
  }, [requestKey, retryKey, statusFilter])

  async function handleCreate(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (isSubmitting) return
    const normalizedTitle = title.trim()
    if (!normalizedTitle || Array.from(normalizedTitle).length > 200) {
      setFormError('أدخل عنواناً من حرف واحد إلى ٢٠٠ حرف.')
      return
    }
    setFormError(null)
    setSuccessMessage(null)
    setIsSubmitting(true)
    try {
      await createAccessReviewCampaign(normalizedTitle, dueAt || null)
      setTitle('')
      setDueAt('')
      setSuccessMessage('تم إنشاء الحملة وحفظ لقطة الصلاحيات الحالية للمستخدمين النشطين.')
      setRetryKey((key) => key + 1)
    } catch {
      setFormError('تعذر إنشاء الحملة. تحقق من صلاحياتك وحاول مجدداً.')
    } finally {
      setIsSubmitting(false)
    }
  }

  return (
    <>
      <h1>مراجعات الوصول</h1>
      <p>
        راجع الصلاحيات الممنوحة عبر الأدوار. تُحفظ صلاحيات المستخدمين النشطين
        كلقطة ثابتة عند إنشاء كل حملة.
      </p>

      {canCreateCampaign && (
        <form onSubmit={(event) => void handleCreate(event)} noValidate>
          <h2>إنشاء حملة مراجعة</h2>
          <div>
            <label htmlFor="review-campaign-title">عنوان الحملة</label>
            <input
              id="review-campaign-title"
              value={title}
              maxLength={400}
              onChange={(event) => setTitle(event.target.value)}
              required
              aria-invalid={Boolean(formError)}
              aria-describedby={formError ? 'review-campaign-error' : undefined}
            />
          </div>
          <div>
            <label htmlFor="review-campaign-due-date">تاريخ الاستحقاق (اختياري)</label>
            <input
              id="review-campaign-due-date"
              type="date"
              value={dueAt}
              onChange={(event) => setDueAt(event.target.value)}
            />
          </div>
          {formError && <p id="review-campaign-error" role="alert">{formError}</p>}
          {successMessage && <p role="status">{successMessage}</p>}
          <button type="submit" disabled={isSubmitting}>
            {isSubmitting ? 'جارٍ إنشاء الحملة...' : 'إنشاء الحملة'}
          </button>
        </form>
      )}

      <div className="request-filters">
        <label htmlFor="review-campaign-filter">تصفية الحملات حسب الحالة</label>
        <select
          id="review-campaign-filter"
          value={statusFilter}
          onChange={(event) => {
            const value = event.target.value
            if (value === 'all' || value === 'in_progress' || value === 'completed') {
              setStatusFilter(value)
            }
          }}
        >
          <option value="all">كل الحملات</option>
          <option value="in_progress">قيد التنفيذ</option>
          <option value="completed">مكتملة</option>
        </select>
      </div>

      {loadState.kind === 'loading' && (
        <p role="status">جارٍ تحميل حملات مراجعة الوصول...</p>
      )}
      {loadState.kind === 'error' && (
        <>
          <p role="alert">تعذر تحميل الحملات. تحقق من صلاحياتك وحاول مجدداً.</p>
          <button type="button" onClick={() => setRetryKey((key) => key + 1)}>
            إعادة تحميل الحملات
          </button>
        </>
      )}
      {loadState.kind === 'success' && loadState.campaigns.length === 0 && (
        <p>لا توجد حملات مراجعة مطابقة للتصفية.</p>
      )}
      {loadState.kind === 'success' && loadState.campaigns.length > 0 && (
        <div className="table-container">
          <table className="permissions-table" aria-label="حملات مراجعة الوصول">
            <thead>
              <tr>
                <th scope="col">الحملة</th>
                <th scope="col">الحالة</th>
                <th scope="col">التقدم</th>
                <th scope="col">تاريخ الاستحقاق</th>
                <th scope="col">تاريخ الإنشاء</th>
              </tr>
            </thead>
            <tbody>
              {loadState.campaigns.map((campaign) => {
                const percentage = campaign.totalItems === 0
                  ? 100
                  : Math.round(campaign.completedItems / campaign.totalItems * 100)
                return (
                  <tr key={campaign.id}>
                    <td>
                      <Link to={`/access-reviews/${encodeURIComponent(campaign.id)}`}>
                        {campaign.title}
                      </Link>
                    </td>
                    <td>{statusLabels[campaign.status]}</td>
                    <td>
                      <progress
                        value={campaign.totalItems === 0 ? 1 : campaign.completedItems}
                        max={Math.max(campaign.totalItems, 1)}
                        aria-label={`إنجاز ${formatNumber(percentage)} بالمئة`}
                      />
                      {' '}
                      {formatNumber(campaign.completedItems)} / {formatNumber(campaign.totalItems)}
                    </td>
                    <td>
                      {campaign.dueAt === undefined
                        ? 'غير متاح'
                        : campaign.dueAt
                          ? formatLocalDate(campaign.dueAt)
                          : 'غير محدد'}
                    </td>
                    <td>
                      {campaign.createdAt
                        ? formatLocalDateTime(campaign.createdAt)
                        : 'تاريخ غير متاح'}
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      )}
    </>
  )
}

export default AccessReviewsPage
