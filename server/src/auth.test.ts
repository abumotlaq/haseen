import assert from 'node:assert/strict'
import { once } from 'node:events'
import test from 'node:test'
import bcrypt from 'bcryptjs'
import type { Server } from 'node:http'
import type { Pool } from 'pg'
import session from 'express-session'
import { createApp } from './index.js'

interface MockState {
  permissions: string[]
  createdRequestValues: unknown[] | null
  reviewedRequestValues: unknown[] | null
  cancelledRequestValues: unknown[] | null
  accessRequestListValues: unknown[] | null
  auditEvents: Array<{
    id: string
    eventType: string
    actorId: string | null
    actorName: string
    targetRequestId: string
    occurredAt: Date
  }>
  auditWriteFails: boolean
  reviewRequestStatus: string
  requestOwnerId: string
  expireOnNextRun: boolean
  auditLogReadCalled: boolean
  passwordHash: string
  accountExists: boolean
  roleExists: boolean
  validPermissionIds: string[]
  rolePermissionTransactions: Array<{
    query: string
    values: unknown[]
  }>
  accessReviewSnapshotRows: Array<Record<string, unknown>>
}

function createMockPool(state: MockState): Pool {
  const pool = {
    async query(sql: string, values: unknown[] = []) {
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
        return {
          rows: [
            {
              id: 'user-authenticated',
              name: 'Amina Rahman',
              email: 'amina@example.com',
              role: 'Administrator',
              status: 'active',
            },
          ],
          rowCount: 1,
        }
      }

      if (sql.includes('FROM role_permissions')) {
        return {
          rows: state.permissions.map((permission_id) => ({ permission_id })),
          rowCount: state.permissions.length,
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
      return {
        async query(sql: string, values: unknown[] = []) {
          state.rolePermissionTransactions.push({ query: sql, values })

          if (sql.trim() === 'COMMIT') {
            state.auditEvents.push(...pendingAuditEvents)
            return { rows: [], rowCount: 0 }
          }
          if (sql.trim() === 'ROLLBACK') {
            pendingAuditEvents.length = 0
            return { rows: [], rowCount: 0 }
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
              targetRequestId: String(values[4]),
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
    permissions,
    createdRequestValues: null,
    reviewedRequestValues: null,
    cancelledRequestValues: null,
    accessRequestListValues: null,
    auditEvents: [],
    auditWriteFails: false,
    reviewRequestStatus: 'pending',
    requestOwnerId: 'requester-1',
    expireOnNextRun: false,
    auditLogReadCalled: false,
    passwordHash,
    accountExists: true,
    roleExists: true,
    validPermissionIds: [
      'users.read',
      'roles.read',
      'roles.update',
      'access-requests.read',
      'access-requests.approve',
    ],
    rolePermissionTransactions: [],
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

test('requires the existing users.update permission to generate account links', async (context) => {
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

test('uses the authenticated reviewer and enforces role permissions', async (context) => {
  const server = await startTestServer()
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
      body: JSON.stringify({
        permissionIds: ['roles.read', 'users.read'],
      }),
    },
  )

  assert.equal(response.status, 200)
  assert.deepEqual(await response.json(), {
    roleName: 'Administrator',
    permissionIds: ['roles.read', 'users.read'],
  })
  assert.deepEqual(
    server.state.rolePermissionTransactions.map(({ query }) =>
      query.trim().split(/\s+/).slice(0, 3).join(' '),
    ),
    [
      'BEGIN',
      'DELETE FROM role_permissions',
      'INSERT INTO role_permissions',
      'INSERT INTO role_permissions',
      'COMMIT',
    ],
  )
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
  const server = await startTestServer()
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
      server.state.auditEvents.at(-1)?.eventType,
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
    occurredAt: new Date('2026-10-01T11:00:00.000Z'),
  })
  authorized.state.auditEvents.push({
    id: 'audit-2',
    eventType: 'request.rejected',
    actorId: 'user-authenticated',
    actorName: 'Amina Rahman',
    targetRequestId: 'request-2',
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
    occurredAt: '2026-10-01T11:00:00.000Z',
  })
  assert.equal(data.entries.length, 1)
})

test('returns an error and rolls back approval when its audit write fails', async (context) => {
  const server = await startTestServer()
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
