import { Link, useParams } from 'react-router-dom'
import type { User, UserRole } from '../data/users'
import type { PermissionId } from '../data/permissions'
import type { RolePermissions } from '../data/rolePermissions'
import { permissions } from '../data/permissions'
import {
  formatNumber,
  getActionLabel,
  getResourceLabel,
  getRoleLabel,
  getUserStatusLabel,
} from '../utils/arabicPresentation'

interface RoleDetailsPageProps {
  users: User[]
  rolePermissions: RolePermissions
  onTogglePermission: (
    role: UserRole,
    permissionId: PermissionId,
  ) => void
  canUpdatePermissions: boolean
  pendingRole: UserRole | null
  updateError: string | null
}

const roles: UserRole[] = [
  'Administrator',
  'Manager',
  'Developer',
  'Analyst',
  'Viewer',
]

function RoleDetailsPage({
  users,
  rolePermissions,
  onTogglePermission,
  canUpdatePermissions,
  pendingRole,
  updateError,
}: RoleDetailsPageProps) {
  const { roleName } = useParams()

  const role = roles.find((item) => item === roleName)

  if (!role) {
    return (
      <>
        <h1>الدور غير موجود</h1>
        <p>الدور المطلوب غير موجود.</p>
        <Link to="/roles">العودة إلى الأدوار</Link>
      </>
    )
  }

  const assignedUsers = users.filter((user) => user.role === role)
  const assignedPermissionIds = rolePermissions[role]

  return (
    <>
      <h1>{getRoleLabel(role)}</h1>

      <section>
        <h2>المستخدمون المسندون</h2>
        <p>إجمالي المستخدمين: {formatNumber(assignedUsers.length)}</p>

        {assignedUsers.length === 0 ? (
          <p>لا يوجد مستخدمون مسندون إلى هذا الدور.</p>
        ) : (
          <ul>
            {assignedUsers.map((user) => (
              <li key={user.id}>
                <Link to={`/users/${user.id}`}><bdi dir="auto">{user.name}</bdi></Link>
                {' · '}
                <bdi dir="ltr">{user.email}</bdi>
                {' · '}
                {getUserStatusLabel(user.status)}
              </li>
            ))}
          </ul>
        )}
      </section>

      <section>
        <h2>صلاحيات الدور</h2>

        {updateError && <p role="alert">{updateError}</p>}
        {pendingRole === role && (
          <p role="status">جارٍ حفظ تغييرات الصلاحيات...</p>
        )}

        <p>
          الصلاحيات المسندة: {formatNumber(assignedPermissionIds.length)}
        </p>

        <ul>
          {permissions.map((permission) => {
            const isAssigned = assignedPermissionIds.includes(
              permission.id,
            )

            return (
              <li key={permission.id}>
                <label>
                  <input
                    type="checkbox"
                    checked={isAssigned}
                    disabled={!canUpdatePermissions || pendingRole !== null}
                    onChange={() =>
                      onTogglePermission(role, permission.id)
                    }
                  />

                  {' '}
                  <strong>{permission.name}</strong>
                </label>

                <p>{permission.description}</p>

                <p>
                  المجال: {getResourceLabel(permission.resource)} · الإجراء:{' '}
                  {getActionLabel(permission.action)}
                </p>
              </li>
            )
          })}
        </ul>
      </section>

      <Link to="/roles">العودة إلى الأدوار</Link>
    </>
  )
}

export default RoleDetailsPage