export type PermissionAction =
  | 'read'
  | 'create'
  | 'update'
  | 'delete'
  | 'approve'

export type PermissionResource =
  | 'users'
  | 'roles'
  | 'permissions'
  | 'access-requests'
  | 'audit-logs'
  | 'access-reviews'

export interface Permission {
  id: string
  name: string
  description: string
  resource: PermissionResource
  action: PermissionAction
}

export const permissions = [
  {
    id: 'users.read',
    name: 'عرض المستخدمين',
    description: 'استعراض حسابات الموظفين ومعلوماتهم.',
    resource: 'users',
    action: 'read',
  },
  {
    id: 'users.create',
    name: 'إنشاء المستخدمين',
    description: 'إنشاء حسابات جديدة للموظفين.',
    resource: 'users',
    action: 'create',
  },
  {
    id: 'users.update',
    name: 'تعديل المستخدمين',
    description: 'تعديل معلومات حسابات الموظفين.',
    resource: 'users',
    action: 'update',
  },
  {
    id: 'users.delete',
    name: 'حذف المستخدمين',
    description: 'إزالة حسابات الموظفين.',
    resource: 'users',
    action: 'delete',
  },
  {
    id: 'roles.read',
    name: 'عرض الأدوار',
    description: 'استعراض الأدوار والصلاحيات المسندة إليها.',
    resource: 'roles',
    action: 'read',
  },
  {
    id: 'roles.update',
    name: 'تعديل الأدوار',
    description: 'تعديل إعدادات الأدوار.',
    resource: 'roles',
    action: 'update',
  },
  {
    id: 'access-requests.read',
    name: 'عرض طلبات الوصول',
    description: 'استعراض طلبات الوصول المقدمة.',
    resource: 'access-requests',
    action: 'read',
  },
  {
    id: 'access-requests.approve',
    name: 'اعتماد طلبات الوصول',
    description: 'الموافقة على طلبات الوصول أو رفضها.',
    resource: 'access-requests',
    action: 'approve',
  },
  {
    id: 'audit-logs.read',
    name: 'عرض سجل التدقيق',
    description: 'استعراض الأنشطة المسجلة في النظام.',
    resource: 'audit-logs',
    action: 'read',
  },
  {
    id: 'access-reviews.read',
    name: 'عرض مراجعات الوصول',
    description: 'استعراض حملات مراجعة الوصول واللقطات المحفوظة.',
    resource: 'access-reviews',
    action: 'read',
  },
  {
    id: 'access-reviews.create',
    name: 'إنشاء مراجعات الوصول',
    description: 'إنشاء حملات اعتماد الوصول.',
    resource: 'access-reviews',
    action: 'create',
  },
  {
    id: 'access-reviews.approve',
    name: 'اتخاذ قرارات مراجعة الوصول',
    description: 'تسجيل قرارات اعتماد الوصول.',
    resource: 'access-reviews',
    action: 'approve',
  },
] as const satisfies readonly Permission[]
  export type PermissionId = (typeof permissions)[number]['id']