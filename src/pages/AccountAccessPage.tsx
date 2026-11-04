import { useLayoutEffect, useState, type FormEvent } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { completeAccountAccess } from '../api/accountAccess'

function AccountAccessPage() {
  const location = useLocation()
  const [token] = useState(
    () => new URLSearchParams(location.search).get('token') ?? '',
  )
  const [password, setPassword] = useState('')
  const [passwordConfirmation, setPasswordConfirmation] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [success, setSuccess] = useState(false)
  const [isSubmitting, setIsSubmitting] = useState(false)
  const tokenIsValid = /^[A-Za-z0-9_-]{43}$/.test(token)

  useLayoutEffect(() => {
    if (location.search) {
      window.history.replaceState(
        window.history.state,
        '',
        location.pathname,
      )
    }
  }, [location.pathname, location.search])

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setError(null)
    if (password.length < 12 || new TextEncoder().encode(password).length > 72) {
      setError('يجب ألا تقل كلمة المرور عن ١٢ حرفاً وألا تتجاوز ٧٢ بايتاً.')
      return
    }
    if (password !== passwordConfirmation) {
      setError('كلمتا المرور غير متطابقتين.')
      return
    }

    setIsSubmitting(true)
    try {
      await completeAccountAccess(token, password, passwordConfirmation)
      setPassword('')
      setPasswordConfirmation('')
      setSuccess(true)
    } catch (caught) {
      const localizedMessages = [
        'الرابط غير صالح أو سبق استخدامه.',
        'انتهت صلاحية هذا الرابط. اطلب رابطاً جديداً من مسؤول النظام.',
        'تأكد من تطابق كلمتي المرور. يجب ألا تقل عن ١٢ حرفاً وألا تتجاوز ٧٢ بايتاً.',
      ]
      setError(
        caught instanceof Error && localizedMessages.includes(caught.message)
          ? caught.message
          : 'تعذر تعيين كلمة المرور. يرجى المحاولة مجدداً.',
      )
    } finally {
      setIsSubmitting(false)
    }
  }

  return (
    <main className="auth-main account-access-main">
      <h1>إعداد دخول المستخدم</h1>
      <p>
        عيّن كلمة مرور لحساب الدخول. كلمة المرور هذه منفصلة عن ملف المستخدم
        ومعلومات دوره.
      </p>

      {success ? (
        <section role="status">
          <p>تم تعيين كلمة المرور بنجاح. يمكنك الآن تسجيل الدخول.</p>
          <Link className="button-link" to="/login">
            الانتقال إلى تسجيل الدخول
          </Link>
        </section>
      ) : !tokenIsValid ? (
        <section>
          <p role="alert">الرابط غير صالح أو سبق استخدامه.</p>
          <p>اطلب رابطاً جديداً من مسؤول النظام.</p>
        </section>
      ) : (
        <>
          <p>
            استخدم كلمة مرور من ١٢ حرفاً على الأقل، وبحد أقصى ٧٢ بايتاً
            بترميز UTF-8.
          </p>
          {error && <p role="alert">{error}</p>}
          <form
            className="account-access-form"
            onSubmit={(event) => void handleSubmit(event)}
          >
            <div>
              <label htmlFor="account-password">كلمة المرور الجديدة</label>
              <input
                id="account-password"
                type="password"
                autoComplete="new-password"
                minLength={12}
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                required
              />
            </div>
            <div>
              <label htmlFor="account-password-confirmation">
                تأكيد كلمة المرور
              </label>
              <input
                id="account-password-confirmation"
                type="password"
                autoComplete="new-password"
                minLength={12}
                value={passwordConfirmation}
                onChange={(event) =>
                  setPasswordConfirmation(event.target.value)
                }
                required
              />
            </div>
            <button type="submit" disabled={isSubmitting}>
              {isSubmitting ? 'جارٍ حفظ كلمة المرور...' : 'حفظ كلمة المرور'}
            </button>
          </form>
        </>
      )}
    </main>
  )
}

export default AccountAccessPage
