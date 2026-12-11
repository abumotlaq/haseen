import assert from 'node:assert/strict'
import test from 'node:test'
import type { Pool } from 'pg'
import {
  createAccessReviewCampaign,
  recordAccessReviewDecision,
  remediateAccessReviewDecision,
} from './accessReviews.js'
import type { AccessReviewDecision } from './accessReviews.js'

const now = new Date('2026-10-20T06:00:00.000Z')

interface FakeCampaign {
  id: string
  status: 'in_progress' | 'completed'
}

interface FakeItem {
  id: string
  campaignId: string
  decision: AccessReviewDecision | null
  fields: Record<string, unknown>
}

interface FakeUser {
  id: string
  role: string
  status: 'active' | 'inactive'
}

interface FakeAssignment {
  id: string
  userId: string
  permissionId: string
  revoked: boolean
}

interface FakeState {
  campaign: FakeCampaign | null
  items: FakeItem[]
  snapshots: Array<Record<string, unknown>>
  users: FakeUser[]
  roleAssignments: Record<string, string[]>
  directAssignments: FakeAssignment[]
  auditEvents: Array<{ type: string; actorId: string | null; targetId: string | null }>
  lastSnapshotQuery: string
  auditWriteFails: boolean
  connectionCount: number
}

function makePool(state: FakeState): Pool {
  let transactionQueue = Promise.resolve()
  const pool = {
    async query() {
      throw new Error('Unexpected pool-level query.')
    },
    async connect() {
      state.connectionCount += 1
      let releaseLock: (() => void) | null = null
      let originalCampaign = state.campaign
        ? { ...state.campaign }
        : null
      let originalItems = state.items.map((item) => ({
        ...item,
        fields: { ...item.fields },
      }))
      let originalRoleAssignments = Object.fromEntries(
        Object.entries(state.roleAssignments).map(([role, permissions]) => [
          role,
          [...permissions],
        ]),
      )
      let originalDirectAssignments = state.directAssignments.map(
        (assignment) => ({ ...assignment }),
      )
      const pendingAuditEvents: FakeState['auditEvents'] = []
      return {
        async query(sql: string, values: unknown[] = []) {
          const query = sql.trim()
          if (query === 'BEGIN') {
            originalCampaign = state.campaign ? { ...state.campaign } : null
            originalItems = state.items.map((item) => ({
              ...item,
              fields: { ...item.fields },
            }))
            originalRoleAssignments = Object.fromEntries(
              Object.entries(state.roleAssignments).map(([role, permissions]) => [
                role,
                [...permissions],
              ]),
            )
            originalDirectAssignments = state.directAssignments.map(
              (assignment) => ({ ...assignment }),
            )
            return { rows: [], rowCount: 0 }
          }
          if (query === 'COMMIT') {
            state.auditEvents.push(...pendingAuditEvents)
            return { rows: [], rowCount: 0 }
          }
          if (query === 'ROLLBACK') {
            pendingAuditEvents.length = 0
            state.campaign = originalCampaign
            state.items = originalItems
            state.roleAssignments = originalRoleAssignments
            state.directAssignments = originalDirectAssignments
            return { rows: [], rowCount: 0 }
          }
          if (query.includes('INSERT INTO access_review_campaigns')) {
            const [id] = values
            state.campaign = { id: String(id), status: 'in_progress' }
            return {
              rows: [{
                id,
                title: values[1],
                due_at: values[2],
                status: 'in_progress',
                created_by: values[3],
                creator_name: values[4],
                created_at: now,
                completed_at: null,
              }],
              rowCount: 1,
            }
          }
          if (query.includes('FROM users u') && query.includes('role_permissions')) {
            state.lastSnapshotQuery = query
            const seen = new Set<string>()
            const rows = state.snapshots.filter((row) => {
              if (row.status !== 'active') return false
              const key = `${String(row.user_id)}:${String(row.permission_id)}`
              if (seen.has(key)) return false
              seen.add(key)
              return true
            })
            return { rows, rowCount: rows.length }
          }
          if (query.includes('INSERT INTO access_review_items')) {
            state.items.push({
              id: String(values[0]),
              campaignId: String(values[1]),
              decision: null,
              fields: {
                target_user_id: values[2],
                target_user_name: values[3],
                target_user_email: values[4],
                role_name: values[5],
                permission_id: values[6],
                permission_name: values[7],
                permission_description: values[8],
                permission_resource: values[9],
                permission_action: values[10],
                permission_source: values[11],
                reason: null,
                reviewer_id: null,
                reviewer_name: null,
                decided_at: null,
                remediation_status: null,
                remediation_completed_at: null,
              },
            })
            return { rows: [], rowCount: 1 }
          }
          if (query.includes('SET status = \'completed\'')) {
            if (state.campaign) state.campaign.status = 'completed'
            return { rows: [{ completed_at: now }], rowCount: 1 }
          }
          if (query.includes('FROM access_review_campaigns') && query.includes('FOR UPDATE')) {
            const previous = transactionQueue
            let unlock: () => void = () => undefined
            transactionQueue = new Promise<void>((resolve) => {
              unlock = resolve
            })
            releaseLock = unlock
            await previous
            return {
              rows: state.campaign
                ? [{ status: state.campaign.status }]
                : [],
              rowCount: state.campaign ? 1 : 0,
            }
          }
          if (query.includes('FROM access_review_items') && query.includes('FOR UPDATE')) {
            const item = state.items.find(
              (candidate) =>
                candidate.id === values[0] && candidate.campaignId === values[1],
            )
            return {
              rows: item
                ? [{
                    id: item.id,
                    decision: item.decision,
                    ...item.fields,
                  }]
                : [],
              rowCount: item ? 1 : 0,
            }
          }
          if (query.includes('FROM users') && query.includes('FOR UPDATE')) {
            const userIds = values[0] as string[]
            const rows = state.users.filter((user) => userIds.includes(user.id))
            return { rows, rowCount: rows.length }
          }
          if (query.includes('FROM roles') && query.includes('FOR UPDATE')) {
            const roleNames = values[0] as string[]
            const rows = roleNames
              .filter((roleName) => Object.hasOwn(state.roleAssignments, roleName))
              .map((name) => ({ name }))
            return { rows, rowCount: rows.length }
          }
          if (query.includes('DELETE FROM role_permissions')) {
            const roleName = String(values[0])
            state.roleAssignments[roleName] =
              (state.roleAssignments[roleName] ?? []).filter(
                (permission) => permission !== String(values[1]),
              )
            return { rows: [], rowCount: 1 }
          }
          if (query.includes('FROM role_permissions') && query.includes('UNION')) {
            const rolePermissions = state.roleAssignments[String(values[0])] ?? []
            const directPermissions = state.directAssignments
              .filter((assignment) =>
                assignment.userId === values[1] && !assignment.revoked,
              )
              .map((assignment) => assignment.permissionId)
            const rows = [...new Set([...rolePermissions, ...directPermissions])]
              .map((permission_id) => ({ permission_id }))
            return { rows, rowCount: rows.length }
          }
          if (
            query.includes('FROM role_permissions') &&
            query.includes('permission_id = $2')
          ) {
            const rolePermissions = state.roleAssignments[String(values[0])] ?? []
            const rows = rolePermissions.includes(String(values[1]))
              ? [{ permission_id: String(values[1]) }]
              : []
            return { rows, rowCount: rows.length }
          }
          if (query.includes('FROM role_permissions')) {
            const rolePermissions = state.roleAssignments[String(values[0])] ?? []
            const rows = rolePermissions.map((permission_id) => ({ permission_id }))
            return { rows, rowCount: rows.length }
          }
          if (
            query.includes('FROM user_permission_assignments') &&
            query.includes('FOR UPDATE')
          ) {
            const rows = state.directAssignments
              .filter((assignment) =>
                assignment.userId === values[0] &&
                assignment.permissionId === values[1] &&
                !assignment.revoked,
              )
              .map((assignment) => ({ id: assignment.id }))
            return { rows, rowCount: rows.length }
          }
          if (query.includes('SELECT COUNT(*)::text AS count')) {
            const roleName = String(values[0])
            const count = state.users.filter(
              (user) => user.role === roleName && user.status === 'active',
            ).length
            return { rows: [{ count: String(count) }], rowCount: 1 }
          }
          if (
            query.includes('UPDATE user_permission_assignments') &&
            query.includes('RETURNING id')
          ) {
            const revoked = state.directAssignments
              .filter((assignment) =>
                assignment.userId === values[0] &&
                assignment.permissionId === values[1] &&
                !assignment.revoked,
              )
            revoked.forEach((assignment) => {
              assignment.revoked = true
            })
            return {
              rows: revoked.map(({ id }) => ({ id })),
              rowCount: revoked.length,
            }
          }
          if (
            query.includes('UPDATE access_review_items') &&
            query.includes("SET remediation_status = 'completed'")
          ) {
            const item = state.items.find(
              (candidate) =>
                candidate.id === values[0] && candidate.campaignId === values[1],
            )
            if (!item || item.fields.remediation_status !== 'required') {
              return { rows: [], rowCount: 0 }
            }
            item.fields.remediation_status = 'completed'
            item.fields.remediation_completed_at = now
            return {
              rows: [{ id: item.id, ...item.fields }],
              rowCount: 1,
            }
          }
          if (query.includes('UPDATE access_review_items')) {
            const item = state.items.find(
              (candidate) =>
                candidate.id === values[0] && candidate.campaignId === values[1],
            )
            if (!item || item.decision !== null) {
              return { rows: [], rowCount: 0 }
            }
            item.decision = values[2] as AccessReviewDecision
            Object.assign(item.fields, {
              decision: values[2],
              reason: values[3],
              reviewer_id: values[4],
              reviewer_name: values[5],
              decided_at: now,
              remediation_status: values[6],
            })
            return {
              rows: [{
                id: item.id,
                target_user_id: item.fields.target_user_id,
                target_user_name: item.fields.target_user_name,
                target_user_email: item.fields.target_user_email,
                role_name: item.fields.role_name,
                permission_id: item.fields.permission_id,
                permission_name: item.fields.permission_name,
                permission_description: item.fields.permission_description,
                permission_resource: item.fields.permission_resource,
                permission_action: item.fields.permission_action,
                ...item.fields,
              }],
              rowCount: 1,
            }
          }
          if (query.includes('SELECT EXISTS')) {
            return {
              rows: [{
                pending: state.items.some(
                  (item) => item.campaignId === values[0] && item.decision === null,
                ),
              }],
              rowCount: 1,
            }
          }
          if (query.includes('INSERT INTO audit_logs')) {
            if (state.auditWriteFails) {
              throw new Error('Audit log write failed.')
            }
            pendingAuditEvents.push({
              type: String(values[1]),
              actorId: values[2] as string | null,
              targetId: values[6] as string | null,
            })
            return { rows: [], rowCount: 1 }
          }
          throw new Error(`Unexpected transaction query: ${query}`)
        },
        release() {
          releaseLock?.()
        },
      }
    },
  }
  return pool as unknown as Pool
}

function blankState(overrides: Partial<FakeState> = {}): FakeState {
  return {
    campaign: { id: 'campaign-1', status: 'in_progress' },
    items: [],
    snapshots: [],
    users: [],
    roleAssignments: {},
    directAssignments: [],
    auditEvents: [],
    lastSnapshotQuery: '',
    auditWriteFails: false,
    connectionCount: 0,
    ...overrides,
  }
}

function snapshot(userId: string, permissionId: string) {
  return {
    status: 'active',
    user_id: userId,
    user_name: `${userId} name`,
    user_email: `${userId}@example.com`,
    role_name: 'Analyst',
    permission_id: permissionId,
    permission_name: `${permissionId} label`,
    permission_description: 'Snapshot description',
    permission_resource: 'users',
    permission_action: 'read',
    permission_source: 'role',
  }
}

function reviewItem(id: string, campaignId = 'campaign-1'): FakeItem {
  return {
    id,
    campaignId,
    decision: null,
    fields: {
      target_user_id: 'user-1',
      target_user_name: 'Amina',
      target_user_email: 'amina@example.com',
      role_name: 'Analyst',
      permission_id: 'users.read',
      permission_name: 'View users',
      permission_description: 'Snapshot description',
      permission_resource: 'users',
      permission_action: 'read',
      permission_source: 'role',
    },
  }
}

function recommendedItem(id: string): FakeItem {
  const item = reviewItem(id)
  item.decision = 'revoke_recommended'
  Object.assign(item.fields, {
    decision: 'revoke_recommended',
    remediation_status: 'required',
    remediation_completed_at: null,
  })
  return item
}

const actor = { id: 'reviewer-1', name: 'Authorized Reviewer' }

test('snapshots only active users, expands role permissions, and prevents duplicate items', async () => {
  const state = blankState({
    campaign: null,
    snapshots: [
      snapshot('active-user', 'users.read'),
      snapshot('active-user', 'roles.read'),
      snapshot('another-active-user', 'users.read'),
      { ...snapshot('inactive-user', 'users.read'), status: 'inactive' },
      snapshot('active-user', 'users.read'),
    ],
  })
  const campaign = await createAccessReviewCampaign(makePool(state), {
    title: 'Quarterly certification',
    dueAt: '2026-11-01',
    actor,
  })

  assert.equal(campaign.totalItems, 3)
  assert.equal(campaign.status, 'in_progress')
  assert.match(state.lastSnapshotQuery, /WITH effective_sources AS/)
  assert.match(state.lastSnapshotQuery, /WHERE u\.status = 'active'/)
  assert.match(state.lastSnapshotQuery, /INNER JOIN role_permissions/)
  assert.match(state.lastSnapshotQuery, /INNER JOIN user_permission_assignments/)
  assert.deepEqual(
    state.items.map((item) => item.fields.permission_id),
    ['users.read', 'roles.read', 'users.read'],
  )
  assert.equal(state.auditEvents[0]?.type, 'access_review.campaign_created')
  assert.equal(state.auditEvents[0]?.actorId, actor.id)
})

test('marks an empty campaign completed and captures the authenticated creator', async () => {
  const state = blankState({ campaign: null })
  const campaign = await createAccessReviewCampaign(makePool(state), {
    title: 'Empty review',
    dueAt: null,
    actor,
  })

  assert.equal(campaign.status, 'completed')
  assert.equal(campaign.completedAt, now.toISOString())
  assert.equal(campaign.createdBy, actor.id)
  assert.equal(campaign.creatorName, actor.name)
})

test('records retain and revocation decisions with reviewer and audit attribution', async () => {
  const state = blankState({
    items: [reviewItem('retain-item'), reviewItem('revoke-item')],
  })
  const pool = makePool(state)
  const retained = await recordAccessReviewDecision(pool, {
    campaignId: 'campaign-1',
    itemId: 'retain-item',
    decision: 'retain',
    reason: null,
    actor,
  })
  const recommended = await recordAccessReviewDecision(pool, {
    campaignId: 'campaign-1',
    itemId: 'revoke-item',
    decision: 'revoke_recommended',
    reason: 'The access is no longer required.',
    actor,
  })

  assert.equal(retained.kind, 'recorded')
  if (retained.kind === 'recorded') {
    assert.equal(retained.item.reviewerId, actor.id)
    assert.equal(retained.item.reviewerName, actor.name)
    assert.equal(retained.item.remediationStatus, 'not_required')
  }
  assert.equal(recommended.kind, 'recorded')
  if (recommended.kind === 'recorded') {
    assert.equal(recommended.item.remediationStatus, 'required')
    assert.equal(recommended.item.reason, 'The access is no longer required.')
  }
  assert.deepEqual(
    state.auditEvents.map((event) => [event.type, event.actorId]),
    [
      ['access_review.access_retained', actor.id],
      ['access_review.revocation_recommended', actor.id],
    ],
  )
})

test('revokes a direct permission assignment and completes remediation transactionally', async () => {
  const state = blankState({
    items: [recommendedItem('item-1')],
    users: [
      { id: actor.id, role: 'Reviewer', status: 'active' },
      { id: 'user-1', role: 'Analyst', status: 'active' },
    ],
    roleAssignments: {
      Reviewer: ['access-reviews.approve', 'users.read'],
      Analyst: [],
    },
    directAssignments: [{
      id: 'assignment-1',
      userId: 'user-1',
      permissionId: 'users.read',
      revoked: false,
    }],
  })

  const result = await remediateAccessReviewDecision(makePool(state), {
    campaignId: 'campaign-1',
    itemId: 'item-1',
    actor,
    confirmRoleRemoval: false,
  })

  assert.equal(result.kind, 'completed')
  assert.equal(state.directAssignments[0].revoked, true)
  assert.equal(state.items[0].fields.remediation_status, 'completed')
  assert.deepEqual(
    state.auditEvents.map(({ type, targetId }) => [type, targetId]),
    [
      ['permission.assignment_revoked', 'assignment-1'],
      ['access_review.remediation_completed', 'item-1'],
    ],
  )
})

test('requires role-wide confirmation and roles.update before removing a role permission', async () => {
  const state = blankState({
    items: [recommendedItem('item-1')],
    users: [
      { id: actor.id, role: 'Reviewer', status: 'active' },
      { id: 'user-1', role: 'Analyst', status: 'active' },
      { id: 'user-2', role: 'Analyst', status: 'active' },
    ],
    roleAssignments: {
      Reviewer: ['access-reviews.approve', 'users.read'],
      Analyst: ['users.read'],
    },
  })

  const denied = await remediateAccessReviewDecision(makePool(state), {
    campaignId: 'campaign-1',
    itemId: 'item-1',
    actor,
    confirmRoleRemoval: true,
  })
  assert.deepEqual(denied, { kind: 'forbidden' })
  assert.deepEqual(state.roleAssignments.Analyst, ['users.read'])

  state.roleAssignments.Reviewer.push('roles.update')
  const confirmation = await remediateAccessReviewDecision(makePool(state), {
    campaignId: 'campaign-1',
    itemId: 'item-1',
    actor,
    confirmRoleRemoval: false,
  })
  assert.deepEqual(confirmation, {
    kind: 'confirmation_required',
    affectedUserCount: 2,
  })
  assert.deepEqual(state.roleAssignments.Analyst, ['users.read'])

  const completed = await remediateAccessReviewDecision(makePool(state), {
    campaignId: 'campaign-1',
    itemId: 'item-1',
    actor,
    confirmRoleRemoval: true,
  })
  assert.equal(completed.kind, 'completed')
  assert.deepEqual(state.roleAssignments.Analyst, [])
  assert.equal(state.items[0].fields.remediation_status, 'completed')
})

test('rolls back a direct assignment revocation when its audit write fails', async () => {
  const state = blankState({
    items: [recommendedItem('item-1')],
    users: [
      { id: actor.id, role: 'Reviewer', status: 'active' },
      { id: 'user-1', role: 'Analyst', status: 'active' },
    ],
    roleAssignments: {
      Reviewer: ['access-reviews.approve', 'users.read'],
      Analyst: [],
    },
    directAssignments: [{
      id: 'assignment-1',
      userId: 'user-1',
      permissionId: 'users.read',
      revoked: false,
    }],
    auditWriteFails: true,
  })

  await assert.rejects(
    remediateAccessReviewDecision(makePool(state), {
      campaignId: 'campaign-1',
      itemId: 'item-1',
      actor,
      confirmRoleRemoval: false,
    }),
    /Audit log write failed/,
  )
  assert.equal(state.directAssignments[0].revoked, false)
  assert.equal(state.items[0].fields.remediation_status, 'required')
  assert.deepEqual(state.auditEvents, [])
})

test('rejects an empty revocation reason without opening a transaction', async () => {
  const state = blankState()
  const result = await recordAccessReviewDecision(makePool(state), {
    campaignId: 'campaign-1',
    itemId: 'item-1',
    decision: 'revoke_recommended',
    reason: '  ',
    actor,
  })

  assert.deepEqual(result, { kind: 'invalid_reason' })
  assert.equal(state.auditEvents.length, 0)
  assert.equal(state.connectionCount, 0)
})

test('rejects a revocation reason that is too short to be meaningful', async () => {
  const state = blankState()
  const result = await recordAccessReviewDecision(makePool(state), {
    campaignId: 'campaign-1',
    itemId: 'item-1',
    decision: 'revoke_recommended',
    reason: 'short',
    actor,
  })
  assert.deepEqual(result, { kind: 'invalid_reason' })
  assert.equal(state.auditEvents.length, 0)
  assert.equal(state.connectionCount, 0)
})

test('fails the decision transaction if its audit event cannot be written', async () => {
  const state = blankState({
    items: [reviewItem('item-1')],
    auditWriteFails: true,
  })
  await assert.rejects(
    recordAccessReviewDecision(makePool(state), {
      campaignId: 'campaign-1',
      itemId: 'item-1',
      decision: 'retain',
      reason: null,
      actor,
    }),
    /Audit log write failed/,
  )
  assert.equal(state.auditEvents.length, 0)
  assert.equal(state.items[0]?.decision, null)
})

test('does not overwrite a completed decision', async () => {
  const item = reviewItem('item-1')
  item.decision = 'retain'
  const state = blankState({ items: [item] })
  const result = await recordAccessReviewDecision(makePool(state), {
    campaignId: 'campaign-1',
    itemId: 'item-1',
    decision: 'revoke_recommended',
    reason: 'Changed my mind.',
    actor,
  })
  assert.deepEqual(result, { kind: 'already_decided' })
  assert.equal(item.decision, 'retain')
  assert.equal(state.auditEvents.length, 0)
})

test('completes only after the final pending item is decided', async () => {
  const state = blankState({
    items: [reviewItem('item-1'), reviewItem('item-2')],
  })
  const pool = makePool(state)
  const first = await recordAccessReviewDecision(pool, {
    campaignId: 'campaign-1',
    itemId: 'item-1',
    decision: 'retain',
    reason: null,
    actor,
  })
  assert.equal(first.kind, 'recorded')
  if (first.kind === 'recorded') assert.equal(first.campaignCompleted, false)
  assert.equal(state.campaign?.status, 'in_progress')

  const last = await recordAccessReviewDecision(pool, {
    campaignId: 'campaign-1',
    itemId: 'item-2',
    decision: 'retain',
    reason: null,
    actor,
  })
  assert.equal(last.kind, 'recorded')
  if (last.kind === 'recorded') assert.equal(last.campaignCompleted, true)
  assert.equal(state.campaign?.status, 'completed')
})

test('serializes concurrent decisions so only one decision and audit event commit', async () => {
  const state = blankState({
    items: [reviewItem('item-1'), reviewItem('item-2')],
  })
  const pool = makePool(state)
  const results = await Promise.all([
    recordAccessReviewDecision(pool, {
      campaignId: 'campaign-1',
      itemId: 'item-1',
      decision: 'retain',
      reason: null,
      actor,
    }),
    recordAccessReviewDecision(pool, {
      campaignId: 'campaign-1',
      itemId: 'item-1',
      decision: 'revoke_recommended',
      reason: 'No longer required.',
      actor: { id: 'reviewer-2', name: 'Another reviewer' },
    }),
  ])
  assert.deepEqual(
    results.map((result) => result.kind).sort(),
    ['already_decided', 'recorded'],
  )
  assert.equal(state.auditEvents.length, 1)
})
