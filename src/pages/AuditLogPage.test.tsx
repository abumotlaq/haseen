import { beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import AuditLogPage from './AuditLogPage'
import { getAuditLogs } from '../api/auditLogs'

vi.mock('../api/auditLogs', () => ({
  getAuditLogs: vi.fn(),
}))

const mockedGetAuditLogs = vi.mocked(getAuditLogs)

beforeEach(() => {
  mockedGetAuditLogs.mockReset()
})

describe('AuditLogPage', () => {
  it('shows loading, empty, and filtered log states', async () => {
    const user = userEvent.setup()
    let finishLoading: ((data: Awaited<ReturnType<typeof getAuditLogs>>) => void)
      | undefined
    mockedGetAuditLogs.mockReturnValue(
      new Promise((resolve) => {
        finishLoading = resolve
      }),
    )

    render(
      <MemoryRouter>
        <AuditLogPage />
      </MemoryRouter>,
    )

    expect(screen.getByRole('status')).toHaveTextContent('جارٍ تحميل سجل التدقيق...')
    finishLoading?.({ entries: [], page: 1, pageSize: 25, total: 0 })
    expect(await screen.findByText('لا توجد أحداث مسجلة.')).toBeInTheDocument()

    mockedGetAuditLogs.mockResolvedValue({
      entries: [],
      page: 1,
      pageSize: 25,
      total: 0,
    })
    await user.selectOptions(screen.getByLabelText('تصفية حسب الحدث'), 'request.created')

    await waitFor(() => {
      expect(mockedGetAuditLogs).toHaveBeenLastCalledWith(1, 'request.created')
    })
  })

  it('shows a retry control after a failed load', async () => {
    const user = userEvent.setup()
    mockedGetAuditLogs
      .mockRejectedValueOnce(new Error('Temporary failure'))
      .mockResolvedValueOnce({
        entries: [],
        page: 1,
        pageSize: 25,
        total: 0,
      })

    render(
      <MemoryRouter>
        <AuditLogPage />
      </MemoryRouter>,
    )

    expect(await screen.findByRole('alert')).toHaveTextContent('تعذر تحميل سجل التدقيق. يرجى المحاولة مجدداً.')
    await user.click(
      screen.getByRole('button', { name: 'إعادة تحميل سجل التدقيق' }),
    )
    expect(await screen.findByText('لا توجد أحداث مسجلة.')).toBeInTheDocument()
    expect(mockedGetAuditLogs).toHaveBeenCalledTimes(2)
  })

  it('renders stored actor, target, timestamp and paginates', async () => {
    const user = userEvent.setup()
    mockedGetAuditLogs.mockResolvedValue({
      entries: [{
        id: 'audit-1',
        eventType: 'request.approved',
        actorId: 'user-1',
        actorName: 'Amina Rahman',
        targetRequestId: 'request-1',
        targetType: 'access_request',
        targetId: 'request-1',
        reason: 'Approved for the release window.',
        occurredAt: '2026-10-01T11:00:00.000Z',
      }],
      page: 1,
      pageSize: 1,
      total: 2,
    })

    const { container } = render(
      <MemoryRouter>
        <AuditLogPage />
      </MemoryRouter>,
    )

    expect(await screen.findByText('الموافقة على طلب')).toBeInTheDocument()
    expect(screen.getByText(/Amina Rahman/)).toBeInTheDocument()
    expect(screen.getByText('request-1')).toBeInTheDocument()
    expect(screen.getByText('Approved for the release window.')).toBeInTheDocument()
    expect(container.querySelector('time')).toHaveAttribute(
      'datetime',
      '2026-10-01T11:00:00.000Z',
    )
    await user.click(screen.getByRole('button', { name: 'الصفحة التالية' }))
    expect(mockedGetAuditLogs).toHaveBeenLastCalledWith(2, 'all')
  })
})
