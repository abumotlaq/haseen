import assert from 'node:assert/strict'
import test from 'node:test'
import type { Pool } from 'pg'
import { bootstrapSystemAdmin } from './systemAdminBootstrap.js'

interface BootstrapState {
  user: { id: string; email: string; status: string; role: string } | null
  hasAuthenticationAccount: boolean
  systemAdminRoleExists: boolean
  permissions: string[]
  assignedPermissions: string[]
  auditRows: unknown[][]
  queries: string[]
  auditWriteFails: boolean
}

function makePool(state: BootstrapState): Pool {
  const pool = {
    async connect() {
      let originalRole = state.user?.role
      let originalAssignments = [...state.assignedPermissions]
      const pendingAuditRows: unknown[][] = []
      return {
        async query(sql: string, values: unknown[] = []) {
          const query = sql.trim()
          state.queries.push(query)
          if (query === 'BEGIN') {
            originalRole = state.user?.role
            originalAssignments = [...state.assignedPermissions]
            return { rows: [], rowCount: 0 }
          }
          if (query === 'COMMIT') {
            state.auditRows.push(...pendingAuditRows)
            return { rows: [], rowCount: 0 }
          }
          if (query === 'ROLLBACK') {
            if (state.user && originalRole) state.user.role = originalRole
            state.assignedPermissions = originalAssignments
            pendingAuditRows.length = 0
            return { rows: [], rowCount: 0 }
          }
          if (query.includes('FROM users') && query.includes('FOR UPDATE')) {
            const userMatches =
              state.user !== null &&
              state.user.status === 'active' &&
              state.hasAuthenticationAccount &&
              state.user.email.toLowerCase() === String(values[0]).toLowerCase()
            return {
              rows: userMatches ? [{ id: state.user!.id }] : [],
              rowCount: userMatches ? 1 : 0,
            }
          }
          if (query.includes("name = 'SYSTEM_ADMIN'") && query.includes('FOR UPDATE')) {
            return state.systemAdminRoleExists
              ? { rows: [{ name: 'SYSTEM_ADMIN' }], rowCount: 1 }
              : { rows: [], rowCount: 0 }
          }
          if (query.includes('INSERT INTO role_permissions')) {
            state.assignedPermissions = [
              ...new Set([...state.assignedPermissions, ...state.permissions]),
            ]
            return { rows: [], rowCount: state.permissions.length }
          }
          if (query.includes("SET role = 'SYSTEM_ADMIN'")) {
            if (state.user && state.user.id === values[0] && state.user.status === 'active') {
              state.user.role = 'SYSTEM_ADMIN'
              return { rows: [{ id: state.user.id }], rowCount: 1 }
            }
            return { rows: [], rowCount: 0 }
          }
          if (query.includes('INSERT INTO audit_logs')) {
            if (state.auditWriteFails) throw new Error('Audit write failed.')
            pendingAuditRows.push([...values])
            return { rows: [], rowCount: 1 }
          }
          throw new Error(`Unexpected query: ${query}`)
        },
        release() {},
      }
    },
  }
  return pool as unknown as Pool
}

function blankState(overrides: Partial<BootstrapState> = {}): BootstrapState {
  return {
    user: {
      id: 'user-1',
      email: 'admin@example.com',
      status: 'active',
      role: 'Administrator',
    },
    hasAuthenticationAccount: true,
    systemAdminRoleExists: true,
    permissions: ['users.read', 'users.update'],
    assignedPermissions: [],
    auditRows: [],
    queries: [],
    auditWriteFails: false,
    ...overrides,
  }
}

const input = {
  email: 'admin@example.com',
  operatorName: 'Production operator',
  reason: 'Initial protected administrator setup.',
}

test('bootstraps an active authenticated account and audits the privilege change', async () => {
  const state = blankState()
  const result = await bootstrapSystemAdmin(makePool(state), input)

  assert.deepEqual(result, { kind: 'bootstrapped', userId: 'user-1' })
  assert.equal(state.user?.role, 'SYSTEM_ADMIN')
  assert.deepEqual(state.assignedPermissions, state.permissions)
  assert.equal(state.auditRows.length, 1)
  assert.equal(state.auditRows[0][1], 'system_admin.bootstrap')
  assert.equal(state.auditRows[0][2], null)
  assert.equal(state.auditRows[0][3], input.operatorName)
  assert.equal(state.auditRows[0][5], 'system_admin')
  assert.equal(state.auditRows[0][6], 'user-1')
  assert.equal(state.auditRows[0][7], input.reason)

  const lockIndex = state.queries.findIndex((query) =>
    query.includes("name = 'SYSTEM_ADMIN'") && query.includes('FOR UPDATE'),
  )
  const assignmentIndex = state.queries.findIndex((query) =>
    query.includes('INSERT INTO role_permissions'),
  )
  assert.ok(lockIndex >= 0 && assignmentIndex > lockIndex)
})

test('refuses accounts without an active authenticated profile', async () => {
  const state = blankState({ hasAuthenticationAccount: false })
  const result = await bootstrapSystemAdmin(makePool(state), input)

  assert.deepEqual(result, { kind: 'user_not_found' })
  assert.equal(state.user?.role, 'Administrator')
  assert.deepEqual(state.assignedPermissions, [])
  assert.deepEqual(state.auditRows, [])
})

test('rolls back role and permission changes if the bootstrap audit fails', async () => {
  const state = blankState({ auditWriteFails: true })

  await assert.rejects(
    bootstrapSystemAdmin(makePool(state), input),
    /Audit write failed/,
  )

  assert.equal(state.user?.role, 'Administrator')
  assert.deepEqual(state.assignedPermissions, [])
  assert.deepEqual(state.auditRows, [])
})
