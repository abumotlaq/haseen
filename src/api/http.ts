export const API_BASE_URL = (
  import.meta.env.VITE_API_BASE_URL ??
  (import.meta.env.DEV ? 'http://localhost:3000' : '')
).replace(/\/+$/, '')

let csrfToken: string | null = null

export function setCsrfToken(token: string | null): void {
  csrfToken = token
}

export async function apiFetch(
  path: string,
  init: RequestInit = {},
): Promise<Response> {
  const method = (init.method ?? 'GET').toUpperCase()
  const headers = new Headers(init.headers)

  if (
    !['GET', 'HEAD', 'OPTIONS'].includes(method) &&
    csrfToken &&
    !headers.has('X-CSRF-Token')
  ) {
    headers.set('X-CSRF-Token', csrfToken)
  }

  const response = await fetch(`${API_BASE_URL}${path}`, {
    ...init,
    headers,
    credentials: 'include',
  })

  if (
    response.status === 401 &&
    path !== '/api/auth/me' &&
    path !== '/api/auth/login'
  ) {
    window.dispatchEvent(new Event('haseen:unauthorized'))
  }

  return response
}

export async function getApiErrorMessage(
  response: Response,
  fallback: string,
): Promise<string> {
  if (response.status === 401) {
    return 'انتهت جلستك أو لم تعد صالحة. يرجى تسجيل الدخول مجدداً.'
  }
  if (response.status === 403) {
    return 'ليست لديك صلاحية لتنفيذ هذا الإجراء.'
  }
  if (response.status === 404) {
    return 'العنصر المطلوب غير موجود.'
  }
  if (response.status === 409) {
    return 'تعذر إكمال الإجراء بسبب تعارض مع الحالة الحالية.'
  }
  if (response.status === 400 || response.status === 422) {
    return 'تعذر قبول البيانات. يرجى مراجعتها والمحاولة مجدداً.'
  }
  if (response.status === 429) {
    return 'تجاوزت الحد المسموح من المحاولات. يرجى الانتظار ثم المحاولة مجدداً.'
  }
  if (response.status >= 500) {
    return 'حدث خطأ في الخدمة. يرجى المحاولة لاحقاً.'
  }
  return fallback
}
