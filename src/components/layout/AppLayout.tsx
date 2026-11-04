import { useState } from 'react'
import { NavLink, Outlet, useNavigate } from 'react-router-dom'
import { useAuth } from '../../contexts/useAuth'
import { getRoleLabel } from '../../utils/arabicPresentation'

function AppLayout() {
  const { user, logout } = useAuth()
  const navigate = useNavigate()
  const [logoutError, setLogoutError] = useState<string | null>(null)
  const [isLoggingOut, setIsLoggingOut] = useState(false)

  async function handleLogout() {
    setLogoutError(null)
    setIsLoggingOut(true)
    try {
      await logout()
      navigate('/login', { replace: true })
    } catch {
      setLogoutError(
        'تعذر تسجيل الخروج. يرجى المحاولة مجدداً.',
      )
    } finally {
      setIsLoggingOut(false)
    }
  }

  return (
    <div className="app-shell">
      <header className="app-header">
        <h1 className="app-brand">حصين</h1>
        {user && (
          <div>
            <span>
              مرحباً، <bdi dir="auto">{user.name}</bdi> · {getRoleLabel(user.role)}
            </span>
            <button
              type="button"
              onClick={() => void handleLogout()}
              disabled={isLoggingOut}
            >
              {isLoggingOut ? 'جارٍ تسجيل الخروج...' : 'تسجيل الخروج'}
            </button>
            {logoutError && <p role="alert">{logoutError}</p>}
          </div>
        )}

        <nav className="app-nav" aria-label="التنقل الرئيسي">
          <NavLink to="/" end>الرئيسية</NavLink>
          <NavLink to="/dashboard">لوحة المعلومات</NavLink>
          {user?.permissions.includes('users.read') && (
            <NavLink to="/users">المستخدمون</NavLink>
          )}
          {user?.permissions.includes('roles.read') && (
            <>
              <NavLink to="/roles">الأدوار</NavLink>
              <NavLink to="/permissions">الصلاحيات</NavLink>
            </>
          )}
          <NavLink to="/access-requests">طلبات الوصول</NavLink>
          {user?.permissions.includes('audit-logs.read') && (
            <NavLink to="/audit-logs">سجل التدقيق</NavLink>
          )}
          {user?.permissions.includes('access-reviews.read') && (
            <NavLink to="/access-reviews">مراجعات الوصول</NavLink>
          )}
          {user?.permissions.includes('roles.update') && (
            <NavLink to="/permission-matrix">مصفوفة الصلاحيات</NavLink>
          )}
          <NavLink to="/access-requests/create">طلب صلاحية</NavLink>
        </nav>
      </header>

      <main className="app-main">
        <Outlet />
      </main>
    </div>
  )
}

export default AppLayout