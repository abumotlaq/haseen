import { beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import AccessReviewCampaignPage from './AccessReviewCampaignPage'
import {
  getAccessReviewCampaign,
  remediateAccessReviewItem,
  recordAccessReviewDecision,
} from '../api/accessReviews'

vi.mock('../api/accessReviews', () => ({
  getAccessReviewCampaign: vi.fn(),
  remediateAccessReviewItem: vi.fn(),
  recordAccessReviewDecision: vi.fn(),
}))

const mockedGetCampaign = vi.mocked(getAccessReviewCampaign)
const mockedRemediateItem = vi.mocked(remediateAccessReviewItem)
const mockedRecordDecision = vi.mocked(recordAccessReviewDecision)

const item = {
  id: '00000000-0000-4000-8000-000000000002',
  targetUserId: 'user-1',
  targetUserName: 'Amina Rahman',
  targetUserEmail: 'amina@example.com',
  roleName: 'Analyst',
  permissionId: 'users.read',
  permissionName: 'عرض المستخدمين',
  permissionDescription: 'استعراض المستخدمين.',
  permissionResource: 'users',
  permissionAction: 'read',
  permissionSource: 'role' as const,
  decision: null,
  reason: null,
  reviewerId: null,
  reviewerName: null,
  decidedAt: null,
  remediationStatus: null,
  remediationCompletedAt: null,
}

const campaign = {
  id: '00000000-0000-4000-8000-000000000001',
  title: 'مراجعة الصلاحيات',
  dueAt: null,
  status: 'in_progress' as const,
  createdBy: 'creator-1',
  creatorName: 'Amina Rahman',
  createdAt: '2026-10-20T06:00:00.000Z',
  completedAt: null,
  totalItems: 1,
  completedItems: 0,
  items: [item],
}

beforeEach(() => {
  mockedGetCampaign.mockReset()
  mockedRemediateItem.mockReset()
  mockedRecordDecision.mockReset()
  mockedGetCampaign.mockResolvedValue(campaign)
  mockedRemediateItem.mockResolvedValue({
    ...item,
    decision: 'revoke_recommended',
    reason: 'No longer needed.',
    reviewerId: 'reviewer-1',
    reviewerName: 'Reviewer',
    decidedAt: '2026-10-20T06:10:00.000Z',
    remediationStatus: 'completed',
    remediationCompletedAt: '2026-10-20T06:20:00.000Z',
  })
  mockedRecordDecision.mockResolvedValue()
})

function renderDetails(canDecide = true, canManageRoles = true) {
  return render(
    <MemoryRouter initialEntries={[`/access-reviews/${campaign.id}`]}>
      <Routes>
        <Route
          path="/access-reviews/:campaignId"
          element={
            <AccessReviewCampaignPage
              canDecide={canDecide}
              canManageRoles={canManageRoles}
            />
          }
        />
      </Routes>
    </MemoryRouter>,
  )
}

describe('AccessReviewCampaignPage', () => {
  it('shows the saved permission snapshot and recommendation requires a reason', async () => {
    const user = userEvent.setup()
    renderDetails()

    expect(await screen.findByText('عرض المستخدمين')).toBeInTheDocument()
    expect(screen.getByText('users.read')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'التوصية بإلغاء الصلاحية' }))
    await user.type(screen.getByLabelText('سبب توصية الإلغاء'), 'سبب قصير')
    await user.click(screen.getByRole('button', { name: 'تسجيل التوصية' }))
    expect(screen.getByRole('alert')).toHaveTextContent(
      'اكتب سبباً لا يقل عن ١٠ أحرف قبل تسجيل توصية الإلغاء.',
    )
    expect(mockedRecordDecision).not.toHaveBeenCalled()
  })

  it('records a revocation recommendation as outstanding remediation', async () => {
    const user = userEvent.setup()
    mockedGetCampaign
      .mockResolvedValueOnce(campaign)
      .mockResolvedValueOnce({
        ...campaign,
        completedItems: 1,
        status: 'completed',
        items: [{
          ...item,
          decision: 'revoke_recommended',
          reason: 'No longer needed.',
          reviewerId: 'reviewer-1',
          reviewerName: 'Reviewer',
          decidedAt: '2026-10-20T06:10:00.000Z',
          remediationStatus: 'required',
          remediationCompletedAt: null,
        }],
      })
    renderDetails()
    await screen.findByText('عرض المستخدمين')
    await user.click(screen.getByRole('button', { name: 'التوصية بإلغاء الصلاحية' }))
    await user.type(
      screen.getByLabelText('سبب توصية الإلغاء'),
      'لم تعد الصلاحية مطلوبة.',
    )
    await user.click(screen.getByRole('button', { name: 'تسجيل التوصية' }))
    expect(mockedRecordDecision).toHaveBeenCalledWith(
      campaign.id,
      item.id,
      'revoke_recommended',
      'لم تعد الصلاحية مطلوبة.',
    )
    expect(await screen.findByText('توصية بالإلغاء — المعالجة مطلوبة'))
      .toBeInTheDocument()
  })

  it('hides decision actions from readers without decision permission', async () => {
    renderDetails(false)
    expect(await screen.findByText('عرض المستخدمين')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'الإبقاء على الصلاحية' }))
      .not.toBeInTheDocument()
  })

  it('lets a reviewer revoke a direct assignment and marks remediation complete', async () => {
    const user = userEvent.setup()
    vi.spyOn(window, 'confirm').mockReturnValue(true)
    const directItem = { ...item, permissionSource: 'direct' as const }
    mockedGetCampaign
      .mockResolvedValueOnce({ ...campaign, items: [directItem] })
      .mockResolvedValueOnce({
        ...campaign,
        status: 'completed',
        completedItems: 1,
        items: [{
          ...directItem,
          decision: 'revoke_recommended',
          reason: 'No longer needed.',
          reviewerId: 'reviewer-1',
          reviewerName: 'Reviewer',
          decidedAt: '2026-10-20T06:10:00.000Z',
          remediationStatus: 'required',
          remediationCompletedAt: null,
        }],
      })
      .mockResolvedValueOnce({
        ...campaign,
        status: 'completed',
        completedItems: 1,
        items: [{
          ...directItem,
          decision: 'revoke_recommended',
          reason: 'No longer needed.',
          reviewerId: 'reviewer-1',
          reviewerName: 'Reviewer',
          decidedAt: '2026-10-20T06:10:00.000Z',
          remediationStatus: 'completed',
          remediationCompletedAt: '2026-10-20T06:20:00.000Z',
        }],
      })
    renderDetails(true, false)
    await screen.findByText('عرض المستخدمين')
    await user.click(screen.getByRole('button', { name: 'التوصية بإلغاء الصلاحية' }))
    await user.type(
      screen.getByLabelText('سبب توصية الإلغاء'),
      'لم تعد الصلاحية مطلوبة.',
    )
    await user.click(screen.getByRole('button', { name: 'تسجيل التوصية' }))
    await screen.findByText('توصية بالإلغاء — المعالجة مطلوبة')
    await user.click(screen.getByRole('button', { name: 'تنفيذ المعالجة' }))

    expect(mockedRemediateItem).toHaveBeenCalledWith(
      campaign.id,
      item.id,
      true,
    )
    expect(await screen.findByText('تمت إزالة الصلاحية فعلياً.'))
      .toBeInTheDocument()
  })
})
