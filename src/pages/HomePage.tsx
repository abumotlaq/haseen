import { Link } from 'react-router-dom'

interface HomePageProps {
  userName: string
  permissions: readonly string[]
}

type HomeIconName =
  | 'users'
  | 'roles'
  | 'permissions'
  | 'requests'
  | 'reviews'
  | 'audit'
  | 'matrix'
  | 'arrow'

interface HomeIconProps {
  name: HomeIconName
  className?: string
}

function HomeIcon({ name, className = 'size-6 shrink-0' }: HomeIconProps) {
  const paths: Record<HomeIconName, string> = {
    users: 'M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2 M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8 M22 21v-2a4 4 0 0 0-3-3.87 M16 3.13a4 4 0 0 1 0 7.75',
    roles: 'M12 3 4 7v5c0 5 3.4 8 8 9 4.6-1 8-4 8-9V7l-8-4Z M9 12l2 2 4-4',
    permissions: 'M12 15v2 M8 10V7a4 4 0 1 1 8 0v3 M6 10h12v10H6z',
    requests: 'M8 6h13 M8 12h13 M8 18h13 M3 6h.01 M3 12h.01 M3 18h.01',
    reviews: 'M9 11l3 3L22 4 M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11',
    audit: 'M12 8v4l3 2 M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0',
    matrix: 'M4 4h6v6H4z M14 4h6v6h-6z M4 14h6v6H4z M14 14h6v6h-6z',
    arrow: 'M5 12h14 M12 5l7 7-7 7',
  }

  return (
    <svg
      aria-hidden="true"
      className={className}
      fill="none"
      viewBox="0 0 24 24"
    >
      <path
        d={paths[name]}
        stroke="currentColor"
        strokeLinecap="round"
        strokeLinejoin="round"
        strokeWidth="1.8"
      />
    </svg>
  )
}

const modules = [
  {
    title: 'المستخدمون',
    description: 'إدارة ملفات المستخدمين وحالة الوصول إلى الحسابات.',
    to: '/users',
    icon: 'users',
    permissions: ['users.read'],
    tone: 'bg-haseen-teal-soft text-haseen-teal',
  },
  {
    title: 'الأدوار',
    description: 'استعراض الأدوار ومراجعة المستخدمين المسندين إليها.',
    to: '/roles',
    icon: 'roles',
    permissions: ['roles.read', 'users.read'],
    tone: 'bg-haseen-blue-soft text-haseen-blue',
  },
  {
    title: 'الصلاحيات',
    description: 'استكشاف الصلاحيات المتاحة ومواردها وإجراءاتها.',
    to: '/permissions',
    icon: 'permissions',
    permissions: ['roles.read'],
    tone: 'bg-haseen-gray-soft text-haseen-muted',
  },
  {
    title: 'طلبات الوصول',
    description: 'متابعة طلبات الوصول المؤقتة وقراراتها.',
    to: '/access-requests',
    icon: 'requests',
    permissions: [],
    tone: 'bg-haseen-amber-soft text-haseen-amber-dark',
  },
  {
    title: 'مراجعات الوصول',
    description: 'عرض حملات اعتماد الصلاحيات وقرارات المراجعة.',
    to: '/access-reviews',
    icon: 'reviews',
    permissions: ['access-reviews.read'],
    tone: 'bg-haseen-green-soft text-haseen-green-dark',
  },
  {
    title: 'سجل التدقيق',
    description: 'الرجوع إلى سجل أحداث وعمليات الوصول المسجلة.',
    to: '/audit-logs',
    icon: 'audit',
    permissions: ['audit-logs.read'],
    tone: 'bg-haseen-red-soft text-haseen-red-dark',
  },
  {
    title: 'مصفوفة الصلاحيات',
    description: 'مراجعة الصلاحيات المسندة إلى كل دور.',
    to: '/permission-matrix',
    icon: 'matrix',
    permissions: ['roles.read', 'roles.update'],
    tone: 'bg-haseen-blue-soft text-haseen-blue',
  },
] as const

function HomePage({ userName, permissions }: HomePageProps) {
  const visibleModules = modules.filter((module) =>
    module.permissions.every((permission) => permissions.includes(permission)),
  )

  return (
    <div className="grid gap-7 pb-9">
      <section className="relative isolate overflow-hidden rounded-[22px] border border-haseen-line bg-linear-to-br from-white via-haseen-teal-soft to-white p-[clamp(24px,4vw,42px)] shadow-haseen-card">
        <div className="pointer-events-none absolute -end-16 -top-24 -z-10 size-72 rounded-full border-[38px] border-white/50" />
        <div className="relative max-w-3xl">
          <span className="text-xs font-extrabold text-haseen-teal">
            منصة حوكمة الهوية وإدارة الوصول
          </span>
          <h1 className="my-2 text-[clamp(1.8rem,4vw,2.7rem)] font-extrabold leading-[1.35] text-haseen-heading">
            أهلاً بك في حصين
          </h1>
          <p className="mb-0 mt-2 max-w-2xl text-base leading-8 text-haseen-muted">
            <bdi dir="auto">{userName}</bdi>، من هنا يمكنك الوصول إلى أدوات إدارة
            الهويات والصلاحيات ومتابعة طلبات الوصول ضمن مساحة عمل موحدة.
          </p>
          <Link
            className="mt-6 inline-flex min-h-12 items-center gap-3 rounded-control border border-haseen-primary bg-haseen-primary px-5 py-2.5 font-bold text-white no-underline shadow-sm transition-colors hover:border-haseen-primary-hover hover:bg-haseen-primary-hover hover:text-white focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-[#68b6cc]"
            to="/access-requests/create"
          >
            إنشاء طلب وصول
            <HomeIcon name="arrow" className="size-5 -scale-x-100" />
          </Link>
        </div>
      </section>

      <section aria-labelledby="home-modules-title">
        <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
          <div>
            <span className="text-xs font-extrabold text-haseen-teal">
              مساحة العمل
            </span>
            <h2
              className="mb-0 mt-1 text-xl font-extrabold text-haseen-heading"
              id="home-modules-title"
            >
              استكشف وحدات حصين
            </h2>
          </div>
          <p className="m-0 text-sm text-haseen-muted">
            اختر الوحدة للانتقال إلى مهامها.
          </p>
        </div>

        <nav
          className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3"
          aria-label="وحدات حوكمة الهوية والوصول"
        >
          {visibleModules.map((module) => (
            <Link
              className="group flex min-h-[156px] min-w-0 items-start gap-4 rounded-haseen-card border border-haseen-line bg-haseen-surface p-5 text-inherit no-underline shadow-haseen-card transition-colors hover:border-[#b7cbd6] hover:bg-[#fbfdff] focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-[#68b6cc]"
              key={module.to}
              to={module.to}
            >
              <span
                className={`grid size-12 shrink-0 place-items-center rounded-[14px] ${module.tone}`}
              >
                <HomeIcon name={module.icon} />
              </span>
              <span className="grid min-w-0 flex-1 gap-1">
                <strong className="text-base font-extrabold text-haseen-heading group-hover:text-haseen-primary-hover">
                  {module.title}
                </strong>
                <span className="text-sm leading-6 text-haseen-muted">
                  {module.description}
                </span>
              </span>
              <HomeIcon
                name="arrow"
                className="mt-1 size-5 shrink-0 -scale-x-100 text-haseen-gray transition-transform group-hover:-translate-x-1"
              />
            </Link>
          ))}
        </nav>
      </section>
    </div>
  )
}

export default HomePage
