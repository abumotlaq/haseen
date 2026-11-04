import { permissions } from '../data/permissions'
import {
  getActionLabel,
  getResourceLabel,
} from '../utils/arabicPresentation'

function PermissionsPage() {
  return (
    <div className="grid min-w-0 gap-6 pb-8">
      <header>
        <span className="text-xs font-extrabold text-haseen-teal">
          مرجع الصلاحيات
        </span>
        <h1 className="mb-1 mt-1 text-[clamp(1.7rem,3vw,2.2rem)] font-extrabold leading-[1.4] text-haseen-heading">
          الصلاحيات
        </h1>
        <p className="m-0 max-w-2xl text-sm leading-7 text-haseen-muted">
          تعرّف على الإجراءات المتاحة لكل مجال ومعرّفاتها المستخدمة في النظام.
        </p>
      </header>

      <section
        aria-labelledby="permissions-table-title"
        className="min-w-0 overflow-hidden rounded-haseen-card border border-haseen-line bg-haseen-surface shadow-haseen-card"
      >
        <div className="border-b border-haseen-divider px-5 py-4">
          <h2
            className="m-0 text-base font-extrabold text-haseen-heading"
            id="permissions-table-title"
          >
            صلاحيات النظام
          </h2>
          <p className="mb-0 mt-1 text-sm text-haseen-muted">
            يوضح كل سجل اسم الصلاحية، ونطاقها، والإجراء الذي تتيحه.
          </p>
        </div>

        <div
          aria-label="جدول الصلاحيات، يمكن تمريره أفقياً"
          className="max-w-full overflow-x-auto"
          tabIndex={0}
        >
          <table
            aria-label="صلاحيات النظام"
            className="w-full min-w-[880px] border-collapse text-start text-sm"
          >
            <thead className="bg-haseen-gray-soft text-xs font-extrabold text-haseen-muted">
              <tr>
                <th className="whitespace-nowrap px-4 py-3 text-start" scope="col">
                  الصلاحية
                </th>
                <th className="whitespace-nowrap px-4 py-3 text-start" scope="col">
                  المجال
                </th>
                <th className="whitespace-nowrap px-4 py-3 text-start" scope="col">
                  الإجراء
                </th>
                <th className="whitespace-nowrap px-4 py-3 text-start" scope="col">
                  المعرّف المعتمد
                </th>
                <th className="min-w-64 px-4 py-3 text-start" scope="col">
                  الوصف
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-haseen-divider">
              {permissions.map((permission) => (
                <tr
                  className="transition-colors hover:bg-[#fbfdff]"
                  key={permission.id}
                >
                  <th
                    className="whitespace-nowrap px-4 py-4 text-start font-extrabold text-haseen-heading"
                    scope="row"
                  >
                    {permission.name}
                  </th>
                  <td className="whitespace-nowrap px-4 py-4">
                    <span className="inline-flex rounded-full bg-haseen-blue-soft px-2.5 py-1 text-xs font-bold text-haseen-blue">
                      {getResourceLabel(permission.resource)}
                    </span>
                  </td>
                  <td className="whitespace-nowrap px-4 py-4 text-haseen-ink">
                    {getActionLabel(permission.action)}
                  </td>
                  <td className="whitespace-nowrap px-4 py-4">
                    <code
                      className="rounded-md border border-haseen-line bg-haseen-gray-soft px-2 py-1 text-xs text-haseen-heading"
                      dir="ltr"
                    >
                      {permission.id}
                    </code>
                  </td>
                  <td className="px-4 py-4 leading-6 text-haseen-muted">
                    {permission.description}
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

export default PermissionsPage
