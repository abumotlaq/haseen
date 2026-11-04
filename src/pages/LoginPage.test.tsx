import { describe, expect, it, vi, beforeEach } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import LoginPage from './LoginPage'
import { AuthProvider } from '../contexts/AuthProvider'
import { getCurrentSession, login, logout } from '../api/auth'
import { useAuth } from '../contexts/useAuth'

vi.mock('../api/auth', () => ({
  clearCsrfToken: vi.fn(),
  getCurrentSession: vi.fn(),
  login: vi.fn(),
  logout: vi.fn(),
}))

const mockGetCurrentSession = vi.mocked(getCurrentSession)
const mockLogin = vi.mocked(login)
const mockLogout = vi.mocked(logout)
const authenticatedUser = {
  id: 'user-1',
  name: 'Amina Rahman',
  email: 'amina@example.com',
  role: 'Administrator' as const,
  status: 'active' as const,
  permissions: [],
}

function AuthStatus() {
  const { user, isLoading, logout: signOut } = useAuth()
  return (
    <>
      <p>{isLoading ? 'جارٍ التحقق من الجلسة' : user?.name ?? 'تم تسجيل الخروج'}</p>
      {user && (
        <button type="button" onClick={() => void signOut()}>
          تسجيل الخروج
        </button>
      )}
    </>
  )
}

describe('LoginPage', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mockGetCurrentSession.mockResolvedValue({
      user: null,
      csrfToken: 'csrf-token',
    })
    mockLogout.mockResolvedValue(undefined)
  })

  it('validates email and password before submitting', async () => {
    const user = userEvent.setup()

    render(
      <AuthProvider>
        <MemoryRouter initialEntries={['/login']}>
          <LoginPage />
        </MemoryRouter>
      </AuthProvider>,
    )

    await user.type(screen.getByLabelText('البريد الإلكتروني'), 'not-an-email')
    await user.click(screen.getByRole('button', { name: 'تسجيل الدخول' }))

    expect(screen.getByRole('alert')).toHaveTextContent(
      'يرجى إدخال بريد إلكتروني صحيح.',
    )
    expect(mockLogin).not.toHaveBeenCalled()
  })

  it('shows the server error after invalid credentials', async () => {
    const user = userEvent.setup()
    mockLogin.mockRejectedValue(new Error('Invalid email or password.'))

    render(
      <AuthProvider>
        <MemoryRouter initialEntries={['/login']}>
          <LoginPage />
        </MemoryRouter>
      </AuthProvider>,
    )

    await user.type(screen.getByLabelText('البريد الإلكتروني'), 'person@example.com')
    await user.type(screen.getByLabelText('كلمة المرور'), 'wrong-password')
    await user.click(screen.getByRole('button', { name: 'تسجيل الدخول' }))

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'تعذر تسجيل الدخول. تحقق من بياناتك وحاول مجدداً.',
    )
    expect(screen.getByRole('button', { name: 'تسجيل الدخول' })).toBeEnabled()
  })

  it('restores the signed-in user, submits login, and redirects to the intended page', async () => {
    const user = userEvent.setup()
    mockLogin.mockResolvedValue(authenticatedUser)

    render(
      <AuthProvider>
        <MemoryRouter
          initialEntries={[
            {
              pathname: '/login',
              state: { from: { pathname: '/access-requests' } },
            },
          ]}
        >
          <Routes>
            <Route path="/login" element={<LoginPage />} />
            <Route
              path="/access-requests"
              element={<p>Protected requests page</p>}
            />
            <Route path="/dashboard" element={<p>Dashboard page</p>} />
          </Routes>
        </MemoryRouter>
      </AuthProvider>,
    )

    await user.type(screen.getByLabelText('البريد الإلكتروني'), 'amina@example.com')
    await user.type(screen.getByLabelText('كلمة المرور'), 'correct-password')
    await user.click(screen.getByRole('button', { name: 'تسجيل الدخول' }))

    expect(await screen.findByText('Protected requests page')).toBeInTheDocument()
    expect(mockLogin).toHaveBeenCalledWith(
      'amina@example.com',
      'correct-password',
    )
  })

  it('restores the current user from the server session', async () => {
    mockGetCurrentSession.mockResolvedValue({
      user: authenticatedUser,
      csrfToken: 'csrf-token',
    })

    render(
      <AuthProvider>
        <AuthStatus />
      </AuthProvider>,
    )

    expect(await screen.findByText('Amina Rahman')).toBeInTheDocument()
  })

  it('starts a fresh anonymous CSRF session after logout', async () => {
    const user = userEvent.setup()
    mockGetCurrentSession
      .mockResolvedValueOnce({
        user: authenticatedUser,
        csrfToken: 'authenticated-csrf',
      })
      .mockResolvedValueOnce({
        user: null,
        csrfToken: 'new-anonymous-csrf',
      })

    render(
      <AuthProvider>
        <AuthStatus />
      </AuthProvider>,
    )

    await user.click(await screen.findByRole('button', { name: 'تسجيل الخروج' }))

    expect(await screen.findByText('تم تسجيل الخروج')).toBeInTheDocument()
    expect(mockLogout).toHaveBeenCalledOnce()
    expect(mockGetCurrentSession).toHaveBeenCalledTimes(2)
  })
})
