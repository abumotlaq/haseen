import type { ReactNode } from 'react'
import { useAuth } from '../contexts/useAuth'

interface RequirePermissionProps {
  permissions: string[]
  children: ReactNode
}

function RequirePermission({
  permissions,
  children,
}: RequirePermissionProps) {
  const { user } = useAuth()
  const isAuthorized =
    user !== null &&
    permissions.every((permission) => user.permissions.includes(permission))

  if (!isAuthorized) {
    return (
      <>
        <h1>غير مصرح بالوصول</h1>
        <p>لا يملك حسابك الصلاحية اللازمة لعرض هذه الصفحة.</p>
      </>
    )
  }

  return children
}

export default RequirePermission
