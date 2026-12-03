import { useState } from 'react'

import { permissions } from '../data/permissions'
import type { PermissionId, PermissionResource } from '../data/permissions'

import { assignableUserRoles } from '../data/users'
import type { AssignableUserRole } from '../data/users'

import type { RolePermissions } from '../data/rolePermissions'
import {
  formatNumber,
  getActionLabel,
  getResourceLabel,
  getRoleLabel,
} from '../utils/arabicPresentation'

interface PermissionMatrixPageProps {
  rolePermissions: RolePermissions
  onTogglePermission: (
    role: AssignableUserRole,
    permissionId: PermissionId,
  ) => void
  pendingRole: AssignableUserRole | null
  updateError: string | null
}

interface PermissionGroup {
  resource: PermissionResource
  permissions: typeof permissions[number][]
}

function PermissionMatrixPage({
  rolePermissions,
  onTogglePermission,
  pendingRole,
  updateError,
}: PermissionMatrixPageProps) {
  const [searchQuery, setSearchQuery] = useState('')

  const normalizedQuery = searchQuery.trim().toLowerCase()

  const filteredPermissions = permissions.filter((permission) =>
    [
      permission.name,
      permission.id,
      permission.description,
    ].some((value) =>
      value.toLowerCase().includes(normalizedQuery),
    ),
  )

  const permissionGroups = filteredPermissions.reduce<PermissionGroup[]>(
    (groups, permission) => {
      const group = groups.find((item) => item.resource === permission.resource)
      if (group) {
        group.permissions.push(permission)
      } else {
        groups.push({
          resource: permission.resource,
          permissions: [permission],
        })
      }
      return groups
    },
    [],
  )

  return (
    <div className="grid min-w-0 gap-6 pb-8">
      <header>
        <span className="text-xs font-extrabold text-haseen-teal">
          إدارة الصلاحيات
        </span>
        <h1 className="mb-1 mt-1 text-[clamp(1.7rem,3vw,2.2rem)] font-extrabold leading-[1.4] text-haseen-heading">
          مصفوفة الصلاحيات
        </h1>
        <p className="m-0 max-w-3xl text-sm leading-7 text-haseen-muted">
          راجع الصلاحيات المسندة لكل دور. يؤدي تغيير أي تحديد إلى حفظ التعيين
          مباشرة.
        </p>
      </header>

      {updateError && (
        <p
          className="m-0 rounded-control border border-haseen-red/30 bg-haseen-red-soft px-4 py-3 text-sm font-bold text-haseen-red-dark"
          role="alert"
        >
          {updateError}
        </p>
      )}
      {pendingRole && (
        <p
          className="m-0 rounded-control border border-haseen-blue/20 bg-haseen-blue-soft px-4 py-3 text-sm font-bold text-haseen-blue"
          role="status"
        >
          جارٍ حفظ تغييرات صلاحيات دور {getRoleLabel(pendingRole)}...
        </p>
      )}

      <section
        aria-labelledby="matrix-filter-title"
        className="grid min-w-0 gap-4 rounded-haseen-card border border-haseen-line bg-haseen-surface p-5 shadow-haseen-card"
      >
        <div className="grid min-w-0 gap-1.5">
          <h2
            className="m-0 text-base font-extrabold text-haseen-heading"
            id="matrix-filter-title"
          >
            البحث في الصلاحيات
          </h2>
          <label
            className="text-sm font-bold text-haseen-muted"
            htmlFor="permission-search"
          >
            ابحث بالاسم أو المعرّف أو الوصف
          </label>
          <input
            className="min-w-0 max-w-2xl rounded-control border border-haseen-line bg-white px-3 py-2 text-sm focus:border-haseen-primary focus:outline-3 focus:outline-offset-2 focus:outline-[#68b6cc]"
            id="permission-search"
            type="search"
            value={searchQuery}
            onChange={(event) => setSearchQuery(event.target.value)}
            placeholder="مثال: عرض المستخدمين أو users.read"
          />
        </div>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="m-0 text-sm text-haseen-muted" aria-live="polite">
            عرض {formatNumber(filteredPermissions.length)} من أصل{' '}
            {formatNumber(permissions.length)} صلاحية
          </p>
          <div
            className="flex flex-wrap items-center gap-x-4 gap-y-2 text-xs font-bold text-haseen-muted"
            aria-label="دليل حالات التعيين"
          >
            <span className="inline-flex items-center gap-2">
              <span
                aria-hidden="true"
                className="size-3 rounded-sm border border-haseen-primary bg-haseen-primary"
              />
              مسندة إلى الدور
            </span>
            <span className="inline-flex items-center gap-2">
              <span
                aria-hidden="true"
                className="size-3 rounded-sm border border-haseen-line bg-white"
              />
              غير مسندة
            </span>
          </div>
        </div>
      </section>

      {filteredPermissions.length === 0 ? (
        <section className="rounded-haseen-card border border-haseen-line bg-haseen-surface px-5 py-10 text-center shadow-haseen-card">
          <p className="m-0 text-sm text-haseen-muted">
            لا توجد صلاحيات تطابق البحث.
          </p>
        </section>
      ) : (
        <section
          aria-label="تعيينات الصلاحيات حسب الدور"
          className="min-w-0 overflow-hidden rounded-haseen-card border border-haseen-line bg-haseen-surface shadow-haseen-card"
        >
          <div
            className="max-w-full overflow-auto"
            tabIndex={0}
            aria-label="مصفوفة الصلاحيات، يمكن تمرير الجدول أفقياً ورأسياً"
          >
            <table className="w-full min-w-[1050px] border-separate border-spacing-0 text-center text-sm">
              <caption className="sr-only">
                تعيينات الصلاحيات حسب الدور
              </caption>
              <thead>
                <tr>
                  <th
                    className="sticky right-0 top-0 z-30 min-w-36 border-b border-e border-haseen-line bg-haseen-gray-soft px-4 py-3 text-start font-extrabold text-haseen-heading"
                    rowSpan={2}
                    scope="col"
                  >
                    الدور
                  </th>
                  {permissionGroups.map((group) => (
                    <th
                      className="border-b border-e border-haseen-line bg-haseen-teal-soft px-3 py-2 text-center font-extrabold text-haseen-teal"
                      colSpan={group.permissions.length}
                      key={group.resource}
                      scope="colgroup"
                    >
                      {getResourceLabel(group.resource)}
                    </th>
                  ))}
                </tr>
                <tr>
                  {filteredPermissions.map((permission) => (
                    <th
                      className="sticky top-10 z-10 min-w-36 border-b border-e border-haseen-line bg-haseen-gray-soft px-3 py-3 align-top text-center"
                      key={permission.id}
                      scope="col"
                    >
                      <span className="block leading-5 text-haseen-heading">
                        {permission.name}
                      </span>
                      <span className="mt-1 block text-xs font-normal text-haseen-muted">
                        الإجراء: {getActionLabel(permission.action)}
                      </span>
                      <code
                        className="mt-1 block break-all text-[11px] font-normal text-haseen-muted"
                        dir="ltr"
                      >
                        {permission.id}
                      </code>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {assignableUserRoles.map((role) => (
                  <tr className="group" key={role}>
                    <th
                      className="sticky right-0 z-10 border-b border-e border-haseen-divider bg-white px-4 py-3 text-start font-extrabold text-haseen-heading group-hover:bg-[#f7fafc]"
                      scope="row"
                    >
                      {getRoleLabel(role)}
                    </th>
                    {filteredPermissions.map((permission) => {
                      const isAssigned =
                        rolePermissions[role].includes(permission.id)

                      return (
                        <td
                          className="border-b border-e border-haseen-divider px-3 py-3 group-hover:bg-[#fbfdff]"
                          key={permission.id}
                        >
                          <input
                            className="size-5 cursor-pointer accent-haseen-primary focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-[#68b6cc] disabled:cursor-not-allowed disabled:opacity-50"
                            type="checkbox"
                            checked={isAssigned}
                            disabled={pendingRole !== null}
                            aria-label={`${getRoleLabel(role)}: ${permission.name}`}
                            onChange={() =>
                              onTogglePermission(role, permission.id)
                            }
                          />
                        </td>
                      )
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </div>
  )
}

export default PermissionMatrixPage
