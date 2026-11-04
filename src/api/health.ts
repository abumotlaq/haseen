export interface ApiHealth {
  status: 'ok'
  service: string
  timestamp: string
}

import { apiFetch, getApiErrorMessage } from './http'

export async function getApiHealth(): Promise<ApiHealth> {
  const response = await apiFetch('/api/health')

  if (!response.ok) {
    throw new Error(
      await getApiErrorMessage(
        response,
        'تعذر الاتصال بالخدمة. يرجى المحاولة مجدداً.',
      ),
    )
  }

  const data: unknown = await response.json()

  if (
    typeof data !== 'object' ||
    data === null ||
    !('status' in data) ||
    data.status !== 'ok' ||
    !('service' in data) ||
    typeof data.service !== 'string' ||
    !('timestamp' in data) ||
    typeof data.timestamp !== 'string'
  ) {
    throw new Error('Invalid API response.')
  }

  return {
    status: data.status,
    service: data.service,
    timestamp: data.timestamp,
  }
}