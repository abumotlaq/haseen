import { apiFetch, getApiErrorMessage } from './http'

export class AccountAccessRequestError extends Error {
  readonly status: number

  constructor(message: string, status: number) {
    super(message)
    this.name = 'AccountAccessRequestError'
    this.status = status
  }
}

async function getAccountAccessError(
  response: Response,
): Promise<AccountAccessRequestError> {
  let code: string | undefined
  try {
    const body: unknown = await response.clone().json()
    if (
      typeof body === 'object' &&
      body !== null &&
      'code' in body &&
      typeof body.code === 'string'
    ) {
      code = body.code
    }
  } catch {
    // Use the standard localized HTTP fallback for non-JSON responses.
  }

  if (code === 'ACCOUNT_ACCESS_LINK_EXPIRED') {
    return new AccountAccessRequestError(
      'انتهت صلاحية هذا الرابط. اطلب رابطاً جديداً من مسؤول النظام.',
      response.status,
    )
  }
  if (code === 'ACCOUNT_ACCESS_LINK_INVALID') {
    return new AccountAccessRequestError(
      'الرابط غير صالح أو سبق استخدامه.',
      response.status,
    )
  }
  if (code === 'ACCOUNT_ACCESS_PASSWORD_INVALID') {
    return new AccountAccessRequestError(
      'تأكد من تطابق كلمتي المرور. يجب ألا تقل عن ١٢ حرفاً وألا تتجاوز ٧٢ بايتاً.',
      response.status,
    )
  }
  if (code === 'ACCOUNT_ACCESS_DELIVERY_UNAVAILABLE') {
    return new AccountAccessRequestError(
      'تعذر إرسال رابط الدخول بشكل آمن حالياً. لم يتم إنشاء رابط.',
      response.status,
    )
  }
  return new AccountAccessRequestError(
    await getApiErrorMessage(
      response,
      'تعذر إكمال العملية. يرجى المحاولة مجدداً.',
    ),
    response.status,
  )
}

export async function generateAccountAccessLink(
  userId: string,
): Promise<void> {
  const response = await apiFetch(
    `/api/users/${encodeURIComponent(userId)}/account-access-link`,
    { method: 'POST' },
  )
  if (!response.ok) {
    throw await getAccountAccessError(response)
  }
}

export async function completeAccountAccess(
  token: string,
  password: string,
  passwordConfirmation: string,
): Promise<void> {
  const response = await apiFetch('/api/auth/complete-account-access', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ token, password, passwordConfirmation }),
  })
  if (!response.ok) {
    throw await getAccountAccessError(response)
  }
}
