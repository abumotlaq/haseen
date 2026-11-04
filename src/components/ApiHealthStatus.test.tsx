import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { getApiHealth } from '../api/health'
import ApiHealthStatus from './ApiHealthStatus'

vi.mock('../api/health', () => ({
  getApiHealth: vi.fn(),
}))

const mockedGetApiHealth = vi.mocked(getApiHealth)

beforeEach(() => {
  mockedGetApiHealth.mockReset()
})

describe('ApiHealthStatus', () => {
  it('shows a loading state while the real service status is being checked', () => {
    mockedGetApiHealth.mockReturnValue(new Promise(() => {}))

    render(<ApiHealthStatus />)

    expect(screen.getByRole('status')).toHaveTextContent(
      'جارٍ التحقق من اتصال الخدمة...',
    )
    expect(
      screen.getByRole('heading', { name: 'حالة الخدمة' }),
    ).toBeInTheDocument()
  })

  it('shows the returned service status and last-checked timestamp', async () => {
    mockedGetApiHealth.mockResolvedValue({
      status: 'ok',
      service: 'api',
      timestamp: '2026-10-20T07:17:17.039Z',
    })

    render(<ApiHealthStatus />)

    expect(await screen.findByText('متصل')).toBeInTheDocument()
    expect(screen.getByText(/آخر تحقق:/)).toBeInTheDocument()
    expect(screen.getByText(/٢٠٢٦/)).toBeInTheDocument()
  })

  it('keeps the retry action available after a failed health check', async () => {
    mockedGetApiHealth
      .mockRejectedValueOnce(new Error('internal detail'))
      .mockResolvedValueOnce({
        status: 'ok',
        service: 'api',
        timestamp: '2026-10-20T07:17:17.039Z',
      })
    const user = userEvent.setup()

    render(<ApiHealthStatus />)

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'تعذر الاتصال بالخدمة. يرجى المحاولة مجدداً.',
    )
    expect(screen.queryByText('internal detail')).not.toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'إعادة فحص الاتصال' }))

    await waitFor(() => {
      expect(screen.getByText('متصل')).toBeInTheDocument()
    })
    expect(mockedGetApiHealth).toHaveBeenCalledTimes(2)
  })
})
