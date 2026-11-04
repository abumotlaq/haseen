import { describe, expect, it } from 'vitest'
import {
  entitlements,
  isEntitlementRequestable,
  isRequestableEntitlement,
  resolveEntitlement,
  resources,
} from './resources'

describe('entitlement resource mapping', () => {
  it('maps every entitlement to an existing resource', () => {
    for (const entitlement of entitlements) {
      expect(
        resources.some((resource) => resource.id === entitlement.resourceId),
      ).toBe(true)
    }
  })

  it('resolves application administration to the application platform', () => {
    expect(resolveEntitlement('application-admin')).toMatchObject({
      entitlementLabel: 'إدارة التطبيقات',
      resourceLabel: 'منصة التطبيقات',
      displayLabel: 'إدارة التطبيقات — منصة التطبيقات',
    })
  })

  it('allows active entitlements with active resources only', () => {
    expect(isRequestableEntitlement('application-admin')).toBe(true)

    const applicationAdmin = entitlements.find(
      (entitlement) => entitlement.id === 'application-admin',
    )
    expect(applicationAdmin).toBeDefined()
    if (!applicationAdmin) {
      throw new Error('Expected application-admin catalog entry')
    }

    expect(isEntitlementRequestable(applicationAdmin, [])).toBe(false)
    expect(
      isEntitlementRequestable(
        { ...applicationAdmin, status: 'inactive' },
        resources,
      ),
    ).toBe(false)

    const applicationResource = resources.find(
      (resource) => resource.id === applicationAdmin.resourceId,
    )
    if (!applicationResource) {
      throw new Error('Expected application-platform catalog entry')
    }

    expect(
      isEntitlementRequestable(applicationAdmin, [
        {
          ...applicationResource,
          status: 'inactive',
        },
      ]),
    ).toBe(false)
  })

  it('identifies unavailable entitlement and resource references clearly', () => {
    expect(resolveEntitlement('removed-entitlement').displayLabel).toBe(
      'استحقاق غير متاح (removed-entitlement) — المورد غير متاح',
    )
    expect(resolveEntitlement('removed-entitlement').entitlement).toBeNull()
  })
})
