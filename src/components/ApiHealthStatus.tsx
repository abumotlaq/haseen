import { useEffect, useState } from 'react'

import { getApiHealth } from '../api/health'
import type { ApiHealth } from '../api/health'
import { formatLocalDateTime } from '../utils/arabicPresentation'

type ApiHealthState =
  | { kind: 'loading' }
  | { kind: 'success'; data: ApiHealth }
  | { kind: 'error'; message: string }

function ApiHealthStatus() {
  const [retryVersion, setRetryVersion] = useState(0)
  const [state, setState] = useState<ApiHealthState>({
    kind: 'loading',
  })

  useEffect(() => {
    let isActive = true

    async function checkApiHealth() {
      try {
        const data = await getApiHealth()

        if (isActive) {
          setState({ kind: 'success', data })
        }
      } catch {
        if (isActive) {
          setState({
            kind: 'error',
            message: 'تعذر الاتصال بالخدمة. يرجى المحاولة مجدداً.',
          })
        }
      }
    }

    void checkApiHealth()

    return () => {
      isActive = false
    }
  }, [retryVersion])

  if (state.kind === 'loading') {
    return (
      <section
        aria-labelledby="api-health-title"
        className="rounded-haseen-card border border-haseen-line bg-haseen-surface p-5 shadow-haseen-card"
      >
        <h2
          className="m-0 text-base font-extrabold text-haseen-heading"
          id="api-health-title"
        >
          حالة الخدمة
        </h2>
        <p className="mb-0 mt-2 text-sm text-haseen-muted" role="status">
          جارٍ التحقق من اتصال الخدمة...
        </p>
      </section>
    )
  }

  if (state.kind === 'error') {
    return (
      <section
        aria-labelledby="api-health-title"
        className="rounded-haseen-card border border-haseen-amber-line bg-haseen-surface p-5 shadow-haseen-card"
      >
        <h2
          className="m-0 text-base font-extrabold text-haseen-heading"
          id="api-health-title"
        >
          حالة الخدمة
        </h2>
        <p className="mb-3 mt-2 text-sm text-haseen-amber-dark" role="alert">
          {state.message}
        </p>
        <button
          className="min-h-10 rounded-control border border-haseen-line bg-white px-4 py-2 font-bold text-haseen-heading hover:border-haseen-primary focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-[#68b6cc]"
          type="button"
          onClick={() => setRetryVersion((version) => version + 1)}
        >
          إعادة فحص الاتصال
        </button>
      </section>
    )
  }

  return (
    <section
      aria-labelledby="api-health-title"
      className="flex flex-wrap items-center justify-between gap-4 rounded-haseen-card border border-haseen-line bg-haseen-surface p-5 shadow-haseen-card"
    >
      <div>
        <h2
          className="m-0 text-base font-extrabold text-haseen-heading"
          id="api-health-title"
        >
          حالة الخدمة
        </h2>
        <p className="mb-0 mt-1 text-sm text-haseen-muted">
          آخر تحقق:{' '}
          <bdi dir="auto">{formatLocalDateTime(state.data.timestamp)}</bdi>
        </p>
      </div>
      <span
        className={`inline-flex items-center gap-2 rounded-full px-3 py-1.5 text-sm font-bold ${
          state.data.status === 'ok'
            ? 'bg-haseen-green-soft text-haseen-green-dark'
            : 'bg-haseen-red-soft text-haseen-red-dark'
        }`}
      >
        <span
          aria-hidden="true"
          className={`size-2 rounded-full ${
            state.data.status === 'ok' ? 'bg-haseen-green' : 'bg-haseen-red'
          }`}
        />
        {state.data.status === 'ok' ? 'متصل' : 'غير متصل'}
      </span>
    </section>
  )
}

export default ApiHealthStatus