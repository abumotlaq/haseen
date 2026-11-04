import { useState, type FormEvent } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { useAuth } from '../contexts/useAuth'
import { loginSchema } from '../schemas/loginSchema'

interface LoginLocationState {
  from?: { pathname?: string }
}

function LoginPage() {
  const { login } = useAuth()
  const location = useLocation()
  const navigate = useNavigate()
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [isSubmitting, setIsSubmitting] = useState(false)

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setError(null)
    const result = loginSchema.safeParse({ email, password })
    if (!result.success) {
      setError(result.error.issues[0]?.message ?? 'يرجى التحقق من بيانات الدخول.')
      return
    }

    setIsSubmitting(true)
    try {
      await login(result.data.email, result.data.password)
      const state = location.state as LoginLocationState | null
      navigate(state?.from?.pathname ?? '/dashboard', { replace: true })
    } catch {
      setError(
        'تعذر تسجيل الدخول. تحقق من بياناتك وحاول مجدداً.',
      )
    } finally {
      setIsSubmitting(false)
    }
  }

  return (
    <main className="auth-main">
      <h1>تسجيل الدخول إلى حصين</h1>
      <form className="login-form" onSubmit={handleSubmit} noValidate>
        <div>
          <label htmlFor="login-email">البريد الإلكتروني</label>
          <input
            id="login-email"
            name="email"
            type="email"
            autoComplete="username"
            value={email}
            onChange={(event) => setEmail(event.target.value)}
            aria-invalid={Boolean(error)}
            aria-describedby={error ? 'login-error' : undefined}
            required
          />
        </div>
        <div>
          <label htmlFor="login-password">كلمة المرور</label>
          <input
            id="login-password"
            name="password"
            type="password"
            autoComplete="current-password"
            maxLength={72}
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            required
          />
        </div>
        {error && (
          <p id="login-error" role="alert">
            {error}
          </p>
        )}
        <button type="submit" disabled={isSubmitting}>
          {isSubmitting ? 'جارٍ تسجيل الدخول...' : 'تسجيل الدخول'}
        </button>
      </form>
    </main>
  )
}

export default LoginPage
