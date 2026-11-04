import { describe, expect, it } from 'vitest'
import {
  isRolePermissions,
  rolePermissions,
} from './rolePermissions'
import type { RolePermissions } from './rolePermissions'

describe('isRolePermissions', () => {
    
  it('accepts the default role permissions', () => {
    expect(isRolePermissions(rolePermissions)).toBe(true)
  })

  it('rejects null', () => {
    expect(isRolePermissions(null)).toBe(false)
  })

  it('rejects an array instead of an object', () => {
    expect(isRolePermissions([])).toBe(false)
  })

  it('rejects missing roles', () => {
    const invalidPermissions: Partial<RolePermissions> = {
      ...rolePermissions,
    }

    delete invalidPermissions.Viewer

    expect(isRolePermissions(invalidPermissions)).toBe(false)
  })

  it('rejects unknown permission IDs', () => {
    const invalidPermissions = {
      ...rolePermissions,
      Viewer: ['users.read', 'users.deleet'],
    }

    expect(isRolePermissions(invalidPermissions)).toBe(false)
  })

  it('rejects a role whose permissions are not an array', () => {
    const invalidPermissions = {
      ...rolePermissions,
      Viewer: 'users.read',
    }

    expect(isRolePermissions(invalidPermissions)).toBe(false)
  })

  it('accepts a role with an empty permission list', () => {
    const validPermissions = {
      ...rolePermissions,
      Viewer: [],
    }

    expect(isRolePermissions(validPermissions)).toBe(true)
  })
})
it('rejects unknown roles', () => {
  const invalidPermissions = {
    ...rolePermissions,
    SuperAdmin: ['users.read'],
  }

  expect(isRolePermissions(invalidPermissions)).toBe(false)
})

it('rejects duplicate permission IDs', () => {
  const invalidPermissions = {
    ...rolePermissions,
    Viewer: ['users.read', 'users.read'],
  }

  expect(isRolePermissions(invalidPermissions)).toBe(false)
})