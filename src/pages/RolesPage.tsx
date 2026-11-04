import { Link } from 'react-router-dom'
import type { User, UserRole } from '../data/users'
import { formatNumber, getRoleLabel } from '../utils/arabicPresentation'

interface RolesPageProps {
  users: User[]
  permissions?: readonly string[]
}

const roles: UserRole[] = [
  'Administrator',
  'Manager',
  'Developer',
  'Analyst',
  'Viewer',
]

function RolesPage({ users, permissions = [] }: RolesPageProps) {
  const roleCounts = roles.map((role) => ({
    role,
    count: users.filter((user) => user.role === role).length,
  }))
  const canManageRolePermissions =
    permissions.includes('roles.read') && permissions.includes('roles.update')

  return (
    <div className="grid min-w-0 gap-6 pb-8">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <span className="text-xs font-extrabold text-haseen-teal">
            إدارة الصلاحيات
          </span>
          <h1 className="mb-1 mt-1 text-[clamp(1.7rem,3vw,2.2rem)] font-extrabold leading-[1.4] text-haseen-heading">
            الأدوار
          </h1>
          <p className="m-0 max-w-2xl text-sm leading-7 text-haseen-muted">
            استعرض الأدوار المعتمدة في النظام والمستخدمين المسندين إلى كل دور.
          </p>
        </div>
        {canManageRolePermissions && (
          <Link
            className="inline-flex min-h-11 items-center justify-center rounded-control border border-haseen-primary bg-haseen-primary px-5 py-2.5 font-bold text-white no-underline transition-colors hover:border-haseen-primary-hover hover:bg-haseen-primary-hover hover:text-white focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-[#68b6cc]"
            to="/permission-matrix"
          >
            مصفوفة الصلاحيات
          </Link>
        )}
      </header>

      <section
        aria-labelledby="roles-list-title"
        className="min-w-0 overflow-hidden rounded-haseen-card border border-haseen-line bg-haseen-surface shadow-haseen-card"
      >
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-haseen-divider px-5 py-4">
          <div>
            <h2
              className="m-0 text-base font-extrabold text-haseen-heading"
              id="roles-list-title"
            >
              قائمة الأدوار
            </h2>
            <p className="mb-0 mt-1 text-sm text-haseen-muted">
              اختر دوراً لعرض المستخدمين والصلاحيات المسندة إليه.
            </p>
          </div>
          <span className="rounded-full bg-haseen-gray-soft px-3 py-1 text-xs font-bold text-haseen-muted">
            {formatNumber(roleCounts.length)} أدوار
          </span>
        </div>

        <div className="max-w-full overflow-x-auto" tabIndex={0} aria-label="جدول الأدوار، يمكن تمريره أفقياً">
          <table
            aria-label="قائمة الأدوار"
            className="w-full min-w-[560px] border-collapse text-start text-sm"
          >
            <thead className="bg-haseen-gray-soft text-xs font-extrabold text-haseen-muted">
              <tr>
                <th className="whitespace-nowrap px-5 py-3 text-start" scope="col">
                  الدور
                </th>
                <th className="whitespace-nowrap px-5 py-3 text-start" scope="col">
                  المستخدمون المسندون
                </th>
                <th className="whitespace-nowrap px-5 py-3 text-start" scope="col">
                  التفاصيل
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-haseen-divider">
              {roleCounts.map(({ role, count }) => (
                <tr
                  className="transition-colors hover:bg-[#fbfdff]"
                  key={role}
                >
                  <th
                    className="whitespace-nowrap px-5 py-4 text-start font-extrabold text-haseen-heading"
                    scope="row"
                  >
                    {getRoleLabel(role)}
                  </th>
                  <td className="whitespace-nowrap px-5 py-4">
                    <span className="inline-flex min-w-10 justify-center rounded-full bg-haseen-blue-soft px-3 py-1 text-sm font-bold text-haseen-blue">
                      {formatNumber(count)}
                    </span>
                  </td>
                  <td className="whitespace-nowrap px-5 py-4">
                    <Link
                      className="rounded-sm font-bold text-haseen-primary underline-offset-4 hover:underline focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-[#68b6cc]"
                      to={`/roles/${role}`}
                    >
                      عرض الدور والصلاحيات
                    </Link>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  )
}

export default RolesPage
