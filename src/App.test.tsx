import { describe, expect, it, vi } from 'vitest'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach } from 'vitest'
import App from './App'
import { getAuditLogs } from './api/auditLogs'
import { getAccessRequests } from './api/accessRequests'
import {
  getRolePermissions,
  updateRolePermissions,
} from './api/rolePermissions'
import { useAuth } from './contexts/useAuth'
import { rolePermissions } from './data/rolePermissions'

vi.mock('./api/accessRequests', () => ({
  cancelAccessRequestApi: vi.fn(),
  createAccessRequestApi: vi.fn(),
  getAccessRequests: vi.fn(),
  reviewAccessRequestApi: vi.fn(),
}))

vi.mock('./api/auditLogs', () => ({
  getAuditLogs: vi.fn(),
}))

vi.mock('./api/accountAccess', () => ({
  completeAccountAccess: vi.fn(),
  generateAccountAccessLink: vi.fn(),
}))

vi.mock('./api/rolePermissions', () => ({
  getRolePermissions: vi.fn(),
  updateRolePermissions: vi.fn(),
}))

vi.mock('./contexts/useAuth', () => ({
  useAuth: vi.fn(),
}))

const mockedUseAuth = vi.mocked(useAuth)

beforeEach(() => {
  vi.mocked(getAccessRequests).mockResolvedValue([])
  vi.mocked(getAuditLogs).mockResolvedValue({
    entries: [],
    page: 1,
    pageSize: 25,
    total: 0,
  })
  vi.mocked(getRolePermissions).mockResolvedValue(rolePermissions)
  vi.mocked(updateRolePermissions).mockResolvedValue()
})

describe('App authentication routes', () => {
  it('allows account-access links without an authenticated session', () => {
    mockedUseAuth.mockReturnValue({
      user: null,
      isLoading: true,
      error: null,
      refreshSession: vi.fn(),
      login: vi.fn(),
      logout: vi.fn(),
    })

    render(
      <MemoryRouter initialEntries={[`/account-access?token=${'a'.repeat(43)}`]}>
        <App />
      </MemoryRouter>,
    )

    expect(
      screen.getByRole('heading', { name: 'إعداد دخول المستخدم' }),
    ).toBeInTheDocument()
    expect(screen.getByLabelText('كلمة المرور الجديدة')).toBeInTheDocument()
  })

  it('does not render protected content before authentication', () => {
    mockedUseAuth.mockReturnValue({
      user: null,
      isLoading: false,
      error: null,
      refreshSession: vi.fn(),
      login: vi.fn(),
      logout: vi.fn(),
    })

    render(
      <MemoryRouter initialEntries={['/access-requests']}>
        <App />
      </MemoryRouter>,
    )

    expect(
      screen.getByRole('heading', { name: 'تسجيل الدخول إلى حصين' }),
    ).toBeInTheDocument()
    expect(
      screen.queryByRole('table', { name: 'طلبات الوصول المقدمة' }),
    ).not.toBeInTheDocument()
  })

  it('shows a session restoration state while authentication is unresolved', () => {
    mockedUseAuth.mockReturnValue({
      user: null,
      isLoading: true,
      error: null,
      refreshSession: vi.fn(),
      login: vi.fn(),
      logout: vi.fn(),
    })

    render(
      <MemoryRouter initialEntries={['/access-requests']}>
        <App />
      </MemoryRouter>,
    )

    expect(screen.getByRole('status')).toHaveTextContent(
      'جارٍ التحقق من الجلسة...',
    )
    expect(
      screen.queryByRole('heading', { name: 'تسجيل الدخول إلى حصين' }),
    ).not.toBeInTheDocument()
  })

  it('blocks a signed-in user whose server-issued permissions are insufficient', () => {
    mockedUseAuth.mockReturnValue({
      user: {
        id: 'user-1',
        name: 'Amina Rahman',
        email: 'amina@example.com',
        role: 'Viewer',
        status: 'active',
        permissions: [],
      },
      isLoading: false,
      error: null,
      refreshSession: vi.fn(),
      login: vi.fn(),
      logout: vi.fn(),
    })

    render(
      <MemoryRouter initialEntries={['/users']}>
        <App />
      </MemoryRouter>,
    )

    expect(
      screen.getByRole('heading', { name: 'غير مصرح بالوصول' }),
    ).toBeInTheDocument()
  })

  it('protects the audit log route and hides its navigation link without permission', () => {
    mockedUseAuth.mockReturnValue({
      user: {
        id: 'user-1',
        name: 'Amina Rahman',
        email: 'amina@example.com',
        role: 'Viewer',
        status: 'active',
        permissions: [],
      },
      isLoading: false,
      error: null,
      refreshSession: vi.fn(),
      login: vi.fn(),
      logout: vi.fn(),
    })

    render(
      <MemoryRouter initialEntries={['/audit-logs']}>
        <App />
      </MemoryRouter>,
    )

    expect(
      screen.getByRole('heading', { name: 'غير مصرح بالوصول' }),
    ).toBeInTheDocument()
    expect(
      screen.queryByRole('link', { name: 'سجل التدقيق' }),
    ).not.toBeInTheDocument()
  })

  it('protects access review routes and hides navigation without permission', () => {
    mockedUseAuth.mockReturnValue({
      user: {
        id: 'user-1',
        name: 'Amina Rahman',
        email: 'amina@example.com',
        role: 'Viewer',
        status: 'active',
        permissions: [],
      },
      isLoading: false,
      error: null,
      refreshSession: vi.fn(),
      login: vi.fn(),
      logout: vi.fn(),
    })

    render(
      <MemoryRouter initialEntries={['/access-reviews']}>
        <App />
      </MemoryRouter>,
    )

    expect(
      screen.getByRole('heading', { name: 'غير مصرح بالوصول' }),
    ).toBeInTheDocument()
    expect(
      screen.queryByRole('link', { name: 'مراجعات الوصول' }),
    ).not.toBeInTheDocument()
    expect(getAuditLogs).not.toHaveBeenCalled()
  })

  it('honors the originally requested route after a successful login', () => {
    mockedUseAuth.mockReturnValue({
      user: {
        id: 'user-1',
        name: 'Amina Rahman',
        email: 'amina@example.com',
        role: 'Administrator',
        status: 'active',
        permissions: [],
      },
      isLoading: false,
      error: null,
      refreshSession: vi.fn(),
      login: vi.fn(),
      logout: vi.fn(),
    })

    render(
      <MemoryRouter
        initialEntries={[
          {
            pathname: '/login',
            state: { from: { pathname: '/dashboard' } },
          },
        ]}
      >
        <App />
      </MemoryRouter>,
    )

    expect(
      screen.getByRole('heading', { name: 'لوحة المعلومات' }),
    ).toBeInTheDocument()
  })

  it('renders the home page within one main landmark', () => {
    mockedUseAuth.mockReturnValue({
      user: {
        id: 'user-1',
        name: 'Amina Rahman',
        email: 'amina@example.com',
        role: 'Administrator',
        status: 'active',
        permissions: [],
      },
      isLoading: false,
      error: null,
      refreshSession: vi.fn(),
      login: vi.fn(),
      logout: vi.fn(),
    })

    render(
      <MemoryRouter initialEntries={['/']}>
        <App />
      </MemoryRouter>,
    )

    expect(screen.getAllByRole('main')).toHaveLength(1)
    expect(document.documentElement).toHaveAttribute('lang', 'ar')
    expect(document.documentElement).toHaveAttribute('dir', 'rtl')
    expect(
      within(screen.getByRole('main')).getByRole('heading', {
        name: 'أهلاً بك في حصين',
      }),
    ).toBeInTheDocument()
    expect(screen.queryByText('Current page:')).not.toBeInTheDocument()
  })

  it('keeps the permission matrix inside the authenticated application layout', async () => {
    mockedUseAuth.mockReturnValue({
      user: {
        id: 'user-1',
        name: 'Amina Rahman',
        email: 'amina@example.com',
        role: 'Administrator',
        status: 'active',
        permissions: ['roles.read', 'roles.update'],
      },
      isLoading: false,
      error: null,
      refreshSession: vi.fn(),
      login: vi.fn(),
      logout: vi.fn(),
    })

    render(
      <MemoryRouter initialEntries={['/permission-matrix']}>
        <App />
      </MemoryRouter>,
    )

    expect(
      await screen.findByRole('heading', { name: 'مصفوفة الصلاحيات' }),
    ).toBeInTheDocument()
    expect(screen.getByRole('navigation', { name: 'التنقل الرئيسي' }))
      .toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'تسجيل الخروج' }))
      .toBeInTheDocument()
  })

  it('prevents overlapping permission writes until the current save completes', async () => {
    const user = userEvent.setup()
    let finishUpdate: (() => void) | undefined
    vi.mocked(updateRolePermissions).mockImplementation(
      () =>
        new Promise<void>((resolve) => {
          finishUpdate = resolve
        }),
    )
    mockedUseAuth.mockReturnValue({
      user: {
        id: 'user-1',
        name: 'Amina Rahman',
        email: 'amina@example.com',
        role: 'Administrator',
        status: 'active',
        permissions: ['roles.read', 'roles.update'],
      },
      isLoading: false,
      error: null,
      refreshSession: vi.fn(),
      login: vi.fn(),
      logout: vi.fn(),
    })

    render(
      <MemoryRouter initialEntries={['/permission-matrix']}>
        <App />
      </MemoryRouter>,
    )

    const managerPermission = await screen.findByRole('checkbox', {
      name: 'مدير: تعديل المستخدمين',
    })
    const administratorPermission = screen.getByRole('checkbox', {
      name: 'مدير النظام: عرض المستخدمين',
    })

    await user.click(managerPermission)

    expect(managerPermission).toBeDisabled()
    expect(administratorPermission).toBeDisabled()
    expect(updateRolePermissions).toHaveBeenCalledTimes(1)

    finishUpdate?.()
    await waitFor(() => expect(managerPermission).toBeEnabled())
  })

  it('allows retrying a failed access-request load', async () => {
    const user = userEvent.setup()
    vi.mocked(getAccessRequests)
      .mockRejectedValueOnce(new Error('Temporary network failure'))
      .mockResolvedValueOnce([])
    mockedUseAuth.mockReturnValue({
      user: {
        id: 'user-1',
        name: 'Amina Rahman',
        email: 'amina@example.com',
        role: 'Viewer',
        status: 'active',
        permissions: [],
      },
      isLoading: false,
      error: null,
      refreshSession: vi.fn(),
      login: vi.fn(),
      logout: vi.fn(),
    })

    render(
      <MemoryRouter initialEntries={['/access-requests']}>
        <App />
      </MemoryRouter>,
    )

    await user.click(
      await screen.findByRole('button', {
        name: 'إعادة تحميل طلبات الوصول',
      }),
    )

    expect(
      await screen.findByRole('heading', { name: 'طلبات الوصول' }),
    ).toBeInTheDocument()
    expect(getAccessRequests).toHaveBeenCalledTimes(2)
  })
})
