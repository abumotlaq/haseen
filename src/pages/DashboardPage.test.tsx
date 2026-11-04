import { beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { getAccessReviewCampaigns } from '../api/accessReviews'
import type { AccessRequest } from '../data/accessRequests'
import type { User } from '../data/users'
import DashboardPage from './DashboardPage'

vi.mock('../api/accessReviews', () => ({
  getAccessReviewCampaigns: vi.fn(),
}))

const mockedGetCampaigns = vi.mocked(getAccessReviewCampaigns)

const users: User[] = [
  {
    id: 'user-1',
    name: 'سارة أحمد',
    email: 'sara@example.com',
    role: 'Analyst',
    status: 'active',
  },
  {
    id: 'user-2',
    name: 'عمر خالد',
    email: 'omar@example.com',
    role: 'Developer',
    status: 'inactive',
  },
]

const requests: AccessRequest[] = [
  {
    id: 'request-1',
    requesterId: 'user-1',
    entitlementId: 'finance-reports-read',
    reason: 'مطلوب للمراجعة المالية.',
    requestedAt: '2026-10-20T07:00:00.000Z',
    requestedDurationHours: 12,
    status: 'pending',
  },
]

const baseProps = {
  users,
  usersLoading: false,
  usersError: null,
  retryUsers: vi.fn(),
  canReadUsers: true,
  requests,
  requestsLoading: false,
  requestsError: null,
  retryRequests: vi.fn(),
  permissions: [
    'users.read',
    'access-reviews.read',
    'audit-logs.read',
  ],
}

beforeEach(() => {
  mockedGetCampaigns.mockReset()
  mockedGetCampaigns.mockResolvedValue([
    {
      id: 'campaign-1',
      title: 'مراجعة الربع الثالث',
      status: 'in_progress',
      totalItems: 39,
      completedItems: 0,
    },
    {
      id: 'campaign-2',
      title: 'مراجعة سابقة',
      status: 'completed',
      totalItems: 20,
      completedItems: 20,
    },
  ])
})

describe('DashboardPage', () => {
  it('shows real user, pending request, and active review metrics', async () => {
    render(
      <MemoryRouter>
        <DashboardPage {...baseProps} />
      </MemoryRouter>,
    )

    expect(await screen.findByText('حملات قيد التنفيذ')).toBeInTheDocument()
    const activeUsersCard = screen.getByText('المستخدمون النشطون').closest('article')
    const pendingRequestsCard = screen.getByText('طلبات تنتظر الإجراء').closest('article')
    const activeCampaignsCard = screen.getByText('حملات مراجعة نشطة').closest('article')
    expect(within(activeUsersCard as HTMLElement).getByText('١')).toBeInTheDocument()
    expect(within(pendingRequestsCard as HTMLElement).getByText('١')).toBeInTheDocument()
    expect(within(activeCampaignsCard as HTMLElement).getByText('١')).toBeInTheDocument()
    expect(screen.getByText('finance reports read')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: /مراجعات الوصول/ }))
      .toHaveAttribute('href', '/access-reviews')
    expect(screen.getByRole('link', { name: /سجل التدقيق/ }))
      .toHaveAttribute('href', '/audit-logs')
  })

  it('omits permission-protected links and review metrics when unavailable', () => {
    render(
      <MemoryRouter>
        <DashboardPage
          {...baseProps}
          canReadUsers={false}
          permissions={[]}
        />
      </MemoryRouter>,
    )

    expect(mockedGetCampaigns).not.toHaveBeenCalled()
    expect(screen.queryByRole('link', { name: /إدارة المستخدمين/ }))
      .not.toBeInTheDocument()
    expect(screen.queryByRole('link', { name: /مراجعات الوصول/ }))
      .not.toBeInTheDocument()
    expect(screen.queryByRole('link', { name: /سجل التدقيق/ }))
      .not.toBeInTheDocument()
    expect(screen.queryByText('المستخدمون النشطون')).not.toBeInTheDocument()
  })

  it('keeps request loading errors retryable and reports campaign failures', async () => {
    const user = userEvent.setup()
    const retryRequests = vi.fn()
    mockedGetCampaigns.mockRejectedValueOnce(new Error('request failed'))
    render(
      <MemoryRouter>
        <DashboardPage
          {...baseProps}
          requestsError="تعذر تحميل الطلبات."
          retryRequests={retryRequests}
        />
      </MemoryRouter>,
    )

    expect(await screen.findByRole('button', { name: 'إعادة المحاولة' }))
      .toBeInTheDocument()
    expect(await screen.findByText('تعذر تحميل نشاط الطلبات.'))
      .toBeInTheDocument()
    const activityPanel = screen.getByText('تعذر تحميل نشاط الطلبات.')
      .closest('section') as HTMLElement
    await user.click(within(activityPanel).getByRole('button', { name: 'إعادة تحميل الطلبات' }))
    expect(retryRequests).toHaveBeenCalledOnce()
  })
})
