import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import { MemoryRouter } from 'react-router-dom'

import type { AccessRequest } from '../data/accessRequests'
import type { User } from '../data/users'
import AccessRequestsPage from './AccessRequestsPage'

const users: User[] = [
  {
    id: 'user-1',
    name: 'Amina Rahman',
    email: 'amina@example.com',
    role: 'Administrator',
    status: 'active',
  },
]

const requests: AccessRequest[] = [
  {
    id: 'request-1',
    requesterId: 'user-1',
    entitlementId: 'application-admin',
    reason: 'Need admin access for deployment and configuration changes.',
    requestedAt: '2026-10-05T12:00:00.000Z',
    requestedDurationHours: 12,
    status: 'pending',
  },
  {
    id: 'request-2',
    requesterId: 'user-1',
    entitlementId: 'finance-reports-read',
    reason: 'Need quarterly finance data for reporting.',
    requestedAt: '2026-10-06T12:00:00.000Z',
    requestedDurationHours: 8,
    status: 'approved',
    reviewedBy: 'demo-001',
    reviewedAt: '2026-10-06T13:00:00.000Z',
    expiresAt: '2026-10-07T20:00:00.000Z',
  },
]

describe('AccessRequestsPage', () => {
  it('resolves the application-admin entitlement to the application platform resource', () => {
    render(
      <MemoryRouter>
        <AccessRequestsPage
          users={users}
          requests={requests}
          currentRequesterId="user-1"
          canReviewRequests
          onReviewRequest={vi.fn()}
          onCancelRequest={vi.fn()}
        />
      </MemoryRouter>,
    )

    expect(
      screen.getByText('إدارة التطبيقات — منصة التطبيقات'),
    ).toBeInTheDocument()
  })

  it('applies both status and text filters together', async () => {
    const user = userEvent.setup()

    render(
      <MemoryRouter>
        <AccessRequestsPage
          users={users}
          requests={requests}
          currentRequesterId="user-1"
          canReviewRequests
          onReviewRequest={vi.fn()}
          onCancelRequest={vi.fn()}
        />
      </MemoryRouter>,
    )

    await user.selectOptions(
      screen.getByLabelText('تصفية حسب الحالة'),
      'pending',
    )

    await user.type(
      screen.getByLabelText('البحث في الطلبات'),
      'deployment',
    )

    expect(
      screen.getByText('إدارة التطبيقات — منصة التطبيقات'),
    ).toBeInTheDocument()

    expect(
      screen.queryByText('عرض التقارير المالية — قاعدة بيانات التقارير المالية'),
    ).not.toBeInTheDocument()
  })

  it('keeps date sorting and communicates when filters match no requests', async () => {
    const user = userEvent.setup()
    render(
      <MemoryRouter>
        <AccessRequestsPage
          users={users}
          requests={requests}
          currentRequesterId="user-1"
          canReviewRequests
          onReviewRequest={vi.fn()}
          onCancelRequest={vi.fn()}
        />
      </MemoryRouter>,
    )

    await user.selectOptions(screen.getByLabelText('الترتيب حسب التاريخ'), 'oldest')
    const table = screen.getByRole('table', { name: 'طلبات الوصول المقدمة' })
    const rows = within(table).getAllByRole('row')
    expect(within(rows[1]).getAllByRole('cell')[0]).toHaveTextContent(
      'إدارة التطبيقات — منصة التطبيقات',
    )

    await user.type(screen.getByLabelText('البحث في الطلبات'), 'not-a-real-request')
    expect(
      await screen.findByText('لا توجد طلبات تطابق البحث أو الحالة المحددة.'),
    ).toBeInTheDocument()
    expect(screen.getByText(/عرض ٠ من أصل ٢ طلب/)).toBeInTheDocument()
  })

  it('disables request actions while one action is being processed', async () => {
    const user = userEvent.setup()
    let resolveReview: (() => void) | undefined

    const onReviewRequest = vi.fn(
      () =>
        new Promise<void>((resolve) => {
          resolveReview = resolve
        }),
    )

    render(
      <MemoryRouter>
        <AccessRequestsPage
          users={users}
          requests={requests}
          currentRequesterId="user-1"
          canReviewRequests
          onReviewRequest={onReviewRequest}
          onCancelRequest={vi.fn()}
        />
      </MemoryRouter>,
    )

    const approveButton = screen.getByRole('button', { name: 'موافقة' })

    await user.click(approveButton)

    expect(onReviewRequest).toHaveBeenCalledWith('request-1', 'approve')
    expect(screen.getByRole('status')).toHaveTextContent('جارٍ تنفيذ الإجراء...')
    expect(screen.getByRole('button', { name: 'موافقة' })).toBeDisabled()
    expect(screen.getByRole('button', { name: 'رفض' })).toBeDisabled()
    expect(
      screen.getByRole('button', { name: 'إلغاء الطلب' }),
    ).toBeDisabled()

    resolveReview?.()

    await waitFor(() =>
      expect(
        screen.getByRole('button', { name: 'موافقة' }),
      ).toBeEnabled(),
    )
  })
})
