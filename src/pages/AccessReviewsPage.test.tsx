import { beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import AccessReviewsPage from './AccessReviewsPage'
import {
  createAccessReviewCampaign,
  getAccessReviewCampaigns,
} from '../api/accessReviews'

vi.mock('../api/accessReviews', () => ({
  createAccessReviewCampaign: vi.fn(),
  getAccessReviewCampaigns: vi.fn(),
}))

const mockedGetCampaigns = vi.mocked(getAccessReviewCampaigns)
const mockedCreateCampaign = vi.mocked(createAccessReviewCampaign)

const campaign = {
  id: 'campaign-1',
  title: 'مراجعة الربع الثالث',
  dueAt: '2026-11-01',
  status: 'in_progress' as const,
  createdBy: 'reviewer-1',
  creatorName: 'Amina Rahman',
  createdAt: '2026-10-20T06:00:00.000Z',
  completedAt: null,
  totalItems: 4,
  completedItems: 2,
}

const campaignSummary = {
  id: 'campaign-summary-1',
  title: 'مراجعة الصلاحيات السنوية',
  status: 'in_progress' as const,
  totalItems: 39,
  completedItems: 0,
}

const actualCampaignResponse = {
  id: 'e72bcc7e-9550-4a90-b26f-85305eeb22c8',
  title: '44',
  dueAt: null,
  status: 'in_progress' as const,
  createdBy: '6ad376eb-2ee2-4e7d-9e7e-3c7600da489c',
  creatorName: 'Osama Abu Motlaq',
  createdAt: '2026-10-20T07:17:17.039Z',
  completedAt: null,
  totalItems: 39,
  completedItems: 0,
}

const serializedDateCampaignResponse = {
  ...actualCampaignResponse,
  id: 'campaign-date-1',
  title: 'حملة بتاريخ استحقاق',
  dueAt: '2026-10-20T00:00:00.000Z',
}

beforeEach(() => {
  mockedGetCampaigns.mockReset()
  mockedCreateCampaign.mockReset()
})

describe('AccessReviewsPage', () => {
  it('loads real campaigns and renders status and progress', async () => {
    mockedGetCampaigns.mockResolvedValue([campaign])
    render(
      <MemoryRouter>
        <AccessReviewsPage canCreateCampaign={false} />
      </MemoryRouter>,
    )

    expect(screen.getByRole('status')).toHaveTextContent(
      'جارٍ تحميل حملات مراجعة الوصول...',
    )
    expect(await screen.findByText(campaign.title)).toBeInTheDocument()
    expect(screen.getAllByText('قيد التنفيذ').length).toBeGreaterThan(1)
    expect(screen.getByText('٢ / ٤')).toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: 'إنشاء حملة مراجعة' }))
      .not.toBeInTheDocument()
  })

  it('renders campaigns returned with only the list summary fields', async () => {
    mockedGetCampaigns.mockResolvedValue([campaignSummary])
    render(
      <MemoryRouter>
        <AccessReviewsPage canCreateCampaign={false} />
      </MemoryRouter>,
    )

    expect(await screen.findByText(campaignSummary.title)).toBeInTheDocument()
    expect(screen.getByText('٠ / ٣٩')).toBeInTheDocument()
    expect(screen.queryByText('تعذر تحميل الحملات.')).not.toBeInTheDocument()
  })

  it('renders the exact campaign payload with null due and completion dates', async () => {
    mockedGetCampaigns.mockResolvedValue([actualCampaignResponse])
    render(
      <MemoryRouter>
        <AccessReviewsPage canCreateCampaign={false} />
      </MemoryRouter>,
    )

    expect(await screen.findByText('44')).toBeInTheDocument()
    expect(screen.getByText('٠ / ٣٩')).toBeInTheDocument()
    expect(screen.getByText('غير محدد')).toBeInTheDocument()
    expect(screen.queryByText('تعذر تحميل الحملات.')).not.toBeInTheDocument()
  })

  it('renders campaigns when the database date is serialized as an ISO timestamp', async () => {
    mockedGetCampaigns.mockResolvedValue([serializedDateCampaignResponse])
    render(
      <MemoryRouter>
        <AccessReviewsPage canCreateCampaign={false} />
      </MemoryRouter>,
    )

    expect(
      await screen.findByRole('link', { name: serializedDateCampaignResponse.title }),
    ).toBeInTheDocument()
    expect(screen.queryByText('تاريخ غير متاح')).not.toBeInTheDocument()
    expect(screen.queryByText('تعذر تحميل الحملات.')).not.toBeInTheDocument()
  })

  it('creates a campaign and reloads the list', async () => {
    const user = userEvent.setup()
    const createdCampaign = {
      ...campaign,
      id: 'campaign-2',
      title: 'مراجعة الصلاحيات السنوية',
    }
    mockedGetCampaigns
      .mockResolvedValueOnce([campaign])
      .mockResolvedValueOnce([createdCampaign, campaign])
    mockedCreateCampaign.mockResolvedValue(createdCampaign)
    render(
      <MemoryRouter>
        <AccessReviewsPage canCreateCampaign />
      </MemoryRouter>,
    )

    await user.type(
      screen.getByLabelText('عنوان الحملة'),
      'مراجعة الصلاحيات السنوية',
    )
    await user.type(
      screen.getByLabelText('تاريخ الاستحقاق (اختياري)'),
      '2026-11-01',
    )
    await user.click(screen.getByRole('button', { name: 'إنشاء الحملة' }))

    expect(mockedCreateCampaign).toHaveBeenCalledWith(
      'مراجعة الصلاحيات السنوية',
      '2026-11-01',
    )
    expect(await screen.findByRole('status')).toHaveTextContent(
      'تم إنشاء الحملة وحفظ لقطة الصلاحيات الحالية',
    )
    expect(await screen.findByRole('link', { name: createdCampaign.title }))
      .toBeInTheDocument()
    expect(mockedGetCampaigns).toHaveBeenCalledTimes(2)
  })

  it('offers retry and empty states', async () => {
    const user = userEvent.setup()
    const loadError = new Error('failure')
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {})
    mockedGetCampaigns
      .mockRejectedValueOnce(loadError)
      .mockResolvedValueOnce([])
    render(
      <MemoryRouter>
        <AccessReviewsPage canCreateCampaign={false} />
      </MemoryRouter>,
    )
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'تعذر تحميل الحملات.',
    )
    expect(consoleError).toHaveBeenCalledWith(
      'Failed to load access review campaigns:',
      loadError,
    )
    await user.click(screen.getByRole('button', { name: 'إعادة تحميل الحملات' }))
    expect(await screen.findByText('لا توجد حملات مراجعة مطابقة للتصفية.'))
      .toBeInTheDocument()
    consoleError.mockRestore()
  })
})
