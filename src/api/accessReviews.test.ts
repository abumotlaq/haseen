import { afterEach, describe, expect, it, vi } from 'vitest'
import { getAccessReviewCampaigns } from './accessReviews'

const { mockApiFetch } = vi.hoisted(() => ({
  mockApiFetch: vi.fn(),
}))

vi.mock('./http', () => ({
  apiFetch: mockApiFetch,
  getApiErrorMessage: vi.fn(),
}))

afterEach(() => {
  vi.unstubAllGlobals()
  mockApiFetch.mockReset()
})

describe('access review campaigns API', () => {
  it('parses the campaign-list envelope with the server serialized date value', async () => {
    const responseBody = {
      campaigns: [
        {
          id: 'e72bcc7e-9550-4a90-b26f-85305eeb22c8',
          title: '44',
          dueAt: '2026-10-20T00:00:00.000Z',
          status: 'in_progress',
          createdBy: '6ad376eb-2ee2-4e7d-9e7e-3c7600da489c',
          creatorName: 'Osama Abu Motlaq',
          createdAt: '2026-10-20T07:17:17.039Z',
          completedAt: null,
          totalItems: 39,
          completedItems: 0,
        },
      ],
    } as const
    mockApiFetch.mockResolvedValue(
      new Response(JSON.stringify(responseBody), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      }),
    )

    await expect(getAccessReviewCampaigns('all')).resolves.toEqual(
      responseBody.campaigns,
    )
    expect(mockApiFetch).toHaveBeenCalledWith('/api/access-reviews')
  })

  it('reports the index and failed field for malformed campaign summaries', async () => {
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {})
    mockApiFetch.mockResolvedValue(
      new Response(JSON.stringify({
        campaigns: [
          {
            id: 'campaign-1',
            title: 'Valid',
            dueAt: null,
            status: 'in_progress',
            createdBy: 'reviewer-1',
            creatorName: 'Reviewer',
            createdAt: '2026-10-20T07:17:17.039Z',
            completedAt: null,
            totalItems: 39,
            completedItems: 0,
          },
          {
            id: 'campaign-2',
            title: 'Malformed',
            dueAt: null,
            status: 'in_progress',
            createdBy: 'reviewer-1',
            creatorName: 'Reviewer',
            createdAt: '2026-10-20T07:17:17.039Z',
            completedAt: null,
            totalItems: '39',
            completedItems: 0,
          },
        ],
      }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      }),
    )

    await expect(getAccessReviewCampaigns('all')).rejects.toThrow(
      'Invalid access review campaigns response.',
    )
    expect(consoleError).toHaveBeenCalledWith(
      'Invalid access review campaigns response:',
      { index: 1, reason: 'totalItems must be a non-negative integer' },
    )
    consoleError.mockRestore()
  })
})
