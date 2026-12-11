import assert from 'node:assert/strict'
import { once } from 'node:events'
import test from 'node:test'
import bcrypt from 'bcryptjs'
import type { Server } from 'node:http'
import type { Pool } from 'pg'
import session from 'express-session'
import { createApp } from './index.js'

interface MockState {
  users: Record<string, {
    id: string
    name: string
    email: string
    role: string
    status: 'active' | 'inactive'
  }>
  createdRequestValues: unknown[] | null
  reviewedRequestValues: unknown[] | null
  cancelledRequestValues: unknown[] | null
  accessRequestListValues: unknown[] | null
  auditEvents: Array<{
    id: string
    eventType: string
    actorId: string | null
    actorName: string
    targetRequestId: string | null
    targetType: string | null
    targetId: string | null
    occurredAt: Date
  }>
  auditWriteFails: boolean
  reviewRequestStatus: string
  requestOwnerId: string
  expireOnNextRun: boolean
  auditLogReadCalled: boolean
  readyCheckFails: boolean
  passwordHash: string
  accountExists: boolean
  roleExists: boolean
  actorRole: string
  roleAssignments: Record<string, string[]>
  validPermissionIds: string[]
  rolePermissionTransactions: Array<{
    query: string
    values: unknown[]
  }>
  permissionsChangeBeforeNextTransaction: {
    role: string
    permissionIds: string[]
  } | null
  committedUserWrites: Array<{
    query: string
    values: unknown[]
  }>
  committedPermissionAssignments: unknown[][]
  accessReviewSnapshotRows: Array<Record<string, unknown>>
}

function createMockPool(state: MockState): Pool {
  const pool = {
    async query(sql: string, values: unknown[] = []) {
      if (sql.trim() === 'SELECT 1') {
        if (state.readyCheckFails) throw new Error('Database unavailable.')
        return { rows: [{ '?column?': 1 }], rowCount: 1 }
      }

      if (sql.includes('SELECT locked_until') &&
          sql.includes('FROM login_attempt_counters')) {
        return { rows: [], rowCount: 0 }
      }

      if (sql.includes('INSERT INTO login_attempt_counters')) {
        return { rows: [], rowCount: 1 }
      }

      if (sql.includes('DELETE FROM login_attempt_counters')) {
        return { rows: [], rowCount: 1 }
      }

      if (sql.includes('SELECT EXISTS') && sql.includes('FROM auth_accounts')) {
        return { rows: [{ exists: state.accountExists }], rowCount: 1 }
      }

      if (sql.includes('FROM auth_accounts')) {
        return {
          rows: state.accountExists
            ? [
                {
                  id: 'user-authenticated',
                  status: 'active',
                  password_hash: state.passwordHash,
                },
              ]
            : [],
          rowCount: state.accountExists ? 1 : 0,
        }
      }

      if (sql.includes('FROM users') && sql.includes("status = 'active'")) {
        const user = state.users[String(values[0])]
        return {
          rows: user?.status === 'active' ? [user] : [],
          rowCount: user?.status === 'active' ? 1 : 0,
        }
      }

      if (sql.includes('FROM role_permissions')) {
        const roleName = String(values[0])
        return {
          rows: (state.roleAssignments[roleName] ?? []).map(
            (permission_id) => ({ permission_id }),
          ),
          rowCount: (state.roleAssignments[roleName] ?? []).length,
        }
      }

      if (sql.includes('SELECT name FROM roles WHERE name = $1')) {
        return {
          rows: state.roleExists ? [{ name: values[0] }] : [],
          rowCount: state.roleExists ? 1 : 0,
        }
      }

      if (sql.includes('SELECT id FROM permissions WHERE id = ANY')) {
        const requestedIds = values[0] as string[]
        const rows = requestedIds
          .filter((id) => state.validPermissionIds.includes(id))
          .map((id) => ({ id }))
        return { rows, rowCount: rows.length }
      }

      if (
        sql.includes('SELECT id FROM users') &&
        sql.includes('WHERE id = $1')
      ) {
        return { rows: [{ id: values[0] }], rowCount: 1 }
      }

      if (sql.includes('INSERT INTO access_requests')) {
        state.createdRequestValues = values
        return {
          rows: [
            {
              id: values[0],
              requester_id: values[1],
              entitlement_id: values[2],
              reason: values[3],
              requested_at: values[4],
              requested_duration_hours: values[5],
              status: 'pending',
            },
          ],
          rowCount: 1,
        }
      }

      if (sql.includes('WITH expired_requests AS')) {
        if (!state.expireOnNextRun) {
          return { rows: [], rowCount: 0 }
        }
        state.expireOnNextRun = false
        state.auditEvents.push({
          id: 'audit-expiration',
          eventType: 'request.expired',
          actorId: null,
          actorName: 'System',
          targetRequestId: 'request-expired',
          targetType: null,
          targetId: null,
          occurredAt: new Date('2026-10-01T15:00:00.000Z'),
        })
        return { rows: [{ target_request_id: 'request-expired' }], rowCount: 1 }
      }

      if (sql.includes('FROM audit_logs')) {
        state.auditLogReadCalled = true
        if (sql.includes('COUNT(*)')) {
          return {
            rows: [{ total: String(state.auditEvents.length) }],
            rowCount: 1,
          }
        }
        const eventType = values[0]
        const rows = state.auditEvents
          .filter((event) => eventType === null || event.eventType === eventType)
          .slice(Number(values[2]), Number(values[2]) + Number(values[1]))
          .map((event) => ({
            id: event.id,
            event_type: event.eventType,
            actor_id: event.actorId,
            actor_name: event.actorName,
            target_request_id: event.targetRequestId,
            target_type: event.targetType,
            target_id: event.targetId,
            reason: null,
            occurred_at: event.occurredAt,
          }))
        return { rows, rowCount: rows.length }
      }

      if (sql.includes("SET status = 'cancelled'")) {
        state.cancelledRequestValues = values
        return { rows: [], rowCount: 0 }
      }

      if (sql.includes('SELECT id, requester_id, status')) {
        return {
          rows: [
            {
              id: 'request-1',
              requester_id: 'requester-1',
              status: 'pending',
            },
          ],
          rowCount: 1,
        }
      }

      if (sql.includes('UPDATE access_requests')) {
        state.reviewedRequestValues = values
        return {
          rows: [
            {
              id: 'request-1',
              requester_id: 'requester-1',
              entitlement_id: 'application-admin',
              reason: 'Required for a short deployment window.',
              requested_at: new Date('2026-10-01T10:00:00.000Z'),
              requested_duration_hours: 4,
              status: values[0],
              reviewed_by: values[1],
              reviewed_at: new Date('2026-10-01T11:00:00.000Z'),
              expires_at: new Date('2026-10-01T15:00:00.000Z'),
              cancelled_at: null,
            },
          ],
          rowCount: 1,
        }
      }

      if (sql.includes('FROM access_requests')) {
        state.accessRequestListValues = values
        return { rows: [], rowCount: 0 }
      }

      throw new Error(`Unexpected test query: ${sql}`)
    },
    async connect() {
      const pendingAuditEvents: MockState['auditEvents'] = []
      let pendingRoleAssignments: Record<string, string[]> | null = null
      let pendingUsers: MockState['users'] | null = null
      let pendingUserWrites: MockState['committedUserWrites'] = []
      let pendingPermissionAssignments: unknown[][] = []
      return {
        async query(sql: string, values: unknown[] = []) {
          state.rolePermissionTransactions.push({ query: sql, values })

          if (sql.trim() === 'BEGIN') {
            if (state.permissionsChangeBeforeNextTransaction) {
              const { role, permissionIds } =
                state.permissionsChangeBeforeNextTransaction
              state.roleAssignments[role] = permissionIds
              state.permissionsChangeBeforeNextTransaction = null
            }
            pendingRoleAssignments = Object.fromEntries(
              Object.entries(state.roleAssignments).map(([role, ids]) => [
                role,
                [...ids],
              ]),
            )
            pendingUsers = Object.fromEntries(
              Object.entries(state.users).map(([id, user]) => [
                id,
                { ...user },
              ]),
            )
            pendingUserWrites = []
            pendingPermissionAssignments = []
            return { rows: [], rowCount: 0 }
          }
          if (sql.trim() === 'COMMIT') {
            state.auditEvents.push(...pendingAuditEvents)
            if (pendingRoleAssignments) {
              state.roleAssignments = pendingRoleAssignments
            }
            if (pendingUsers) {
              state.users = pendingUsers
            }
            state.committedUserWrites.push(...pendingUserWrites)
            state.committedPermissionAssignments.push(...pendingPermissionAssignments)
            return { rows: [], rowCount: 0 }
          }
          if (sql.trim() === 'ROLLBACK') {
            pendingAuditEvents.length = 0
            pendingRoleAssignments = null
            pendingUsers = null
            pendingUserWrites = []
            pendingPermissionAssignments = []
            return { rows: [], rowCount: 0 }
          }
          if (
            sql.includes('FROM users') &&
            sql.includes('FOR UPDATE') &&
            pendingUsers
          ) {
            const userIds = Array.isArray(values[0])
              ? values[0] as string[]
              : [String(values[0])]
            const rows = userIds
              .map((id) => pendingUsers![id])
              .filter((user) => user !== undefined)
              .map(({ id, role, status }) => ({ id, role, status }))
            return {
              rows,
              rowCount: rows.length,
            }
          }
          if (sql.includes('FROM roles') && sql.includes('FOR UPDATE')) {
            const roleNames = values[0] as string[]
            return {
              rows: roleNames
                .filter((name) => name === 'Administrator' || state.roleExists)
                .map((name) => ({ name })),
              rowCount: roleNames.length,
            }
          }
          if (
            sql.includes('DELETE FROM role_permissions') &&
            pendingRoleAssignments
          ) {
            pendingRoleAssignments[String(values[0])] = []
            return { rows: [], rowCount: 0 }
          }
          if (
            sql.includes('INSERT INTO role_permissions') &&
            pendingRoleAssignments
          ) {
            const roleName = String(values[0])
            pendingRoleAssignments[roleName] ??= []
            pendingRoleAssignments[roleName].push(String(values[1]))
            return { rows: [], rowCount: 1 }
          }
          if (sql.includes('INSERT INTO users') && pendingUsers) {
            const user = {
              id: String(values[0]),
              name: String(values[1]),
              email: String(values[2]),
              role: String(values[3]),
              status: String(values[4]) as 'active' | 'inactive',
            }
            pendingUsers[user.id] = user
            pendingUserWrites.push({ query: sql, values })
            return { rows: [user], rowCount: 1 }
          }
          if (
            sql.includes('UPDATE users') &&
            pendingUsers &&
            values.length === 5
          ) {
            const userId = String(values[4])
            const existing = pendingUsers[userId]
            if (!existing) return { rows: [], rowCount: 0 }
            const user = {
              ...existing,
              name: String(values[0]),
              email: String(values[1]),
              role: String(values[2]),
              status: String(values[3]) as 'active' | 'inactive',
            }
            pendingUsers[userId] = user
            pendingUserWrites.push({ query: sql, values })
            return { rows: [user], rowCount: 1 }
          }
          if (
            sql.includes('FROM role_permissions') &&
            pendingRoleAssignments
          ) {
            const roleName = String(values[0])
            const rows = pendingRoleAssignments[roleName] ?? []
            return {
              rows: rows.map((permission_id) => ({ permission_id })),
              rowCount: rows.length,
            }
          }
          if (
            sql.includes('FROM access_requests') &&
            sql.includes('FOR UPDATE')
          ) {
            return state.reviewRequestStatus === 'missing'
              ? { rows: [], rowCount: 0 }
              : {
                  rows: [{
                    id: values[0],
                    requester_id: state.requestOwnerId,
                    entitlement_id: 'application-admin',
                    reason: 'Required for a short deployment window.',
                    requested_at: new Date('2026-10-01T10:00:00.000Z'),
                    requested_duration_hours: 4,
                    status: state.reviewRequestStatus,
                    reviewed_by: null,
                    reviewed_at: null,
                    expires_at: null,
                    cancelled_at: null,
                  }],
                  rowCount: 1,
                }
          }
          if (sql.includes('INSERT INTO user_permission_assignments')) {
            pendingPermissionAssignments.push([...values])
            return { rows: [], rowCount: 1 }
          }
          if (sql.includes('INSERT INTO access_review_campaigns')) {
            return {
              rows: [{
                id: values[0],
                title: values[1],
                due_at: values[2],
                status: 'in_progress',
                created_by: values[3],
                creator_name: values[4],
                created_at: new Date('2026-10-20T06:00:00.000Z'),
                completed_at: null,
              }],
              rowCount: 1,
            }
          }
          if (sql.includes('FROM users u') && sql.includes('role_permissions')) {
            return {
              rows: state.accessReviewSnapshotRows,
              rowCount: state.accessReviewSnapshotRows.length,
            }
          }
          if (sql.includes("SET status = 'completed'")) {
            return {
              rows: [{ completed_at: new Date('2026-10-20T06:00:00.000Z') }],
              rowCount: 1,
            }
          }
          if (sql.includes('SELECT id FROM users WHERE id = $1')) {
            return { rows: [{ id: values[0] }], rowCount: 1 }
          }
          if (sql.includes('INSERT INTO access_requests')) {
            state.createdRequestValues = values
            return {
              rows: [
                {
                  id: values[0],
                  requester_id: values[1],
                  entitlement_id: values[2],
                  reason: values[3],
                  requested_at: values[4],
                  requested_duration_hours: values[5],
                  status: 'pending',
                },
              ],
              rowCount: 1,
            }
          }
          if (sql.includes('UPDATE access_requests')) {
            if (sql.includes("SET status = 'cancelled'")) {
              state.cancelledRequestValues = values
              if (values[1] !== state.requestOwnerId) {
                return { rows: [], rowCount: 0 }
              }
              return {
                rows: [
                  {
                    id: values[0],
                    requester_id: values[1],
                    entitlement_id: 'application-admin',
                    reason: 'Required for a short deployment window.',
                    requested_at: new Date('2026-10-01T10:00:00.000Z'),
                    requested_duration_hours: 4,
                    status: 'cancelled',
                    reviewed_by: null,
                    reviewed_at: null,
                    expires_at: null,
                    cancelled_at: new Date('2026-10-01T11:00:00.000Z'),
                  },
                ],
                rowCount: 1,
              }
            }
            state.reviewedRequestValues = values
            if (state.reviewRequestStatus !== 'pending') {
              return { rows: [], rowCount: 0 }
            }
            return {
              rows: [
                {
                  id: 'request-1',
                  requester_id: 'requester-1',
                  entitlement_id: 'application-admin',
                  reason: 'Required for a short deployment window.',
                  requested_at: new Date('2026-10-01T10:00:00.000Z'),
                  requested_duration_hours: 4,
                  status: values[0],
                  reviewed_by: values[1],
                  reviewed_at: new Date('2026-10-01T11:00:00.000Z'),
                  expires_at: new Date('2026-10-01T15:00:00.000Z'),
                  cancelled_at: null,
                },
              ],
              rowCount: 1,
            }
          }
          if (sql.includes('SELECT id FROM access_requests')) {
            return state.reviewRequestStatus === 'missing'
              ? { rows: [], rowCount: 0 }
              : { rows: [{ id: values[0] }], rowCount: 1 }
          }
          if (sql.includes('SELECT id, requester_id')) {
            return state.reviewRequestStatus === 'missing'
              ? { rows: [], rowCount: 0 }
              : {
                  rows: [{
                    id: values[0],
                    requester_id: state.requestOwnerId,
                  }],
                  rowCount: 1,
                }
          }
          if (sql.includes('INSERT INTO audit_logs')) {
            if (state.auditWriteFails) {
              throw new Error('Audit log write failed.')
            }
            pendingAuditEvents.push({
              id: String(values[0]),
              eventType: String(values[1]),
              actorId: values[2] as string | null,
              actorName: String(values[3]),
              targetRequestId: values[4] as string | null,
              targetType: values[5] as string | null,
              targetId: values[6] as string | null,
              occurredAt: new Date('2026-10-01T11:00:00.000Z'),
            })
            return { rows: [], rowCount: 1 }
          }
          return { rows: [], rowCount: 0 }
        },
        release() {},
      }
    },
    async end() {},
  }

  return pool as unknown as Pool
}

interface TestServer {
  baseUrl: string
  server: Server
  state: MockState
}

async function startTestServer(
  permissions: string[] = [
    'users.read',
    'access-requests.read',
    'access-requests.approve',
    'audit-logs.read',
  ],
): Promise<TestServer> {
  const passwordHash = await bcrypt.hash('correct horse battery', 4)
  const state: MockState = {
    users: {
      'user-authenticated': {
        id: 'user-authenticated',
        name: 'Amina Rahman',
        email: 'amina@example.com',
        role: 'Administrator',
        status: 'active',
      },
      'user-target': {
        id: 'user-target',
        name: 'Kareem Ali',
        email: 'kareem@example.com',
        role: 'Developer',
        status: 'active',
      },
    },
    createdRequestValues: null,
    reviewedRequestValues: null,
    cancelledRequestValues: null,
    accessRequestListValues: null,
    auditEvents: [],
    auditWriteFails: false,
    reviewRequestStatus: 'pending',
    requestOwnerId: 'user-target',
    expireOnNextRun: false,
    auditLogReadCalled: false,
    readyCheckFails: false,
    passwordHash,
    accountExists: true,
    roleExists: true,
    actorRole: 'Administrator',
    roleAssignments: {
      Administrator: [...permissions],
      Manager: [],
      Developer: [],
      Analyst: [],
      Viewer: [],
    },
    validPermissionIds: [
      'users.read',
      'users.delete',
      'roles.read',
      'roles.update',
      'access-requests.read',
      'access-requests.approve',
      'external-entitlements.application-admin',
    ],
    rolePermissionTransactions: [],
    permissionsChangeBeforeNextTransaction: null,
    committedUserWrites: [],
    committedPermissionAssignments: [],
    accessReviewSnapshotRows: [],
  }
  const app = createApp(createMockPool(state) as Pool, {
    sessionSecret: 'test-only-session-secret-with-over-32-characters',
    sessionStore: new session.MemoryStore(),
  })
  const server = app.listen(0)
  await once(server, 'listening')
  const address = server.address()
  if (!address || typeof address === 'string') {
    throw new Error('Test server did not bind to a TCP port.')
  }

  return {
    baseUrl: `http://127.0.0.1:${address.port}`,
    server,
    state,
  }
}

async function establishSession(baseUrl: string) {
  const initial = await fetch(`${baseUrl}/api/auth/me`)
  const initialCookie = initial.headers.get('set-cookie')?.split(';')[0]
  assert.ok(initialCookie)
  const initialBody = (await initial.json()) as { csrfToken: string }

  const loginResponse = await fetch(`${baseUrl}/api/auth/login`, {
    method: 'POST',
    headers: {
      cookie: initialCookie,
      'content-type': 'application/json',
      'x-csrf-token': initialBody.csrfToken,
    },
    body: JSON.stringify({
      email: 'amina@example.com',
      password: 'correct horse battery',
    }),
  })
  assert.equal(loginResponse.status, 200)
  const cookie = loginResponse.headers.get('set-cookie')?.split(';')[0]
  assert.ok(cookie)
  const body = (await loginResponse.json()) as {
    csrfToken: string
    user: { id: string }
  }
  return {
    cookie,
    csrfToken: body.csrfToken,
    user: body.user,
    initialCookie,
  }
}

test('rejects unauthenticated API access and restores authenticated sessions', async (context) => {
  const server = await startTestServer()
  context.after(() => server.server.close())

  const unauthorized = await fetch(`${server.baseUrl}/api/users`)
  assert.equal(unauthorized.status, 401)

  const sessionData = await establishSession(server.baseUrl)
  const staleAnonymousSession = await fetch(`${server.baseUrl}/api/users`, {
    headers: { cookie: sessionData.initialCookie },
  })
  assert.equal(staleAnonymousSession.status, 401)
  const restoredResponse = await fetch(`${server.baseUrl}/api/auth/me`, {
    headers: { cookie: sessionData.cookie },
  })
  assert.equal(restoredResponse.status, 200)
  const restored = (await restoredResponse.json()) as {
    user: { id: string }
  }
  assert.equal(restored.user.id, 'user-authenticated')
})

test('prevents an actor from creating a user with a role beyond their permissions', async (context) => {
  const server = await startTestServer(['users.create'])
  server.state.actorRole = 'Manager'
  server.state.users['user-authenticated'].role = 'Manager'
  server.state.roleAssignments.Manager = ['users.create']
  server.state.roleAssignments.Administrator = ['users.delete']
  context.after(() => server.server.close())
  const sessionData = await establishSession(server.baseUrl)

  const response = await fetch(`${server.baseUrl}/api/users`, {
    method: 'POST',
    headers: {
      cookie: sessionData.cookie,
      'content-type': 'application/json',
      'x-csrf-token': sessionData.csrfToken,
    },
    body: JSON.stringify({
      name: 'New Administrator',
      email: 'new.admin@example.com',
      role: 'Administrator',
      status: 'active',
    }),
  })

  assert.equal(response.status, 403)
  assert.deepEqual(server.state.users['user-authenticated'].role, 'Manager')
  assert.equal(
    Object.values(server.state.users).some(
      (user) => user.email === 'new.admin@example.com',
    ),
    false,
  )
  assert.deepEqual(server.state.committedUserWrites, [])
})

test('prevents an actor from promoting another user beyond their permissions', async (context) => {
  const server = await startTestServer(['users.update'])
  server.state.actorRole = 'Manager'
  server.state.users['user-authenticated'].role = 'Manager'
  server.state.roleAssignments.Manager = ['users.update']
  server.state.roleAssignments.Administrator = ['users.delete']
  context.after(() => server.server.close())
  const sessionData = await establishSession(server.baseUrl)

  const response = await fetch(`${server.baseUrl}/api/users/user-target`, {
    method: 'PUT',
    headers: {
      cookie: sessionData.cookie,
      'content-type': 'application/json',
      'x-csrf-token': sessionData.csrfToken,
    },
    body: JSON.stringify({
      name: 'Kareem Ali',
      email: 'kareem@example.com',
      role: 'Administrator',
      status: 'active',
    }),
  })

  assert.equal(response.status, 403)
  assert.equal(server.state.users['user-target'].role, 'Developer')
  assert.deepEqual(server.state.committedUserWrites, [])
})

test('prevents reactivating an inactive privileged account without its role permissions', async (context) => {
  const server = await startTestServer(['users.update'])
  server.state.actorRole = 'Manager'
  server.state.users['user-authenticated'].role = 'Manager'
  server.state.roleAssignments.Manager = ['users.update']
  server.state.roleAssignments.Administrator = ['users.delete']
  server.state.users['user-target'].role = 'Administrator'
  server.state.users['user-target'].status = 'inactive'
  context.after(() => server.server.close())
  const sessionData = await establishSession(server.baseUrl)

  const response = await fetch(`${server.baseUrl}/api/users/user-target`, {
    method: 'PUT',
    headers: {
      cookie: sessionData.cookie,
      'content-type': 'application/json',
      'x-csrf-token': sessionData.csrfToken,
    },
    body: JSON.stringify({
      name: 'Kareem Ali',
      email: 'kareem@example.com',
      role: 'Administrator',
      status: 'active',
    }),
  })

  assert.equal(response.status, 403)
  assert.equal(server.state.users['user-target'].role, 'Administrator')
  assert.equal(server.state.users['user-target'].status, 'inactive')
  assert.deepEqual(server.state.committedUserWrites, [])
})

test('prevents self-role promotion but allows a role within the actor permission boundary', async (context) => {
  const server = await startTestServer([
    'users.create',
    'users.update',
    'users.read',
  ])
  server.state.actorRole = 'Manager'
  server.state.users['user-authenticated'].role = 'Manager'
  server.state.roleAssignments.Manager = [
    'users.create',
    'users.update',
    'users.read',
  ]
  server.state.roleAssignments.Viewer = ['users.read']
  context.after(() => server.server.close())
  const sessionData = await establishSession(server.baseUrl)

  const selfPromotion = await fetch(
    `${server.baseUrl}/api/users/user-authenticated`,
    {
      method: 'PUT',
      headers: {
        cookie: sessionData.cookie,
        'content-type': 'application/json',
        'x-csrf-token': sessionData.csrfToken,
      },
      body: JSON.stringify({
        name: 'Amina Rahman',
        email: 'amina@example.com',
        role: 'Administrator',
        status: 'active',
      }),
    },
  )
  assert.equal(selfPromotion.status, 403)
  assert.equal(server.state.users['user-authenticated'].role, 'Manager')
  assert.deepEqual(server.state.committedUserWrites, [])

  const selfProfileUpdate = await fetch(
    `${server.baseUrl}/api/users/user-authenticated`,
    {
      method: 'PUT',
      headers: {
        cookie: sessionData.cookie,
        'content-type': 'application/json',
        'x-csrf-token': sessionData.csrfToken,
      },
      body: JSON.stringify({
        name: 'Amina Rahman',
        email: 'amina.updated@example.com',
        role: 'Manager',
        status: 'active',
      }),
    },
  )
  assert.equal(selfProfileUpdate.status, 200)
  assert.equal(server.state.users['user-authenticated'].role, 'Manager')
  assert.equal(server.state.committedUserWrites.length, 1)

  const createdUser = await fetch(`${server.baseUrl}/api/users`, {
    method: 'POST',
    headers: {
      cookie: sessionData.cookie,
      'content-type': 'application/json',
      'x-csrf-token': sessionData.csrfToken,
    },
    body: JSON.stringify({
      name: 'Viewer Account',
      email: 'viewer@example.com',
      role: 'Viewer',
      status: 'active',
    }),
  })
  assert.equal(createdUser.status, 201)

  const updatedUser = await fetch(`${server.baseUrl}/api/users/user-target`, {
    method: 'PUT',
    headers: {
      cookie: sessionData.cookie,
      'content-type': 'application/json',
      'x-csrf-token': sessionData.csrfToken,
    },
    body: JSON.stringify({
      name: 'Kareem Ali',
      email: 'kareem@example.com',
      role: 'Viewer',
      status: 'active',
    }),
  })
  assert.equal(updatedUser.status, 200)
  assert.equal(server.state.users['user-target'].role, 'Viewer')
  assert.equal(server.state.committedUserWrites.length, 3)
})

test('keeps SYSTEM_ADMIN assignment and edits on the out-of-band path', async (context) => {
  const server = await startTestServer([
    'users.read',
    'users.create',
    'users.update',
    'users.delete',
    'roles.update',
  ])
  server.state.users['user-target'].role = 'SYSTEM_ADMIN'
  context.after(() => server.server.close())
  const sessionData = await establishSession(server.baseUrl)
  const headers = {
    cookie: sessionData.cookie,
    'content-type': 'application/json',
    'x-csrf-token': sessionData.csrfToken,
  }

  const create = await fetch(`${server.baseUrl}/api/users`, {
    method: 'POST',
    headers,
    body: JSON.stringify({
      name: 'Unexpected administrator',
      email: 'unexpected@example.com',
      role: 'SYSTEM_ADMIN',
      status: 'active',
    }),
  })
  assert.equal(create.status, 400)

  const update = await fetch(`${server.baseUrl}/api/users/user-target`, {
    method: 'PUT',
    headers,
    body: JSON.stringify({
      name: 'Kareem Ali',
      email: 'kareem@example.com',
      role: 'Manager',
      status: 'active',
    }),
  })
  assert.equal(update.status, 403)

  const remove = await fetch(`${server.baseUrl}/api/users/user-target`, {
    method: 'DELETE',
    headers: {
      cookie: sessionData.cookie,
      'x-csrf-token': sessionData.csrfToken,
    },
  })
  assert.equal(remove.status, 403)

  const permissionEdit = await fetch(
    `${server.baseUrl}/api/roles/SYSTEM_ADMIN/permissions`,
    {
      method: 'PUT',
      headers,
      body: JSON.stringify({ permissionIds: [] }),
    },
  )
  assert.equal(permissionEdit.status, 400)
  assert.equal(server.state.users['user-target'].role, 'SYSTEM_ADMIN')
  assert.deepEqual(server.state.committedUserWrites, [])
  assert.equal(
    server.state.rolePermissionTransactions.some(({ query }) =>
      query.includes('DELETE FROM role_permissions') ||
      query.includes('INSERT INTO role_permissions'),
    ),
    false,
  )
})

test('requires authentication and users.update to request account access', async (context) => {
  const server = await startTestServer()
  context.after(() => server.server.close())
  const sessionData = await establishSession(server.baseUrl)

  const anonymous = await fetch(
    `${server.baseUrl}/api/users/user-authenticated/account-access-link`,
    { method: 'POST' },
  )
  assert.equal(anonymous.status, 401)

  const forbidden = await fetch(
    `${server.baseUrl}/api/users/user-authenticated/account-access-link`,
    {
      method: 'POST',
      headers: {
        cookie: sessionData.cookie,
        'x-csrf-token': sessionData.csrfToken,
      },
    },
  )
  assert.equal(forbidden.status, 403)
})

test('rejects account access requests that exceed the actor permission boundary', async (context) => {
  const server = await startTestServer(['users.update'])
  server.state.actorRole = 'Manager'
  server.state.users['user-authenticated'].role = 'Manager'
  server.state.roleAssignments.Manager = ['users.update']
  server.state.users['user-target'].role = 'Administrator'
  server.state.roleAssignments.Administrator = ['users.delete']
  context.after(() => server.server.close())
  const sessionData = await establishSession(server.baseUrl)

  const response = await fetch(
    `${server.baseUrl}/api/users/user-target/account-access-link`,
    {
      method: 'POST',
      headers: {
        cookie: sessionData.cookie,
        'x-csrf-token': sessionData.csrfToken,
      },
    },
  )

  assert.equal(response.status, 403)
  assert.deepEqual(await response.json(), { message: 'Permission denied.' })
  assert.equal(
    server.state.rolePermissionTransactions.some(({ query }) =>
      query.includes('INSERT INTO account_access_tokens'),
    ),
    false,
  )
  assert.equal(
    server.state.auditEvents[0]?.eventType,
    'account_access.authorization_denied',
  )
})

test('fails closed without creating or disclosing a token when delivery is unavailable', async (context) => {
  const server = await startTestServer(['users.update', 'users.delete'])
  server.state.actorRole = 'Manager'
  server.state.users['user-authenticated'].role = 'Manager'
  server.state.roleAssignments.Manager = ['users.update', 'users.delete']
  server.state.users['user-target'].role = 'Administrator'
  server.state.roleAssignments.Administrator = ['users.delete']
  context.after(() => server.server.close())
  const sessionData = await establishSession(server.baseUrl)

  const response = await fetch(
    `${server.baseUrl}/api/users/user-target/account-access-link`,
    {
      method: 'POST',
      headers: {
        cookie: sessionData.cookie,
        'x-csrf-token': sessionData.csrfToken,
      },
    },
  )
  const body: unknown = await response.json()

  assert.equal(response.status, 503)
  assert.deepEqual(body, {
    code: 'ACCOUNT_ACCESS_DELIVERY_UNAVAILABLE',
    message: 'Secure account access delivery is unavailable.',
  })
  assert.equal(JSON.stringify(body).includes('token'), false)
  assert.equal(JSON.stringify(body).includes('link'), false)
  assert.equal(
    server.state.rolePermissionTransactions.some(({ query }) =>
      query.includes('INSERT INTO account_access_tokens'),
    ),
    false,
  )
  assert.equal(
    server.state.auditEvents[0]?.eventType,
    'account_access.delivery_unavailable',
  )

  const queries = server.state.rolePermissionTransactions.map(({ query }) =>
    query.trim(),
  )
  const usersLock = queries.findIndex((query) =>
    query.includes('FROM users') && query.includes('FOR UPDATE'),
  )
  const rolesLock = queries.findIndex((query) =>
    query.includes('FROM roles') && query.includes('FOR UPDATE'),
  )
  const permissionReads = queries
    .map((query, index) => ({ query, index }))
    .filter(({ query }) => query.includes('FROM role_permissions'))
  assert.ok(usersLock >= 0)
  assert.ok(rolesLock > usersLock)
  assert.equal(permissionReads.length, 2)
  assert.ok(permissionReads.every(({ index }) => index > rolesLock))
})

test('reloads actor permissions inside the transaction before account access authorization', async (context) => {
  const server = await startTestServer(['users.update'])
  server.state.actorRole = 'Manager'
  server.state.users['user-authenticated'].role = 'Manager'
  server.state.roleAssignments.Manager = ['users.update']
  server.state.roleAssignments.Developer = []
  context.after(() => server.server.close())
  const sessionData = await establishSession(server.baseUrl)
  server.state.permissionsChangeBeforeNextTransaction = {
    role: 'Manager',
    permissionIds: [],
  }

  const response = await fetch(
    `${server.baseUrl}/api/users/user-target/account-access-link`,
    {
      method: 'POST',
      headers: {
        cookie: sessionData.cookie,
        'x-csrf-token': sessionData.csrfToken,
      },
    },
  )

  assert.equal(response.status, 403)
  assert.equal(
    server.state.rolePermissionTransactions.some(({ query }) =>
      query.includes('INSERT INTO account_access_tokens'),
    ),
    false,
  )
})

test('enforces access review permissions and derives campaign attribution from the session', async (context) => {
  const readOnlyServer = await startTestServer(['access-reviews.read'])
  context.after(() => readOnlyServer.server.close())
  const readOnlySession = await establishSession(readOnlyServer.baseUrl)
  const deniedCreate = await fetch(
    `${readOnlyServer.baseUrl}/api/access-reviews`,
    {
      method: 'POST',
      headers: {
        cookie: readOnlySession.cookie,
        'x-csrf-token': readOnlySession.csrfToken,
        'content-type': 'application/json',
      },
      body: JSON.stringify({ title: 'Unauthorized campaign' }),
    },
  )
  assert.equal(deniedCreate.status, 403)
  const deniedDecision = await fetch(
    `${readOnlyServer.baseUrl}/api/access-reviews/00000000-0000-4000-8000-000000000001/items/00000000-0000-4000-8000-000000000002/decision`,
    {
      method: 'POST',
      headers: {
        cookie: readOnlySession.cookie,
        'x-csrf-token': readOnlySession.csrfToken,
        'content-type': 'application/json',
      },
      body: JSON.stringify({ decision: 'retain' }),
    },
  )
  assert.equal(deniedDecision.status, 403)

  const createServer = await startTestServer(['access-reviews.create'])
  context.after(() => createServer.server.close())
  const creatorSession = await establishSession(createServer.baseUrl)
  const created = await fetch(`${createServer.baseUrl}/api/access-reviews`, {
    method: 'POST',
    headers: {
      cookie: creatorSession.cookie,
      'x-csrf-token': creatorSession.csrfToken,
      'content-type': 'application/json',
    },
    body: JSON.stringify({
      title: 'Quarterly access review',
      dueAt: null,
      actorId: 'forged-client-actor',
    }),
  })
  assert.equal(created.status, 201)
  const body = await created.json() as {
    campaign: { createdBy: string; creatorName: string }
  }
  assert.equal(body.campaign.createdBy, 'user-authenticated')
  assert.equal(body.campaign.creatorName, 'Amina Rahman')
  assert.equal(createServer.state.auditEvents[0]?.actorId, 'user-authenticated')
})

test('rejects weak or mismatched activation passwords before database use', async (context) => {
  const server = await startTestServer()
  context.after(() => server.server.close())

  const response = await fetch(
    `${server.baseUrl}/api/auth/complete-account-access`,
    {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        token: 'a'.repeat(43),
        password: 'short',
        passwordConfirmation: 'different',
      }),
    },
  )
  assert.equal(response.status, 400)
  assert.equal(
    (await response.json() as { code: string }).code,
    'ACCOUNT_ACCESS_PASSWORD_INVALID',
  )
})

test('uses the session user as the access-request requester, ignoring submitted IDs', async (context) => {
  const server = await startTestServer()
  context.after(() => server.server.close())
  const sessionData = await establishSession(server.baseUrl)

  const response = await fetch(`${server.baseUrl}/api/access-requests`, {
    method: 'POST',
    headers: {
      cookie: sessionData.cookie,
      'content-type': 'application/json',
      'x-csrf-token': sessionData.csrfToken,
    },
    body: JSON.stringify({
      requesterId: 'forged-user',
      entitlementId: 'application-admin',
      reason: 'Required for a short deployment window.',
      requestedDurationHours: 4,
    }),
  })

  assert.equal(response.status, 201)
  const data = (await response.json()) as {
    request: { requesterId: string }
  }
  assert.equal(data.request.requesterId, 'user-authenticated')
  assert.equal(server.state.createdRequestValues?.[1], 'user-authenticated')
})

test('rejects unknown entitlement IDs before writing an access request', async (context) => {
  const server = await startTestServer()
  context.after(() => server.server.close())
  const sessionData = await establishSession(server.baseUrl)

  const response = await fetch(`${server.baseUrl}/api/access-requests`, {
    method: 'POST',
    headers: {
      cookie: sessionData.cookie,
      'content-type': 'application/json',
      'x-csrf-token': sessionData.csrfToken,
    },
    body: JSON.stringify({
      entitlementId: 'unknown-entitlement',
      reason: 'Required for a short deployment window.',
      requestedDurationHours: 4,
    }),
  })

  assert.equal(response.status, 400)
  assert.equal(server.state.createdRequestValues, null)
})

test('uses the authenticated reviewer and requires the entitlement permission to approve', async (context) => {
  const server = await startTestServer([
    'users.read',
    'access-requests.read',
    'access-requests.approve',
    'audit-logs.read',
    'external-entitlements.application-admin',
  ])
  context.after(() => server.server.close())
  const sessionData = await establishSession(server.baseUrl)

  const response = await fetch(
    `${server.baseUrl}/api/access-requests/request-1/review`,
    {
      method: 'PATCH',
      headers: {
        cookie: sessionData.cookie,
        'content-type': 'application/json',
        'x-csrf-token': sessionData.csrfToken,
      },
      body: JSON.stringify({ decision: 'approve', reviewerId: 'forged-user' }),
    },
  )

  assert.equal(response.status, 200)
  const data = (await response.json()) as {
    request: { reviewedBy: string }
  }
  assert.equal(data.request.reviewedBy, 'user-authenticated')
  assert.equal(server.state.reviewedRequestValues?.[1], 'user-authenticated')
  assert.equal(server.state.committedPermissionAssignments.length, 1)
  assert.equal(
    server.state.committedPermissionAssignments[0][2],
    'external-entitlements.application-admin',
  )

  const deniedServer = await startTestServer()
  context.after(() => deniedServer.server.close())
  const deniedSession = await establishSession(deniedServer.baseUrl)
  const unauthorizedApproval = await fetch(
    `${deniedServer.baseUrl}/api/access-requests/request-1/review`,
    {
      method: 'PATCH',
      headers: {
        cookie: deniedSession.cookie,
        'content-type': 'application/json',
        'x-csrf-token': deniedSession.csrfToken,
      },
      body: JSON.stringify({ decision: 'approve' }),
    },
  )
  assert.equal(unauthorizedApproval.status, 403)
  assert.deepEqual(deniedServer.state.committedPermissionAssignments, [])
  assert.equal(
    deniedServer.state.rolePermissionTransactions.some(({ query }) =>
      query.includes('UPDATE access_requests'),
    ),
    false,
  )

  const viewer = await startTestServer([])
  context.after(() => viewer.server.close())
  const viewerSession = await establishSession(viewer.baseUrl)
  const denied = await fetch(`${viewer.baseUrl}/api/users`, {
    headers: { cookie: viewerSession.cookie },
  })
  assert.equal(denied.status, 403)
})

test('invalidates the session on logout', async (context) => {
  const server = await startTestServer()
  context.after(() => server.server.close())
  const sessionData = await establishSession(server.baseUrl)

  const logoutResponse = await fetch(`${server.baseUrl}/api/auth/logout`, {
    method: 'POST',
    headers: {
      cookie: sessionData.cookie,
      'x-csrf-token': sessionData.csrfToken,
    },
  })
  assert.equal(logoutResponse.status, 204)

  const afterLogout = await fetch(`${server.baseUrl}/api/users`, {
    headers: { cookie: sessionData.cookie },
  })
  assert.equal(afterLogout.status, 401)
})

test('requires a valid CSRF token for authenticated state-changing API requests', async (context) => {
  const server = await startTestServer()
  context.after(() => server.server.close())
  const sessionData = await establishSession(server.baseUrl)
  const requestBody = JSON.stringify({
    entitlementId: 'application-admin',
    reason: 'Required for a short deployment window.',
    requestedDurationHours: 4,
  })

  const missingToken = await fetch(
    `${server.baseUrl}/api/access-requests`,
    {
      method: 'POST',
      headers: {
        cookie: sessionData.cookie,
        'content-type': 'application/json',
      },
      body: requestBody,
    },
  )
  assert.equal(missingToken.status, 403)

  const invalidToken = await fetch(
    `${server.baseUrl}/api/access-requests`,
    {
      method: 'POST',
      headers: {
        cookie: sessionData.cookie,
        'content-type': 'application/json',
        'x-csrf-token': 'invalid-token',
      },
      body: requestBody,
    },
  )
  assert.equal(invalidToken.status, 403)
  assert.equal(server.state.createdRequestValues, null)
})

test('does not reveal account existence for invalid credentials and rejects invalid CSRF tokens', async (context) => {
  const server = await startTestServer()
  context.after(() => server.server.close())
  const anonymousResponse = await fetch(`${server.baseUrl}/api/auth/me`)
  const cookie = anonymousResponse.headers.get('set-cookie')?.split(';')[0]
  assert.ok(cookie)
  const anonymousBody = (await anonymousResponse.json()) as {
    csrfToken: string
  }

  const invalidCsrf = await fetch(`${server.baseUrl}/api/auth/login`, {
    method: 'POST',
    headers: {
      cookie,
      'content-type': 'application/json',
      'x-csrf-token': 'invalid-token',
    },
    body: JSON.stringify({
      email: 'amina@example.com',
      password: 'correct horse battery',
    }),
  })
  assert.equal(invalidCsrf.status, 403)

  const invalidCredentials = await fetch(`${server.baseUrl}/api/auth/login`, {
    method: 'POST',
    headers: {
      cookie,
      'content-type': 'application/json',
      'x-csrf-token': anonymousBody.csrfToken,
    },
    body: JSON.stringify({
      email: 'amina@example.com',
      password: 'incorrect password',
    }),
  })
  assert.equal(invalidCredentials.status, 401)
  assert.deepEqual(await invalidCredentials.json(), {
    message: 'Invalid email or password.',
  })

  server.state.accountExists = false
  const missingAccount = await fetch(`${server.baseUrl}/api/auth/login`, {
    method: 'POST',
    headers: {
      cookie,
      'content-type': 'application/json',
      'x-csrf-token': anonymousBody.csrfToken,
    },
    body: JSON.stringify({
      email: 'unknown@example.com',
      password: 'incorrect password',
    }),
  })
  assert.equal(missingAccount.status, 401)
  assert.deepEqual(await missingAccount.json(), {
    message: 'Invalid email or password.',
  })
})

test('rejects forged cancellation ownership using the authenticated identity', async (context) => {
  const server = await startTestServer()
  context.after(() => server.server.close())
  const sessionData = await establishSession(server.baseUrl)

  const response = await fetch(
    `${server.baseUrl}/api/access-requests/request-1/cancel`,
    {
      method: 'PATCH',
      headers: {
        cookie: sessionData.cookie,
        'content-type': 'application/json',
        'x-csrf-token': sessionData.csrfToken,
      },
      body: JSON.stringify({ requesterId: 'requester-1' }),
    },
  )

  assert.equal(response.status, 403)
  assert.deepEqual(server.state.cancelledRequestValues, [
    'request-1',
    'user-authenticated',
  ])
})

test('limits request listing to the signed-in requester without read permission', async (context) => {
  const server = await startTestServer([])
  context.after(() => server.server.close())
  const sessionData = await establishSession(server.baseUrl)

  const response = await fetch(`${server.baseUrl}/api/access-requests`, {
    headers: { cookie: sessionData.cookie },
  })

  assert.equal(response.status, 200)
  assert.deepEqual(server.state.accessRequestListValues, [
    'user-authenticated',
  ])
})

test('updates role permissions for authorized users using one validated transaction', async (context) => {
  const server = await startTestServer([
    'roles.update',
    'roles.read',
    'users.read',
  ])
  context.after(() => server.server.close())
  const sessionData = await establishSession(server.baseUrl)

  const response = await fetch(
    `${server.baseUrl}/api/roles/Manager/permissions`,
    {
      method: 'PUT',
      headers: {
        cookie: sessionData.cookie,
        'content-type': 'application/json',
        'x-csrf-token': sessionData.csrfToken,
      },
      body: JSON.stringify({
        permissionIds: ['roles.read', 'users.read'],
      }),
    },
  )

  assert.equal(response.status, 200)
  assert.deepEqual(await response.json(), {
    roleName: 'Manager',
    permissionIds: ['roles.read', 'users.read'],
  })
  assert.deepEqual(server.state.roleAssignments.Manager, [
    'roles.read',
    'users.read',
  ])
  assert.equal(
    server.state.rolePermissionTransactions.some(({ query }) =>
      query.includes('DELETE FROM role_permissions'),
    ),
    true,
  )
})

test('does not allow a role editor to grant a permission they do not have', async (context) => {
  const server = await startTestServer(['roles.update'])
  context.after(() => server.server.close())
  const sessionData = await establishSession(server.baseUrl)

  const response = await fetch(
    `${server.baseUrl}/api/roles/Administrator/permissions`,
    {
      method: 'PUT',
      headers: {
        cookie: sessionData.cookie,
        'content-type': 'application/json',
        'x-csrf-token': sessionData.csrfToken,
      },
      body: JSON.stringify({ permissionIds: ['users.delete'] }),
    },
  )

  assert.equal(response.status, 403)
  assert.deepEqual(await response.json(), {
    message: 'Cannot grant or remove permissions outside your authority.',
  })
  assert.deepEqual(server.state.roleAssignments.Administrator, [
    'roles.update',
  ])
  assert.equal(
    server.state.rolePermissionTransactions.some(({ query }) =>
      query.includes('DELETE FROM role_permissions'),
    ),
    false,
  )
})

test('does not allow a Manager to grant an unauthorized permission to Developer', async (context) => {
  const server = await startTestServer(['roles.update'])
  server.state.actorRole = 'Manager'
  server.state.roleAssignments.Manager = ['roles.update']
  server.state.roleAssignments.Developer = []
  context.after(() => server.server.close())
  const sessionData = await establishSession(server.baseUrl)

  const response = await fetch(
    `${server.baseUrl}/api/roles/Developer/permissions`,
    {
      method: 'PUT',
      headers: {
        cookie: sessionData.cookie,
        'content-type': 'application/json',
        'x-csrf-token': sessionData.csrfToken,
      },
      body: JSON.stringify({ permissionIds: ['users.delete'] }),
    },
  )

  assert.equal(response.status, 403)
  assert.deepEqual(server.state.roleAssignments.Developer, [])
  assert.deepEqual(
    server.state.rolePermissionTransactions.filter(({ query }) =>
      query.includes('DELETE FROM role_permissions') ||
      query.includes('INSERT INTO role_permissions'),
    ),
    [],
  )
})

test('does not allow self-elevation through the actor own role', async (context) => {
  const server = await startTestServer(['roles.update'])
  context.after(() => server.server.close())
  const sessionData = await establishSession(server.baseUrl)

  const response = await fetch(
    `${server.baseUrl}/api/roles/Administrator/permissions`,
    {
      method: 'PUT',
      headers: {
        cookie: sessionData.cookie,
        'content-type': 'application/json',
        'x-csrf-token': sessionData.csrfToken,
      },
      body: JSON.stringify({ permissionIds: ['roles.update', 'users.delete'] }),
    },
  )

  assert.equal(response.status, 403)
  assert.deepEqual(server.state.roleAssignments.Administrator, [
    'roles.update',
  ])
})

test('rejects removing an existing permission outside the actor boundary', async (context) => {
  const server = await startTestServer(['roles.update', 'users.read'])
  server.state.roleAssignments.Manager = ['users.delete', 'roles.read']
  context.after(() => server.server.close())
  const sessionData = await establishSession(server.baseUrl)

  const response = await fetch(
    `${server.baseUrl}/api/roles/Manager/permissions`,
    {
      method: 'PUT',
      headers: {
        cookie: sessionData.cookie,
        'content-type': 'application/json',
        'x-csrf-token': sessionData.csrfToken,
      },
      body: JSON.stringify({ permissionIds: ['users.delete', 'users.read'] }),
    },
  )

  assert.equal(response.status, 403)
  assert.deepEqual(server.state.roleAssignments.Manager, [
    'users.delete',
    'roles.read',
  ])
})

test('rejects unauthenticated and unauthorized role-permission updates', async (context) => {
  const unauthenticated = await startTestServer()
  context.after(() => unauthenticated.server.close())
  const unauthenticatedResponse = await fetch(
    `${unauthenticated.baseUrl}/api/roles/Administrator/permissions`,
    {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ permissionIds: ['roles.read'] }),
    },
  )
  assert.equal(unauthenticatedResponse.status, 401)

  const unauthorized = await startTestServer([])
  context.after(() => unauthorized.server.close())
  const sessionData = await establishSession(unauthorized.baseUrl)
  const forbiddenResponse = await fetch(
    `${unauthorized.baseUrl}/api/roles/Administrator/permissions`,
    {
      method: 'PUT',
      headers: {
        cookie: sessionData.cookie,
        'content-type': 'application/json',
        'x-csrf-token': sessionData.csrfToken,
      },
      body: JSON.stringify({ permissionIds: ['roles.read'] }),
    },
  )

  assert.equal(forbiddenResponse.status, 403)
  assert.deepEqual(unauthorized.state.rolePermissionTransactions, [])
})

test('rejects role-permission updates without a CSRF token', async (context) => {
  const server = await startTestServer(['roles.update', 'users.read'])
  context.after(() => server.server.close())
  const sessionData = await establishSession(server.baseUrl)

  const response = await fetch(
    `${server.baseUrl}/api/roles/Administrator/permissions`,
    {
      method: 'PUT',
      headers: {
        cookie: sessionData.cookie,
        'content-type': 'application/json',
      },
      body: JSON.stringify({ permissionIds: ['roles.update', 'users.read'] }),
    },
  )

  assert.equal(response.status, 403)
  assert.deepEqual(server.state.rolePermissionTransactions, [])
})

test('preserves role-permission validation responses and avoids writes for invalid data', async (context) => {
  const server = await startTestServer(['roles.update'])
  context.after(() => server.server.close())
  const sessionData = await establishSession(server.baseUrl)

  const invalidRole = await fetch(
    `${server.baseUrl}/api/roles/Unknown/permissions`,
    {
      method: 'PUT',
      headers: {
        cookie: sessionData.cookie,
        'content-type': 'application/json',
        'x-csrf-token': sessionData.csrfToken,
      },
      body: JSON.stringify({ permissionIds: ['roles.read'] }),
    },
  )
  assert.equal(invalidRole.status, 400)
  assert.deepEqual(await invalidRole.json(), { message: 'Invalid role.' })

  const duplicatePermissions = await fetch(
    `${server.baseUrl}/api/roles/Administrator/permissions`,
    {
      method: 'PUT',
      headers: {
        cookie: sessionData.cookie,
        'content-type': 'application/json',
        'x-csrf-token': sessionData.csrfToken,
      },
      body: JSON.stringify({ permissionIds: ['roles.read', 'roles.read'] }),
    },
  )
  assert.equal(duplicatePermissions.status, 400)
  assert.deepEqual(await duplicatePermissions.json(), {
    message: 'Duplicate permission IDs are not allowed.',
  })

  const invalidPermission = await fetch(
    `${server.baseUrl}/api/roles/Administrator/permissions`,
    {
      method: 'PUT',
      headers: {
        cookie: sessionData.cookie,
        'content-type': 'application/json',
        'x-csrf-token': sessionData.csrfToken,
      },
      body: JSON.stringify({ permissionIds: ['not-a-permission'] }),
    },
  )
  assert.equal(invalidPermission.status, 400)
  assert.deepEqual(await invalidPermission.json(), {
    message: 'One or more permission IDs are invalid.',
  })
  assert.deepEqual(server.state.rolePermissionTransactions, [])
})

test('keeps public API liveness health and removes the unused database health route', async (context) => {
  const server = await startTestServer()
  context.after(() => server.server.close())

  const apiHealth = await fetch(`${server.baseUrl}/api/health`)
  assert.equal(apiHealth.status, 200)
  const apiHealthBody = (await apiHealth.json()) as Record<string, unknown>
  assert.deepEqual(Object.keys(apiHealthBody).sort(), [
    'service',
    'status',
    'timestamp',
  ])

  const ready = await fetch(`${server.baseUrl}/api/health/ready`)
  assert.equal(ready.status, 200)
  assert.deepEqual(await ready.json(), { status: 'ready' })
  server.state.readyCheckFails = true
  const unavailable = await fetch(`${server.baseUrl}/api/health/ready`)
  assert.equal(unavailable.status, 503)
  assert.deepEqual(await unavailable.json(), { status: 'unavailable' })
  server.state.readyCheckFails = false

  const anonymousDbHealth = await fetch(`${server.baseUrl}/api/db-health`)
  assert.equal(anonymousDbHealth.status, 401)

  const sessionData = await establishSession(server.baseUrl)
  const authenticatedDbHealth = await fetch(
    `${server.baseUrl}/api/db-health`,
    { headers: { cookie: sessionData.cookie } },
  )
  assert.equal(authenticatedDbHealth.status, 404)
})

test('records request creation with the authenticated actor and ignores a submitted actor ID', async (context) => {
  const server = await startTestServer()
  context.after(() => server.server.close())
  const sessionData = await establishSession(server.baseUrl)

  const response = await fetch(`${server.baseUrl}/api/access-requests`, {
    method: 'POST',
    headers: {
      cookie: sessionData.cookie,
      'content-type': 'application/json',
      'x-csrf-token': sessionData.csrfToken,
    },
    body: JSON.stringify({
      actorId: 'forged-actor',
      entitlementId: 'application-admin',
      reason: 'Required for a short deployment window.',
      requestedDurationHours: 4,
    }),
  })

  assert.equal(response.status, 201)
  assert.equal(server.state.auditEvents.length, 1)
  assert.deepEqual(
    {
      eventType: server.state.auditEvents[0].eventType,
      actorId: server.state.auditEvents[0].actorId,
      actorName: server.state.auditEvents[0].actorName,
      targetRequestId: server.state.auditEvents[0].targetRequestId,
    },
    {
      eventType: 'request.created',
      actorId: 'user-authenticated',
      actorName: 'Amina Rahman',
      targetRequestId: server.state.createdRequestValues?.[0],
    },
  )
})

test('records approval and rejection only after successful pending-request transitions', async (context) => {
  const server = await startTestServer([
    'users.read',
    'access-requests.read',
    'access-requests.approve',
    'audit-logs.read',
    'external-entitlements.application-admin',
  ])
  context.after(() => server.server.close())
  const sessionData = await establishSession(server.baseUrl)

  for (const decision of ['approve', 'reject'] as const) {
    const response = await fetch(
      `${server.baseUrl}/api/access-requests/request-1/review`,
      {
        method: 'PATCH',
        headers: {
          cookie: sessionData.cookie,
          'content-type': 'application/json',
          'x-csrf-token': sessionData.csrfToken,
        },
        body: JSON.stringify({ decision }),
      },
    )
    assert.equal(response.status, 200)
    assert.equal(
      server.state.auditEvents.at(decision === 'approve' ? -2 : -1)?.eventType,
      decision === 'approve' ? 'request.approved' : 'request.rejected',
    )
    server.state.reviewRequestStatus = 'reviewed'
    const eventCount = server.state.auditEvents.length
    const repeated = await fetch(
      `${server.baseUrl}/api/access-requests/request-1/review`,
      {
        method: 'PATCH',
        headers: {
          cookie: sessionData.cookie,
          'content-type': 'application/json',
          'x-csrf-token': sessionData.csrfToken,
        },
        body: JSON.stringify({ decision }),
      },
    )
    assert.equal(repeated.status, 409)
    assert.equal(server.state.auditEvents.length, eventCount)
    server.state.reviewRequestStatus = 'pending'
  }
})

test('records cancellation only for a cancellation the requester can perform', async (context) => {
  const server = await startTestServer()
  context.after(() => server.server.close())
  server.state.requestOwnerId = 'user-authenticated'
  const sessionData = await establishSession(server.baseUrl)

  const response = await fetch(
    `${server.baseUrl}/api/access-requests/request-1/cancel`,
    {
      method: 'PATCH',
      headers: {
        cookie: sessionData.cookie,
        'content-type': 'application/json',
        'x-csrf-token': sessionData.csrfToken,
      },
    },
  )
  assert.equal(response.status, 200)
  assert.equal(server.state.auditEvents[0]?.eventType, 'request.cancelled')
  assert.equal(server.state.auditEvents[0]?.actorId, 'user-authenticated')
})

test('returns an error and rolls back request creation when its audit write fails', async (context) => {
  const server = await startTestServer()
  context.after(() => server.server.close())
  server.state.auditWriteFails = true
  const sessionData = await establishSession(server.baseUrl)

  const response = await fetch(`${server.baseUrl}/api/access-requests`, {
    method: 'POST',
    headers: {
      cookie: sessionData.cookie,
      'content-type': 'application/json',
      'x-csrf-token': sessionData.csrfToken,
    },
    body: JSON.stringify({
      entitlementId: 'application-admin',
      reason: 'Required for a short deployment window.',
      requestedDurationHours: 4,
    }),
  })

  assert.equal(response.status, 500)
  assert.deepEqual(server.state.auditEvents, [])
  assert.ok(
    server.state.rolePermissionTransactions.some(
      ({ query }) => query.trim() === 'ROLLBACK',
    ),
  )
  assert.equal(
    server.state.rolePermissionTransactions.some(
      ({ query }) => query.trim() === 'COMMIT',
    ),
    false,
  )
})

test('protects the audit-log API and returns stored event details for authorized users', async (context) => {
  const unauthorized = await startTestServer([])
  context.after(() => unauthorized.server.close())
  const unauthorizedSession = await establishSession(unauthorized.baseUrl)
  const denied = await fetch(`${unauthorized.baseUrl}/api/audit-logs`, {
    headers: { cookie: unauthorizedSession.cookie },
  })
  assert.equal(denied.status, 403)
  assert.equal(unauthorized.state.auditLogReadCalled, false)

  const authorized = await startTestServer(['audit-logs.read'])
  context.after(() => authorized.server.close())
  authorized.state.auditEvents.push({
    id: 'audit-1',
    eventType: 'request.created',
    actorId: 'user-authenticated',
    actorName: 'Amina Rahman',
    targetRequestId: 'request-1',
    targetType: null,
    targetId: null,
    occurredAt: new Date('2026-10-01T11:00:00.000Z'),
  })
  authorized.state.auditEvents.push({
    id: 'audit-2',
    eventType: 'request.rejected',
    actorId: 'user-authenticated',
    actorName: 'Amina Rahman',
    targetRequestId: 'request-2',
    targetType: null,
    targetId: null,
    occurredAt: new Date('2026-10-01T10:00:00.000Z'),
  })
  const authorizedSession = await establishSession(authorized.baseUrl)
  const response = await fetch(
    `${authorized.baseUrl}/api/audit-logs?page=1&eventType=request.created`,
    { headers: { cookie: authorizedSession.cookie } },
  )
  assert.equal(response.status, 200)
  const data = (await response.json()) as {
    entries: Array<{
      eventType: string
      actorId: string
      actorName: string
      targetRequestId: string
      occurredAt: string
    }>
  }
  assert.deepEqual(data.entries[0], {
    id: 'audit-1',
    eventType: 'request.created',
    actorId: 'user-authenticated',
    actorName: 'Amina Rahman',
    targetRequestId: 'request-1',
    targetType: 'access_request',
    targetId: 'request-1',
    reason: null,
    occurredAt: '2026-10-01T11:00:00.000Z',
  })
  assert.equal(data.entries.length, 1)
})

test('returns an error and rolls back approval when its audit write fails', async (context) => {
  const server = await startTestServer([
    'users.read',
    'access-requests.read',
    'access-requests.approve',
    'audit-logs.read',
    'external-entitlements.application-admin',
  ])
  context.after(() => server.server.close())
  server.state.auditWriteFails = true
  const sessionData = await establishSession(server.baseUrl)

  const response = await fetch(
    `${server.baseUrl}/api/access-requests/request-1/review`,
    {
      method: 'PATCH',
      headers: {
        cookie: sessionData.cookie,
        'content-type': 'application/json',
        'x-csrf-token': sessionData.csrfToken,
      },
      body: JSON.stringify({ decision: 'approve' }),
    },
  )

  assert.equal(response.status, 500)
  assert.deepEqual(server.state.auditEvents, [])
  assert.ok(
    server.state.rolePermissionTransactions.some(
      ({ query }) => query.trim() === 'ROLLBACK',
    ),
  )
  assert.equal(
    server.state.rolePermissionTransactions.some(
      ({ query }) => query.trim() === 'COMMIT',
    ),
    false,
  )
})

test('does not create repeated expiration events across scheduler runs', async () => {
  const { markExpiredAccessRequests } = await import('./index.js')
  let transitioned = true
  let expirationInsertCount = 0
  const database = {
    async query(sql: string) {
      assert.match(sql, /UPDATE access_requests/)
      assert.match(sql, /status = 'approved'/)
      assert.match(sql, /expires_at <= NOW\(\)/)
      assert.match(sql, /RETURNING id/)
      assert.match(sql, /INSERT INTO audit_logs/)
      if (!transitioned) {
        return { rows: [], rowCount: 0 }
      }
      transitioned = false
      expirationInsertCount += 1
      return { rows: [{ target_request_id: 'request-expired' }], rowCount: 1 }
    },
  }

  await markExpiredAccessRequests(database as unknown as import('pg').Pool)
  await markExpiredAccessRequests(database as unknown as import('pg').Pool)
  assert.equal(expirationInsertCount, 1)
})
