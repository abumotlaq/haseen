import { useState, type FormEvent } from 'react'
import { useNavigate } from 'react-router-dom'
import { entitlements, resolveEntitlement } from '../data/resources'
import { accessRequestSchema } from '../schemas/accessRequestSchema'
import type { AccessRequestFormValues } from '../schemas/accessRequestSchema'

interface CreateAccessRequestPageProps {
  onSubmitRequest: (
    values: AccessRequestFormValues,
  ) => void | Promise<void>
  isSubmitting?: boolean
}

type FieldErrors = Partial<
  Record<
    'entitlementId' | 'reason' | 'requestedDurationHours',
    string
  >
>

const availableEntitlements = entitlements.filter((entitlement) => {
  const { resource } = resolveEntitlement(entitlement.id)

  return entitlement.status === 'active' && resource?.status === 'active'
})

function CreateAccessRequestPage({
  onSubmitRequest,
  isSubmitting = false,
}: CreateAccessRequestPageProps) {
  const navigate = useNavigate()

  const [entitlementId, setEntitlementId] = useState('')
  const [reason, setReason] = useState('')
  const [requestedDurationHours, setRequestedDurationHours] =
    useState('24')
  const [errors, setErrors] = useState<FieldErrors>({})
  const [isPending, setIsPending] = useState(false)
  const [submissionError, setSubmissionError] = useState<string | null>(
    null,
  )

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()

    if (isSubmitting || isPending) {
      return
    }

    const result = accessRequestSchema.safeParse({
      entitlementId,
      reason,
      requestedDurationHours,
    })

    if (!result.success) {
      const nextErrors: FieldErrors = {}

      for (const issue of result.error.issues) {
        const field = issue.path[0]

        if (
          (field === 'entitlementId' ||
            field === 'reason' ||
            field === 'requestedDurationHours') &&
          !nextErrors[field]
        ) {
          nextErrors[field] = issue.message
        }
      }

      setErrors(nextErrors)
      return
    }

    setErrors({})
    setSubmissionError(null)
    setIsPending(true)

    try {
      await onSubmitRequest(result.data)
      navigate('/access-requests')
    } catch {
      setSubmissionError(
        'تعذر إرسال الطلب. يرجى المحاولة مجدداً.',
      )
    } finally {
      setIsPending(false)
    }
  }

  return (
    <>
      <h1>طلب وصول مؤقت</h1>

      <p>اطلب الوصول إلى مورد لفترة محددة.</p>

      <form onSubmit={handleSubmit} noValidate>
        <div>
          <label htmlFor="entitlementId">الصلاحية المطلوبة</label>

          <select
            id="entitlementId"
            name="entitlementId"
            value={entitlementId}
            aria-invalid={Boolean(errors.entitlementId)}
            aria-describedby={
              errors.entitlementId ? 'entitlement-error' : undefined
            }
            onChange={(event) => {
              setEntitlementId(event.target.value)
              setErrors((current) => ({
                ...current,
                entitlementId: undefined,
              }))
            }}
            required
          >
            <option value="">اختر صلاحية</option>

            {availableEntitlements.map((entitlement) => {
              return (
                <option key={entitlement.id} value={entitlement.id}>
                  {resolveEntitlement(entitlement.id).displayLabel}
                </option>
              )
            })}
          </select>

          {errors.entitlementId && (
            <p id="entitlement-error" role="alert">
              {errors.entitlementId}
            </p>
          )}
        </div>

        <div>
          <label htmlFor="reason">سبب طلب الوصول</label>

          <textarea
            id="reason"
            name="reason"
            value={reason}
            minLength={10}
            maxLength={500}
            aria-invalid={Boolean(errors.reason)}
            aria-describedby={errors.reason ? 'reason-error' : undefined}
            onChange={(event) => {
              setReason(event.target.value)
              setErrors((current) => ({
                ...current,
                reason: undefined,
              }))
            }}
            required
          />

          {errors.reason && (
            <p id="reason-error" role="alert">
              {errors.reason}
            </p>
          )}
        </div>

        <div>
          <label htmlFor="requestedDurationHours">
            المدة (بالساعات)
          </label>

          <input
            id="requestedDurationHours"
            name="requestedDurationHours"
            type="number"
            min={1}
            max={48}
            step={1}
            value={requestedDurationHours}
            aria-invalid={Boolean(errors.requestedDurationHours)}
            aria-describedby={
              errors.requestedDurationHours ? 'duration-error' : undefined
            }
            onChange={(event) => {
              setRequestedDurationHours(event.target.value)
              setErrors((current) => ({
                ...current,
                requestedDurationHours: undefined,
              }))
            }}
            required
          />

          {errors.requestedDurationHours && (
            <p id="duration-error" role="alert">
              {errors.requestedDurationHours}
            </p>
          )}
        </div>

        {submissionError && (
          <p role="alert">{submissionError}</p>
        )}

        <button
          type="submit"
          disabled={isSubmitting || isPending}
        >
          {isSubmitting || isPending
            ? 'جارٍ إرسال الطلب...'
            : 'إرسال طلب الوصول'}
        </button>
      </form>
    </>
  )
}

export default CreateAccessRequestPage