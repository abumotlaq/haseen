import { useState } from 'react'
import { Link } from 'react-router-dom'
import type { User, UserRole } from '../data/users'
import {
  AccountAccessRequestError,
  type AccountAccessLink,
} from '../api/accountAccess'
import {
  formatLocalDateTime,
  formatNumber,
  getRoleLabel,
  getSafeArabicErrorMessage,
  getUserStatusLabel,
} from '../utils/arabicPresentation'

interface UsersPageProps {
  users: User[];
  onDeleteUser: (userId: string) => Promise<void>;
  canManageLoginAccess?: boolean;
  onGenerateAccountAccessLink?: (
    userId: string,
  ) => Promise<AccountAccessLink>;
}

function UsersPage({
  users,
  onDeleteUser,
  canManageLoginAccess = false,
  onGenerateAccountAccessLink,
}: UsersPageProps) {
  const [pendingUserId, setPendingUserId] = useState<string | null>(null)
  const [deleteError, setDeleteError] = useState<string | null>(null)
  const [search, setSearch] = useState('')
  const [statusFilter, setStatusFilter] = useState<'all' | User['status']>(
    'all',
  )
  const [sortOrder, setSortOrder] = useState<'asc' | 'desc'>('asc')
  const [currentPage, setCurrentPage] = useState(1)
  const [roleFilter, setRoleFilter] = useState<'all' | UserRole>('all')
  const [accountAccessLink, setAccountAccessLink] = useState<{
    userId: string
    value: AccountAccessLink
  } | null>(null)
  const [accountAccessError, setAccountAccessError] = useState<string | null>(null)
  const [pendingLinkUserId, setPendingLinkUserId] = useState<string | null>(null)
  const [copiedLink, setCopiedLink] = useState(false)

  const pageSize = 5

  const normalizedSearch = search.trim().toLowerCase()

  const filteredUsers = users.filter((user) => {
    const matchesSearch =
      user.name.toLowerCase().includes(normalizedSearch) ||
      user.email.toLowerCase().includes(normalizedSearch);

    const matchesStatus =
      statusFilter === "all" || user.status === statusFilter;

    const matchesRole = roleFilter === "all" || user.role === roleFilter;

    return matchesSearch && matchesStatus && matchesRole;
  })

  const sortedUsers = [...filteredUsers].sort((a, b) => {
    const comparison = a.name.localeCompare(b.name);

    return sortOrder === "asc" ? comparison : -comparison;
  })

  const totalPages = Math.max(1, Math.ceil(sortedUsers.length / pageSize))

  const pageToShow = Math.min(currentPage, totalPages)

  const startIndex = (pageToShow - 1) * pageSize

  const paginatedUsers = sortedUsers.slice(startIndex, startIndex + pageSize)
  const firstResult = sortedUsers.length === 0 ? 0 : startIndex + 1
  const lastResult = startIndex + paginatedUsers.length

  async function handleDeleteUser(userId: string) {
    setDeleteError(null)
    setPendingUserId(userId)

    try {
      await onDeleteUser(userId)
    } catch (error) {
      setDeleteError(getSafeArabicErrorMessage(error, 'تعذر حذف المستخدم. يرجى المحاولة مجدداً.'))
    } finally {
      setPendingUserId(null)
    }
  }

  async function handleGenerateAccountAccessLink(userId: string) {
    if (!onGenerateAccountAccessLink) return
    setAccountAccessError(null)
    setAccountAccessLink(null)
    setCopiedLink(false)
    setPendingLinkUserId(userId)
    try {
      const value = await onGenerateAccountAccessLink(userId)
      setAccountAccessLink({ userId, value })
    } catch (error) {
      setAccountAccessError(
        error instanceof AccountAccessRequestError && error.status === 429
          ? error.message
          : 'تعذر إنشاء الرابط. تحقق من حالة المستخدم وصلاحياتك ثم حاول مجدداً.',
      )
    } finally {
      setPendingLinkUserId(null)
    }
  }

  async function handleCopyLink(link: string) {
    try {
      await navigator.clipboard.writeText(link)
      setCopiedLink(true)
    } catch {
      setAccountAccessError(
        'تعذر نسخ الرابط تلقائياً. حدده وانسخه يدوياً.',
      )
    }
  }

  return (
    <div className="grid min-w-0 gap-6 pb-8">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <span className="text-xs font-extrabold text-haseen-teal">
            إدارة الهويات
          </span>
          <h1 className="mb-1 mt-1 text-[clamp(1.7rem,3vw,2.2rem)] font-extrabold leading-[1.4] text-haseen-heading">
            المستخدمون
          </h1>
          <p className="m-0 max-w-2xl text-sm leading-7 text-haseen-muted">
            استعرض ملفات المستخدمين، وابحث عنها، وتابع الأدوار وحالة الدخول.
          </p>
        </div>
        <Link
          className="inline-flex min-h-11 items-center justify-center rounded-control border border-haseen-primary bg-haseen-primary px-5 py-2.5 font-bold text-white no-underline transition-colors hover:border-haseen-primary-hover hover:bg-haseen-primary-hover hover:text-white focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-[#68b6cc]"
          to="/users/create"
        >
          إضافة مستخدم
        </Link>
      </header>

      {deleteError && (
        <p className="m-0 rounded-control border border-haseen-red/30 bg-haseen-red-soft px-4 py-3 text-sm font-bold text-haseen-red-dark" role="alert">
          {deleteError}
        </p>
      )}
      {accountAccessError && (
        <p className="m-0 rounded-control border border-haseen-red/30 bg-haseen-red-soft px-4 py-3 text-sm font-bold text-haseen-red-dark" role="alert">
          {accountAccessError}
        </p>
      )}
      {accountAccessLink && (
        <section
          aria-live="polite"
          className="grid min-w-0 gap-4 rounded-haseen-card border border-haseen-line bg-haseen-surface p-5 shadow-haseen-card"
        >
          <h2 className="m-0 text-lg font-extrabold text-haseen-heading">
            {accountAccessLink.value.purpose === 'activation'
              ? 'رابط تفعيل دخول المستخدم'
              : 'رابط إعادة تعيين كلمة المرور'}
          </h2>
          <p className="m-0 text-sm leading-7 text-haseen-muted">
            هذا الرابط صالح للاستخدام مرة واحدة وينتهي في{' '}
            {formatLocalDateTime(accountAccessLink.value.expiresAt)}.
            أرسله للمستخدم عبر قناة موثوقة؛ لن تتمكن من عرضه مجدداً بعد إغلاقه.
          </p>
          <label className="text-sm font-bold text-haseen-heading" htmlFor="account-access-link">
            رابط آمن لمرة واحدة
          </label>
          <input
            className="min-w-0 rounded-control border border-haseen-line bg-haseen-gray-soft px-3 py-2 text-sm"
            id="account-access-link"
            type="text"
            dir="ltr"
            readOnly
            value={accountAccessLink.value.link}
            onFocus={(event) => event.currentTarget.select()}
          />
          <div className="flex flex-wrap gap-3">
            <button
              className="min-h-10 rounded-control border border-haseen-primary bg-haseen-primary px-4 py-2 font-bold text-white hover:border-haseen-primary-hover hover:bg-haseen-primary-hover focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-[#68b6cc]"
              type="button"
              onClick={() => void handleCopyLink(accountAccessLink.value.link)}
            >
              {copiedLink ? 'تم نسخ الرابط' : 'نسخ الرابط'}
            </button>
            <button
              className="min-h-10 rounded-control border border-haseen-line bg-white px-4 py-2 font-bold text-haseen-heading hover:border-haseen-primary focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-[#68b6cc]"
              type="button"
              onClick={() => setAccountAccessLink(null)}
            >
              إخفاء الرابط
            </button>
          </div>
        </section>
      )}

      <section
        aria-labelledby="users-filters-title"
        className="grid min-w-0 gap-4 rounded-haseen-card border border-haseen-line bg-haseen-surface p-5 shadow-haseen-card"
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="m-0 text-base font-extrabold text-haseen-heading" id="users-filters-title">
            البحث والتصفية
          </h2>
          <button
            className="min-h-9 rounded-control border border-haseen-line bg-white px-3 py-1.5 text-sm font-bold text-haseen-muted hover:border-haseen-primary hover:text-haseen-heading focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-[#68b6cc]"
            type="button"
            onClick={() => {
              setSearch('')
              setStatusFilter('all')
              setRoleFilter('all')
              setCurrentPage(1)
            }}
          >
            مسح عوامل التصفية
          </button>
        </div>
        <div className="grid min-w-0 grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
          <div className="grid min-w-0 gap-1.5">
            <label className="text-sm font-bold text-haseen-heading" htmlFor="user-search">البحث عن مستخدم</label>
            <input
              className="min-w-0 rounded-control border border-haseen-line bg-white px-3 py-2 text-sm focus:border-haseen-primary focus:outline-3 focus:outline-offset-2 focus:outline-[#68b6cc]"
              id="user-search"
              type="search"
              placeholder="الاسم أو البريد الإلكتروني"
              dir="auto"
              value={search}
              onChange={(event) => {
                setSearch(event.target.value)
                setCurrentPage(1)
              }}
            />
          </div>
          <div className="grid min-w-0 gap-1.5">
            <label className="text-sm font-bold text-haseen-heading" htmlFor="status-filter">تصفية حسب الحالة</label>
            <select
              className="min-w-0 rounded-control border border-haseen-line bg-white px-3 py-2 text-sm focus:border-haseen-primary focus:outline-3 focus:outline-offset-2 focus:outline-[#68b6cc]"
              id="status-filter"
              value={statusFilter}
              onChange={(event) => {
                setStatusFilter(event.target.value as typeof statusFilter)
                setCurrentPage(1)
              }}
            >
              <option value="all">كل الحالات</option>
              <option value="active">نشط</option>
              <option value="inactive">غير نشط</option>
            </select>
          </div>
          <div className="grid min-w-0 gap-1.5">
            <label className="text-sm font-bold text-haseen-heading" htmlFor="role-filter">تصفية حسب الدور</label>
            <select
              className="min-w-0 rounded-control border border-haseen-line bg-white px-3 py-2 text-sm focus:border-haseen-primary focus:outline-3 focus:outline-offset-2 focus:outline-[#68b6cc]"
              id="role-filter"
              value={roleFilter}
              onChange={(event) => {
                setRoleFilter(event.target.value as typeof roleFilter)
                setCurrentPage(1)
              }}
            >
              <option value="all">كل الأدوار</option>
              <option value="Administrator">مدير النظام</option>
              <option value="Manager">مدير</option>
              <option value="Developer">مطور</option>
              <option value="Analyst">محلل</option>
              <option value="Viewer">مستعرض</option>
            </select>
          </div>
          <div className="grid min-w-0 gap-1.5">
            <label className="text-sm font-bold text-haseen-heading" htmlFor="sort-order">ترتيب حسب الاسم</label>
            <select
              className="min-w-0 rounded-control border border-haseen-line bg-white px-3 py-2 text-sm focus:border-haseen-primary focus:outline-3 focus:outline-offset-2 focus:outline-[#68b6cc]"
              id="sort-order"
              value={sortOrder}
              onChange={(event) => {
                setSortOrder(event.target.value as typeof sortOrder)
                setCurrentPage(1)
              }}
            >
              <option value="asc">أبجدياً تصاعدياً</option>
              <option value="desc">أبجدياً تنازلياً</option>
            </select>
          </div>
        </div>
      </section>

      <section
        aria-labelledby="users-list-title"
        className="min-w-0 overflow-hidden rounded-haseen-card border border-haseen-line bg-haseen-surface shadow-haseen-card"
      >
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-haseen-divider px-5 py-4">
          <h2 className="m-0 text-base font-extrabold text-haseen-heading" id="users-list-title">
            قائمة المستخدمين
          </h2>
          <p className="m-0 text-sm text-haseen-muted">
            عرض {formatNumber(firstResult)}–{formatNumber(lastResult)} من أصل {formatNumber(filteredUsers.length)} مستخدم (الإجمالي: {formatNumber(users.length)})
          </p>
        </div>

      {users.length === 0 ? (
        <div className="px-5 py-10 text-center">
          <p className="m-0 text-sm text-haseen-muted">
            لا يوجد مستخدمون بعد.
          </p>
          <Link className="mt-3 inline-block font-bold text-haseen-primary underline underline-offset-4" to="/users/create">
            أضف أول مستخدم
          </Link>
        </div>
      ) : filteredUsers.length === 0 ? (
        <div className="px-5 py-10 text-center">
          <p className="m-0 text-sm text-haseen-muted">
            لا يوجد مستخدمون يطابقون البحث أو عوامل التصفية المحددة.
          </p>
        </div>
      ) : (
        <div className="min-w-0">
          <div className="max-w-full overflow-x-auto" tabIndex={0} aria-label="جدول المستخدمين، يمكن تمريره أفقياً">
            <table className="w-full min-w-[900px] border-collapse text-start text-sm" aria-label="قائمة المستخدمين">
              <thead className="bg-haseen-gray-soft text-xs font-extrabold text-haseen-muted">
                <tr>
                  <th className="whitespace-nowrap px-4 py-3 text-start" scope="col">الاسم</th>
                  <th className="whitespace-nowrap px-4 py-3 text-start" scope="col">البريد الإلكتروني</th>
                  <th className="whitespace-nowrap px-4 py-3 text-start" scope="col">الدور</th>
                  <th className="whitespace-nowrap px-4 py-3 text-start" scope="col">الحالة</th>
                  <th className="whitespace-nowrap px-4 py-3 text-start" scope="col">دخول النظام</th>
                  <th className="whitespace-nowrap px-4 py-3 text-start" scope="col">الإجراءات</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-haseen-divider">
            {paginatedUsers.map((user) => (
              <tr className="transition-colors hover:bg-[#fbfdff]" key={user.id}>
                <td className="whitespace-nowrap px-4 py-4 font-bold text-haseen-heading">
                  <Link className="rounded-sm text-haseen-primary underline-offset-4 hover:underline focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-[#68b6cc]" to={`/users/${user.id}`}>
                    <bdi dir="auto">{user.name}</bdi>
                  </Link>
                </td>
                <td className="whitespace-nowrap px-4 py-4 text-haseen-muted"><bdi dir="ltr">{user.email}</bdi></td>
                <td className="whitespace-nowrap px-4 py-4 text-haseen-ink">{getRoleLabel(user.role)}</td>
                <td className="whitespace-nowrap px-4 py-4">
                  <span className={`inline-flex rounded-full px-2.5 py-1 text-xs font-bold ${user.status === 'active' ? 'bg-haseen-green-soft text-haseen-green-dark' : 'bg-haseen-gray-soft text-haseen-muted'}`}>
                    {getUserStatusLabel(user.status)}
                  </span>
                </td>
                <td className="whitespace-nowrap px-4 py-4 text-haseen-muted">
                  {user.hasLoginAccess
                    ? user.status === 'active'
                      ? 'مفعّل'
                      : 'موجود لكن الملف غير نشط'
                    : user.hasLoginAccess === false
                      ? 'غير مفعّل'
                      : 'غير محدد'}
                </td>
                <td className="px-4 py-3">
                  <div className="flex flex-wrap items-center gap-2">
                  <Link className="rounded-control border border-haseen-line bg-white px-3 py-1.5 text-xs font-bold text-haseen-heading no-underline hover:border-haseen-primary focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-[#68b6cc]" to={`/users/${user.id}/edit`}>تعديل</Link>
                  {canManageLoginAccess && (
                    <>
                      <button
                        className="min-h-8 rounded-control border border-haseen-line bg-white px-3 py-1.5 text-xs font-bold text-haseen-primary hover:border-haseen-primary focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-[#68b6cc] disabled:cursor-not-allowed disabled:opacity-50"
                        type="button"
                        disabled={
                          user.status !== 'active' ||
                          pendingLinkUserId !== null
                        }
                        title={
                          user.status === 'inactive'
                            ? 'فعّل ملف المستخدم قبل إعداد دخوله.'
                            : undefined
                        }
                        onClick={() =>
                          void handleGenerateAccountAccessLink(user.id)
                        }
                      >
                        {pendingLinkUserId === user.id
                          ? 'جارٍ إنشاء الرابط...'
                          : user.hasLoginAccess
                            ? 'إعادة تعيين كلمة المرور'
                            : 'تفعيل الدخول'}
                      </button>
                    </>
                  )}
                  <button
                    className="min-h-8 rounded-control border border-haseen-red/30 bg-white px-3 py-1.5 text-xs font-bold text-haseen-red-dark hover:border-haseen-red focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-[#68b6cc] disabled:cursor-not-allowed disabled:opacity-50"
                    type="button"
                    disabled={pendingUserId !== null}
                    onClick={() => void handleDeleteUser(user.id)}
                  >
                    {pendingUserId === user.id ? 'جارٍ الحذف...' : 'حذف'}
                  </button>
                  </div>
                </td>
              </tr>
            ))}
              </tbody>
            </table>
          </div>
          <div className="flex flex-wrap items-center justify-center gap-3 border-t border-haseen-divider px-5 py-4">
            <button
              className="min-h-9 rounded-control border border-haseen-line bg-white px-3 py-1.5 text-sm font-bold text-haseen-heading hover:border-haseen-primary focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-[#68b6cc] disabled:cursor-not-allowed disabled:opacity-50"
              type="button"
              disabled={pageToShow === 1}
              onClick={() => setCurrentPage(pageToShow - 1)}
            >
              السابق
            </button>
            <span className="text-sm font-bold text-haseen-muted" aria-live="polite">
              الصفحة {formatNumber(pageToShow)} من {formatNumber(totalPages)}
            </span>
            <button
              className="min-h-9 rounded-control border border-haseen-line bg-white px-3 py-1.5 text-sm font-bold text-haseen-heading hover:border-haseen-primary focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-[#68b6cc] disabled:cursor-not-allowed disabled:opacity-50"
              type="button"
              disabled={pageToShow === totalPages}
              onClick={() => setCurrentPage(pageToShow + 1)}
            >
              التالي
            </button>
          </div>
        </div>
      )}
      </section>
    </div>
  );
}

export default UsersPage;
