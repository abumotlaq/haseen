export type ResourceType =
  | 'application'
  | 'server'
  | 'database'
  | 'file-storage'

export type RiskLevel = 'low' | 'medium' | 'high' | 'critical'

export type ResourceStatus = 'active' | 'inactive'

export interface Resource {
  id: string
  name: string
  description: string
  type: ResourceType
  ownerTeam: string
  status: ResourceStatus
}

export interface Entitlement {
  id: string
  resourceId: string
  permissionId: string
  name: string
  description: string
  riskLevel: RiskLevel
  status: ResourceStatus
}

export interface ResolvedEntitlement {
  entitlement: Entitlement | null
  resource: Resource | null
  entitlementLabel: string
  resourceLabel: string
  displayLabel: string
}

export const resources: Resource[] = [
  {
    id: 'hr-system',
    name: 'نظام الموارد البشرية',
    description: 'نظام داخلي لإدارة شؤون الموظفين والموارد البشرية.',
    type: 'application',
    ownerTeam: 'عمليات الأفراد',
    status: 'active',
  },
  {
    id: 'application-platform',
    name: 'منصة التطبيقات',
    description: 'منصة مشتركة لإعداد التطبيقات وإدارتها.',
    type: 'application',
    ownerTeam: 'هندسة المنصة',
    status: 'active',
  },
  {
    id: 'production-server-01',
    name: 'خادم الإنتاج 01',
    description: 'خادم إنتاج يديره فريق المنصة.',
    type: 'server',
    ownerTeam: 'هندسة المنصة',
    status: 'active',
  },
  {
    id: 'finance-reporting-db',
    name: 'قاعدة بيانات التقارير المالية',
    description: 'قاعدة بيانات تحتوي على بيانات التقارير المالية.',
    type: 'database',
    ownerTeam: 'الأنظمة المالية',
    status: 'active',
  },
]

export const entitlements: Entitlement[] = [
  {
    id: 'hr-employee-records-read',
    resourceId: 'hr-system',
    permissionId: 'external-entitlements.hr-employee-records-read',
    name: 'عرض سجلات الموظفين',
    description: 'استعراض سجلات الموظفين في نظام الموارد البشرية.',
    riskLevel: 'medium',
    status: 'active',
  },
  {
    id: 'hr-employee-records-update',
    resourceId: 'hr-system',
    permissionId: 'external-entitlements.hr-employee-records-update',
    name: 'تعديل سجلات الموظفين',
    description: 'تعديل سجلات الموظفين في نظام الموارد البشرية.',
    riskLevel: 'high',
    status: 'active',
  },
  {
    id: 'application-admin',
    resourceId: 'application-platform',
    permissionId: 'external-entitlements.application-admin',
    name: 'إدارة التطبيقات',
    description: 'إدارة إعدادات التطبيقات وضوابط الوصول الإدارية.',
    riskLevel: 'high',
    status: 'active',
  },
  {
    id: 'production-server-shell',
    resourceId: 'production-server-01',
    permissionId: 'external-entitlements.production-server-shell',
    name: 'الوصول إلى واجهة أوامر الإنتاج',
    description: 'الوصول إلى واجهة أوامر خادم الإنتاج.',
    riskLevel: 'critical',
    status: 'active',
  },
  {
    id: 'finance-reports-read',
    resourceId: 'finance-reporting-db',
    permissionId: 'external-entitlements.finance-reports-read',
    name: 'عرض التقارير المالية',
    description: 'استعراض البيانات المستخدمة في التقارير المالية.',
    riskLevel: 'medium',
    status: 'active',
  },
  {
    id: 'finance-database-admin',
    resourceId: 'finance-reporting-db',
    permissionId: 'external-entitlements.finance-database-admin',
    name: 'إدارة قاعدة البيانات المالية',
    description: 'تنفيذ العمليات الإدارية على قاعدة البيانات المالية.',
    riskLevel: 'critical',
    status: 'active',
  },
]

export function resolveEntitlement(
  entitlementId: string,
): ResolvedEntitlement {
  const entitlement =
    entitlements.find((item) => item.id === entitlementId) ?? null
  const resource = entitlement
    ? resources.find((item) => item.id === entitlement.resourceId) ?? null
    : null
  const entitlementLabel =
    entitlement?.name ?? `استحقاق غير متاح (${entitlementId})`
  const resourceLabel = entitlement
    ? resource?.name ?? `مورد غير متاح (${entitlement.resourceId})`
    : 'المورد غير متاح'

  return {
    entitlement,
    resource,
    entitlementLabel,
    resourceLabel,
    displayLabel: `${entitlementLabel} — ${resourceLabel}`,
  }
}

export function isEntitlementRequestable(
  entitlement: Entitlement,
  resourceCatalog: readonly Resource[],
): boolean {
  return (
    entitlement.status === 'active' &&
    resourceCatalog.some(
      (resource) =>
        resource.id === entitlement.resourceId &&
        resource.status === 'active',
    )
  )
}

export function isRequestableEntitlement(entitlementId: string): boolean {
  const entitlement = entitlements.find(
    (item) => item.id === entitlementId,
  )

  return entitlement
    ? isEntitlementRequestable(entitlement, resources)
    : false
}
