import type { AccessRequestStatus } from '../data/accessRequests'
import type { PermissionAction, PermissionResource } from '../data/permissions'
import type { UserRole, UserStatus } from '../data/users'

const roleLabels: Record<UserRole, string> = {
  Administrator: 'مدير النظام',
  Manager: 'مدير',
  Developer: 'مطور',
  Analyst: 'محلل',
  Viewer: 'مستعرض',
  SYSTEM_ADMIN: 'مسؤول النظام المحمي',
}

const userStatusLabels: Record<UserStatus, string> = {
  active: 'نشط',
  inactive: 'غير نشط',
}

const requestStatusLabels: Record<AccessRequestStatus, string> = {
  pending: 'قيد الانتظار',
  approved: 'تمت الموافقة',
  rejected: 'مرفوض',
  cancelled: 'ملغي',
  expired: 'منتهي الصلاحية',
}

const resourceLabels: Record<PermissionResource, string> = {
  users: 'المستخدمون',
  roles: 'الأدوار',
  permissions: 'الصلاحيات',
  'access-requests': 'طلبات الوصول',
  'audit-logs': 'سجل التدقيق',
  'access-reviews': 'مراجعات الوصول',
  'external-entitlements': 'استحقاقات الأنظمة الخارجية',
}

const actionLabels: Record<PermissionAction, string> = {
  read: 'عرض',
  create: 'إنشاء',
  update: 'تعديل',
  delete: 'حذف',
  approve: 'اعتماد',
}

export function getRoleLabel(role: UserRole): string {
  return roleLabels[role]
}

export function getUserStatusLabel(status: UserStatus): string {
  return userStatusLabels[status]
}

export function getRequestStatusLabel(status: AccessRequestStatus): string {
  return requestStatusLabels[status]
}

export function getResourceLabel(resource: PermissionResource): string {
  return resourceLabels[resource]
}

export function getActionLabel(action: PermissionAction): string {
  return actionLabels[action]
}

export function formatNumber(value: number): string {
  return value.toLocaleString('ar-u-nu-arab')
}

export function formatLocalDateTime(value: string | Date): string {
  const date = value instanceof Date ? value : new Date(value)
  if (Number.isNaN(date.getTime())) {
    return 'تاريخ غير متاح'
  }

  return new Intl.DateTimeFormat('ar-u-ca-gregory-nu-arab', {
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(date)
}

export function formatLocalDate(value: string): string {
  const dateOnly = /^\d{4}-\d{2}-\d{2}$/.test(value)
  const date = new Date(dateOnly ? `${value}T12:00:00` : value)
  if (Number.isNaN(date.getTime())) {
    return 'تاريخ غير متاح'
  }

  return new Intl.DateTimeFormat('ar-u-ca-gregory-nu-arab', {
    dateStyle: 'medium',
  }).format(date)
}

export function getSafeArabicErrorMessage(
  _error: unknown,
  fallback: string,
): string {
  return fallback
}
