import { useEffect, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import {
  getAccessReviewCampaign,
  remediateAccessReviewItem,
  recordAccessReviewDecision,
} from '../api/accessReviews'
import type {
  AccessReviewCampaignDetail,
  AccessReviewDecision,
  AccessReviewItem,
} from '../data/accessReviews'
import { permissions } from '../data/permissions'
import { userRoles } from '../data/users'
import {
  formatLocalDate,
  formatLocalDateTime,
  getRoleLabel,
  formatNumber,
} from '../utils/arabicPresentation'

type LoadResult =
  | { kind: 'loading' }
  | { kind: 'error' }
  | { kind: 'success'; campaign: AccessReviewCampaignDetail }

interface AccessReviewCampaignPageProps {
  canDecide: boolean
  canManageRoles: boolean
}

function getDecisionLabel(item: AccessReviewItem): string {
  if (item.decision === 'retain') return 'تم الإبقاء على الصلاحية'
  if (item.decision === 'revoke_recommended') {
    return 'توصية بالإلغاء — المعالجة مطلوبة'
  }
  return 'قيد المراجعة'
}

function getSnapshotRoleLabel(roleName: string): string {
  const role = userRoles.find((value) => value === roleName)
  return role ? getRoleLabel(role) : 'دور غير معروف'
}

function getSnapshotPermission(item: AccessReviewItem) {
  return permissions.find((permission) => permission.id === item.permissionId)
}

function AccessReviewCampaignPage({
  canDecide,
  canManageRoles,
}: AccessReviewCampaignPageProps) {
  const { campaignId = '' } = useParams()
  const [retryKey, setRetryKey] = useState(0)
  const requestKey = `${campaignId}:${retryKey}`
  const [loadResult, setLoadResult] = useState<{
    key: string
    state: LoadResult
  }>({ key: '', state: { kind: 'loading' } })
  const loadState = loadResult.key === requestKey
    ? loadResult.state
    : { kind: 'loading' as const }
  const [selectedDecision, setSelectedDecision] =
    useState<Record<string, AccessReviewDecision | undefined>>({})
  const [reasons, setReasons] = useState<Record<string, string>>({})
  const [pendingItemId, setPendingItemId] = useState<string | null>(null)
  const [actionError, setActionError] = useState<string | null>(null)
  const [successMessage, setSuccessMessage] = useState<string | null>(null)
  const [pendingRemediationItemId, setPendingRemediationItemId] =
    useState<string | null>(null)

  useEffect(() => {
    let active = true
    void getAccessReviewCampaign(campaignId)
      .then((campaign) => {
        if (active) {
          setLoadResult({
            key: requestKey,
            state: { kind: 'success', campaign },
          })
        }
      })
      .catch(() => {
        if (active) setLoadResult({ key: requestKey, state: { kind: 'error' } })
      })
    return () => {
      active = false
    }
  }, [campaignId, requestKey])

  async function submitDecision(
    item: AccessReviewItem,
    decision: AccessReviewDecision,
  ) {
    if (pendingItemId !== null) return
    const reason = reasons[item.id]?.trim() ?? ''
    if (
      decision === 'revoke_recommended' &&
      (Array.from(reason).length < 10 || Array.from(reason).length > 1000)
    ) {
      setActionError('اكتب سبباً لا يقل عن ١٠ أحرف قبل تسجيل توصية الإلغاء.')
      return
    }

    setPendingItemId(item.id)
    setActionError(null)
    setSuccessMessage(null)
    try {
      await recordAccessReviewDecision(
        campaignId,
        item.id,
        decision,
        decision === 'revoke_recommended' ? reason : null,
      )
      setSuccessMessage(
        decision === 'retain'
          ? 'تم تسجيل قرار الإبقاء على الصلاحية.'
          : 'تم تسجيل توصية الإلغاء، وما زالت المعالجة مطلوبة.',
      )
      setRetryKey((key) => key + 1)
    } catch {
      setActionError('تعذر حفظ القرار. ربما سجّل مراجع آخر قراراً لهذا البند؛ أعد تحميل الحملة.')
    } finally {
      setPendingItemId(null)
    }
  }

  async function remediate(item: AccessReviewItem) {
    if (pendingRemediationItemId !== null) return
    const confirmed = window.confirm(
      'سيتم إزالة الصلاحية من مصادرها الحالية. إذا كانت موروثة من دور مشترك، فسيؤثر ذلك في جميع المستخدمين النشطين المسندين إلى الدور. هل تريد المتابعة؟',
    )
    if (!confirmed) return

    setPendingRemediationItemId(item.id)
    setActionError(null)
    setSuccessMessage(null)
    try {
      await remediateAccessReviewItem(campaignId, item.id, true)
      setSuccessMessage('تمت إزالة الصلاحية من مصادرها الحالية.')
      setRetryKey((key) => key + 1)
    } catch {
      setActionError('تعذر تنفيذ المعالجة. تحقق من الصلاحيات الحالية ثم أعد تحميل الحملة.')
    } finally {
      setPendingRemediationItemId(null)
    }
  }

  if (loadState.kind === 'loading') {
    return <p role="status">جارٍ تحميل تفاصيل الحملة...</p>
  }
  if (loadState.kind === 'error') {
    return (
      <>
        <h1>تعذر تحميل الحملة</h1>
        <p role="alert">تحقق من صلاحياتك أو من وجود الحملة ثم حاول مجدداً.</p>
        <button type="button" onClick={() => setRetryKey((key) => key + 1)}>
          إعادة تحميل الحملة
        </button>
        <p><Link to="/access-reviews">العودة إلى حملات مراجعة الوصول</Link></p>
      </>
    )
  }

  const { campaign } = loadState
  const progress = campaign.totalItems === 0
    ? 100
    : Math.round(campaign.completedItems / campaign.totalItems * 100)

  return (
    <>
      <p><Link to="/access-reviews">العودة إلى حملات مراجعة الوصول</Link></p>
      <h1>{campaign.title}</h1>
      <p>
        أنشأها <bdi dir="auto">{campaign.creatorName}</bdi> في{' '}
        {formatLocalDateTime(campaign.createdAt)}
        {campaign.dueAt && <> · تاريخ الاستحقاق: {formatLocalDate(campaign.dueAt)}</>}
      </p>
      <section className="review-campaign-summary" aria-label="ملخص الحملة">
        <p>الحالة: {campaign.status === 'completed' ? 'مكتملة' : 'قيد التنفيذ'}</p>
        <p>
          البنود المكتملة: {formatNumber(campaign.completedItems)} من{' '}
          {formatNumber(campaign.totalItems)} ({formatNumber(progress)}٪)
        </p>
        <progress
          value={campaign.totalItems === 0 ? 1 : campaign.completedItems}
          max={Math.max(campaign.totalItems, 1)}
          aria-label={`إنجاز ${formatNumber(progress)} بالمئة`}
        />
      </section>
      <p role="note">
        توصية الإلغاء لا تزيل الصلاحية من الدور؛ تتطلب معالجة منفصلة من مسؤول مخول.
      </p>
      {actionError && <p role="alert">{actionError}</p>}
      {successMessage && <p role="status">{successMessage}</p>}
      {campaign.items.length === 0 && <p>لا تحتوي هذه الحملة على صلاحيات لمراجعتها.</p>}
      <section className="access-review-items" aria-label="بنود مراجعة الوصول">
        {campaign.items.map((item) => (
          <article className="access-review-item" key={item.id}>
            <h2>
              {getSnapshotPermission(item)?.name ?? 'صلاحية غير معروفة'}
            </h2>
            <dl>
              <div>
                <dt>المستخدم</dt>
                <dd>
                  <bdi dir="auto">{item.targetUserName}</bdi>
                  {' · '}
                  <bdi dir="ltr">{item.targetUserEmail}</bdi>
                </dd>
              </div>
              <div>
                <dt>الدور عند إنشاء الحملة</dt>
                <dd>{getSnapshotRoleLabel(item.roleName)}</dd>
              </div>
              <div>
                <dt>الصلاحية</dt>
                <dd><bdi dir="ltr">{item.permissionId}</bdi></dd>
              </div>
              <div>
                <dt>مصدر الصلاحية</dt>
                <dd>
                  {item.permissionSource === 'role'
                    ? 'الدور'
                    : item.permissionSource === 'direct'
                      ? 'تعيين مباشر'
                      : 'الدور وتعيين مباشر'}
                </dd>
              </div>
              <div>
                <dt>وصف الصلاحية بالعربية</dt>
                <dd>
                  {getSnapshotPermission(item)?.description ??
                    'وصف الصلاحية غير متاح باللغة العربية.'}
                </dd>
              </div>
              <div>
                <dt>قرار المراجعة</dt>
                <dd>{getDecisionLabel(item)}</dd>
              </div>
              {item.reason && (
                <div>
                  <dt>سبب التوصية</dt>
                  <dd>{item.reason}</dd>
                </div>
              )}
              {item.reviewerName && item.decidedAt && (
                <div>
                  <dt>المراجع ووقت القرار</dt>
                  <dd>
                    <bdi dir="auto">{item.reviewerName}</bdi>
                    {' · '}
                    {formatLocalDateTime(item.decidedAt)}
                  </dd>
                </div>
              )}
            </dl>
            {item.decision === 'revoke_recommended' &&
              item.remediationStatus === 'required' &&
              (item.permissionSource === 'direct' || canManageRoles) && (
                <button
                  type="button"
                  disabled={
                    pendingRemediationItemId !== null ||
                    pendingItemId !== null
                  }
                  onClick={() => void remediate(item)}
                >
                  {pendingRemediationItemId === item.id
                    ? 'جارٍ تنفيذ المعالجة...'
                    : 'تنفيذ المعالجة'}
                </button>
              )}
            {item.remediationStatus === 'completed' && (
              <p role="status">تمت إزالة الصلاحية فعلياً.</p>
            )}
            {canDecide && item.decision === null && campaign.status !== 'completed' && (
              <div className="review-item-actions">
                <button
                  type="button"
                  disabled={pendingItemId !== null}
                  onClick={() => void submitDecision(item, 'retain')}
                >
                  {pendingItemId === item.id ? 'جارٍ الحفظ...' : 'الإبقاء على الصلاحية'}
                </button>
                <button
                  type="button"
                  disabled={pendingItemId !== null}
                  onClick={() => {
                    setSelectedDecision((current) => ({
                      ...current,
                      [item.id]: 'revoke_recommended',
                    }))
                    setActionError(null)
                  }}
                >
                  التوصية بإلغاء الصلاحية
                </button>
                {selectedDecision[item.id] === 'revoke_recommended' && (
                  <div>
                    <label htmlFor={`review-reason-${item.id}`}>سبب توصية الإلغاء</label>
                    <textarea
                      id={`review-reason-${item.id}`}
                      value={reasons[item.id] ?? ''}
                      minLength={10}
                      maxLength={1000}
                      required
                      onChange={(event) => setReasons((current) => ({
                        ...current,
                        [item.id]: event.target.value,
                      }))}
                    />
                    <button
                      type="button"
                      disabled={pendingItemId !== null}
                      onClick={() => void submitDecision(item, 'revoke_recommended')}
                    >
                      تسجيل التوصية
                    </button>
                  </div>
                )}
              </div>
            )}
          </article>
        ))}
      </section>
    </>
  )
}

export default AccessReviewCampaignPage
