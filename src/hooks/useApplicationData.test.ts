import { act, renderHook, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { getAccessRequests } from '../api/accessRequests'
import { getRolePermissions } from '../api/rolePermissions'
import { getUsers } from '../api/users'
import type { AccessRequest } from '../data/accessRequests'
import type { User } from '../data/users'
import { useApplicationData } from './useApplicationData'

vi.mock('../api/accessRequests', () => ({
  getAccessRequests: vi.fn(),
}))

vi.mock('../api/rolePermissions', () => ({
  getRolePermissions: vi.fn(),
}))

vi.mock('../api/users', () => ({
  getUsers: vi.fn(),
}))

const sampleUser: User = {
  id: 'user-1',
  name: 'Amina Rahman',
  email: 'amina@example.com',
  role: 'Administrator',
  status: 'active',
}

beforeEach(() => {
  vi.mocked(getUsers).mockResolvedValue([sampleUser])
  vi.mocked(getRolePermissions).mockResolvedValue({
    Administrator: [],
    Manager: [],
    Developer: [],
    Analyst: [],
    Viewer: [],
  })
  vi.mocked(getAccessRequests).mockResolvedValue([])
})

describe('useApplicationData', () => {
  it('loads only data the current user is permitted to read', async () => {
    const { result } = renderHook(() =>
      useApplicationData('user-1', ['users.read']),
    )

    await waitFor(() => expect(result.current.usersLoading).toBe(false))

    expect(result.current.users).toEqual([sampleUser])
    expect(getUsers).toHaveBeenCalledOnce()
    expect(getRolePermissions).not.toHaveBeenCalled()
    expect(getAccessRequests).toHaveBeenCalledOnce()
  })

  it('provides a retry after a recoverable API failure', async () => {
    vi.mocked(getUsers)
      .mockRejectedValueOnce(new Error('Temporary network failure'))
      .mockResolvedValueOnce([sampleUser])

    const { result } = renderHook(() =>
      useApplicationData('user-1', ['users.read']),
    )

    await waitFor(() =>
      expect(result.current.usersError).toBe('تعذر تحميل المستخدمين. يرجى المحاولة مجدداً.'),
    )

    act(() => result.current.retryUsers())

    await waitFor(() => {
      expect(result.current.usersLoading).toBe(false)
      expect(result.current.usersError).toBeNull()
    })
    expect(result.current.users).toEqual([sampleUser])
    expect(getUsers).toHaveBeenCalledTimes(2)
  })

  it('provides a retry after role permissions fail to load', async () => {
    const recoveredPermissions = {
      Administrator: [],
      Manager: [],
      Developer: [],
      Analyst: [],
      Viewer: [],
    }
    vi.mocked(getRolePermissions)
      .mockRejectedValueOnce(new Error('Permission service unavailable'))
      .mockResolvedValueOnce(recoveredPermissions)

    const { result } = renderHook(() =>
      useApplicationData('user-1', ['roles.read']),
    )

    await waitFor(() =>
      expect(result.current.rolePermissionsError).toBe(
        'تعذر تحميل صلاحيات الأدوار. يرجى المحاولة مجدداً.',
      ),
    )

    act(() => result.current.retryRolePermissions())

    await waitFor(() => {
      expect(result.current.rolePermissionsLoading).toBe(false)
      expect(result.current.rolePermissionsError).toBeNull()
    })
    expect(result.current.rolePermissions).toEqual(recoveredPermissions)
    expect(getRolePermissions).toHaveBeenCalledTimes(2)
  })

  it('ignores responses from a previous signed-in user', async () => {
    let resolvePrevious: ((users: User[]) => void) | undefined
    vi.mocked(getUsers)
      .mockImplementationOnce(
        () =>
          new Promise<User[]>((resolve) => {
            resolvePrevious = resolve
          }),
      )
      .mockResolvedValueOnce([{ ...sampleUser, id: 'user-2' }])

    const { result, rerender } = renderHook(
      ({ userId }: { userId: string }) =>
        useApplicationData(userId, ['users.read']),
      { initialProps: { userId: 'user-1' } },
    )

    rerender({ userId: 'user-2' })
    await waitFor(() =>
      expect(result.current.users[0]?.id).toBe('user-2'),
    )

    await act(async () => {
      resolvePrevious?.([sampleUser])
    })

    expect(result.current.users[0]?.id).toBe('user-2')
  })

  it('does not let an in-flight user load overwrite a completed user mutation', async () => {
    let resolveInitialLoad: ((users: User[]) => void) | undefined
    const createdUser: User = { ...sampleUser, id: 'user-2' }
    vi.mocked(getUsers)
      .mockImplementationOnce(
        () =>
          new Promise<User[]>((resolve) => {
            resolveInitialLoad = resolve
          }),
      )
      .mockResolvedValueOnce([sampleUser, createdUser])

    const { result } = renderHook(() =>
      useApplicationData('user-1', ['users.read']),
    )

    act(() => result.current.addUser(createdUser))

    await waitFor(() =>
      expect(result.current.users.map((user) => user.id)).toEqual([
        'user-1',
        'user-2',
      ]),
    )
    await waitFor(() => expect(getUsers).toHaveBeenCalledTimes(2))
    await waitFor(() => expect(result.current.usersLoading).toBe(false))

    await act(async () => {
      resolveInitialLoad?.([sampleUser])
    })

    expect(result.current.users.map((user) => user.id)).toEqual([
      'user-1',
      'user-2',
    ])
  })

  it('does not let an in-flight request load overwrite a newly created request', async () => {
    let resolveInitialLoad: ((requests: AccessRequest[]) => void) | undefined
    const createdRequest: AccessRequest = {
      id: 'request-1',
      requesterId: 'user-1',
      entitlementId: 'application-admin',
      reason: 'Need access for a configuration update.',
      requestedAt: '2026-10-14T12:00:00.000Z',
      requestedDurationHours: 4,
      status: 'pending',
    }
    vi.mocked(getAccessRequests)
      .mockImplementationOnce(
        () =>
          new Promise<AccessRequest[]>((resolve) => {
            resolveInitialLoad = resolve
          }),
      )
      .mockResolvedValueOnce([createdRequest])

    const { result } = renderHook(() =>
      useApplicationData('user-1', []),
    )

    act(() => result.current.addAccessRequest(createdRequest))

    await waitFor(() =>
      expect(result.current.accessRequests).toEqual([createdRequest]),
    )
    await waitFor(() =>
      expect(getAccessRequests).toHaveBeenCalledTimes(2),
    )
    await waitFor(() =>
      expect(result.current.accessRequestsLoading).toBe(false),
    )

    await act(async () => {
      resolveInitialLoad?.([])
    })

    expect(result.current.accessRequests).toEqual([createdRequest])
  })
})
