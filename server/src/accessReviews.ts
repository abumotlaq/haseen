import { randomUUID } from 'node:crypto'
import type { Pool, PoolClient } from 'pg'
import { insertAuditEvent, withTransaction } from './auditLog.js'
import { loadEffectivePermissions } from './effectivePermissions.js'

export type AccessReviewCampaignStatus = 'in_progress' | 'completed'
export type AccessReviewDecision = 'retain' | 'revoke_recommended'
export type AccessReviewRemediationStatus =
  | 'not_required'
  | 'required'
  | 'completed'
export type AccessReviewPermissionSource =
  | 'role'
  | 'direct'
  | 'role_and_direct'

export interface AccessReviewCampaign {
  id: string
  title: string
  dueAt: string | null
  status: AccessReviewCampaignStatus
  createdBy: string
  creatorName: string
  createdAt: string
  completedAt: string | null
  totalItems: number
  completedItems: number
}

export interface AccessReviewItem {
  id: string
  targetUserId: string
  targetUserName: string
  targetUserEmail: string
  roleName: string
  permissionId: string
  permissionName: string
  permissionDescription: string
  permissionResource: string
  permissionAction: string
  permissionSource: AccessReviewPermissionSource
  decision: AccessReviewDecision | null
  reason: string | null
  reviewerId: string | null
  reviewerName: string | null
  decidedAt: string | null
  remediationStatus: AccessReviewRemediationStatus | null
  remediationCompletedAt: string | null
}

export interface AccessReviewCampaignDetail extends AccessReviewCampaign {
  items: AccessReviewItem[]
}

export interface AccessReviewActor {
  id: string
  name: string
}

interface CampaignRow {
  id: string
  title: string
  due_at: Date | string | null
  status: AccessReviewCampaignStatus
  created_by: string
  creator_name: string
  created_at: Date
  completed_at: Date | null
  total_items: number | string
  completed_items: number | string
}

interface ItemRow {
  id: string
  target_user_id: string
  target_user_name: string
  target_user_email: string
  role_name: string
  permission_id: string
  permission_name: string
  permission_description: string
  permission_resource: string
  permission_action: string
  decision: AccessReviewDecision | null
  reason: string | null
  reviewer_id: string | null
  reviewer_name: string | null
  decided_at: Date | null
  remediation_status: AccessReviewRemediationStatus | null
  remediation_completed_at: Date | null
  permission_source: AccessReviewPermissionSource
}

function toIso(value: Date | string | null): string | null {
  if (value === null) return null
  return value instanceof Date ? value.toISOString() : value
}

function mapCampaign(row: CampaignRow): AccessReviewCampaign {
  return {
    id: row.id,
    title: row.title,
    dueAt: toIso(row.due_at),
    status: row.status,
    createdBy: row.created_by,
    creatorName: row.creator_name,
    createdAt: row.created_at.toISOString(),
    completedAt: row.completed_at?.toISOString() ?? null,
    totalItems: Number(row.total_items),
    completedItems: Number(row.completed_items),
  }
}

function mapItem(row: ItemRow): AccessReviewItem {
  return {
    id: row.id,
    targetUserId: row.target_user_id,
    targetUserName: row.target_user_name,
    targetUserEmail: row.target_user_email,
    roleName: row.role_name,
    permissionId: row.permission_id,
    permissionName: row.permission_name,
    permissionDescription: row.permission_description,
    permissionResource: row.permission_resource,
    permissionAction: row.permission_action,
    permissionSource: row.permission_source,
    decision: row.decision,
    reason: row.reason,
    reviewerId: row.reviewer_id,
    reviewerName: row.reviewer_name,
    decidedAt: row.decided_at?.toISOString() ?? null,
    remediationStatus: row.remediation_status,
    remediationCompletedAt: row.remediation_completed_at?.toISOString() ?? null,
  }
}

const campaignProjection = `
  SELECT c.id, c.title, c.due_at, c.status, c.created_by, c.creator_name,
         c.created_at, c.completed_at,
         COUNT(i.id)::int AS total_items,
         COUNT(i.id) FILTER (WHERE i.decision IS NOT NULL)::int AS completed_items
  FROM access_review_campaigns c
  LEFT JOIN access_review_items i ON i.campaign_id = c.id`

export async function listAccessReviewCampaigns(
  database: Pool,
  status: AccessReviewCampaignStatus | null,
): Promise<AccessReviewCampaign[]> {
  const result = await database.query<CampaignRow>(
    `${campaignProjection}
     WHERE ($1::text IS NULL OR c.status = $1)
     GROUP BY c.id
     ORDER BY c.created_at DESC, c.id DESC`,
    [status],
  )
  return result.rows.map(mapCampaign)
}

export async function getAccessReviewCampaign(
  database: Pool,
  campaignId: string,
): Promise<AccessReviewCampaignDetail | null> {
  const campaignResult = await database.query<CampaignRow>(
    `${campaignProjection}
     WHERE c.id = $1
     GROUP BY c.id`,
    [campaignId],
  )
  const campaign = campaignResult.rows[0]
  if (!campaign) return null

  const itemResult = await database.query<ItemRow>(
    `SELECT id, target_user_id, target_user_name, target_user_email,
            role_name, permission_id, permission_name,
            permission_description, permission_resource, permission_action,
            decision, reason, reviewer_id, reviewer_name, decided_at,
            remediation_status, remediation_completed_at, permission_source
     FROM access_review_items
     WHERE campaign_id = $1
     ORDER BY target_user_name, permission_name, id`,
    [campaignId],
  )
  return {
    ...mapCampaign(campaign),
    items: itemResult.rows.map(mapItem),
  }
}

export async function createAccessReviewCampaign(
  database: Pool,
  input: {
    title: string
    dueAt: string | null
    actor: AccessReviewActor
  },
): Promise<AccessReviewCampaign> {
  return withTransaction(database, async (client) => {
    const campaignId = randomUUID()
    const inserted = await client.query<CampaignRow>(
      `INSERT INTO access_review_campaigns
         (id, title, due_at, status, created_by, creator_name)
       VALUES ($1, $2, $3, 'in_progress', $4, $5)
       RETURNING id, title, due_at, status, created_by, creator_name,
                 created_at, completed_at`,
      [campaignId, input.title, input.dueAt, input.actor.id, input.actor.name],
    )

    const snapshot = await client.query<{
      user_id: string
      user_name: string
      user_email: string
      role_name: string
      permission_id: string
      permission_name: string
      permission_description: string
      permission_resource: string
      permission_action: string
      permission_source: AccessReviewPermissionSource
    }>(
      `WITH effective_sources AS (
         SELECT u.id AS user_id, u.name AS user_name, u.email AS user_email,
                u.role AS role_name, rp.permission_id, 'role' AS source
         FROM users u
         INNER JOIN role_permissions rp ON rp.role_name = u.role
         WHERE u.status = 'active'
         UNION ALL
         SELECT u.id AS user_id, u.name AS user_name, u.email AS user_email,
                u.role AS role_name, upa.permission_id, 'direct' AS source
         FROM users u
         INNER JOIN user_permission_assignments upa ON upa.user_id = u.id
         WHERE u.status = 'active'
           AND upa.revoked_at IS NULL
           AND upa.starts_at <= NOW()
           AND (upa.expires_at IS NULL OR upa.expires_at > NOW())
       ),
       effective_permissions AS (
         SELECT user_id, user_name, user_email, role_name, permission_id,
                BOOL_OR(source = 'role') AS has_role,
                BOOL_OR(source = 'direct') AS has_direct
         FROM effective_sources
         GROUP BY user_id, user_name, user_email, role_name, permission_id
       )
       SELECT ep.user_id, ep.user_name, ep.user_email, ep.role_name,
              p.id AS permission_id, p.name AS permission_name,
              p.description AS permission_description,
              p.resource AS permission_resource, p.action AS permission_action,
              CASE
                WHEN ep.has_role AND ep.has_direct THEN 'role_and_direct'
                WHEN ep.has_role THEN 'role'
                ELSE 'direct'
              END AS permission_source
       FROM effective_permissions ep
       INNER JOIN permissions p ON p.id = ep.permission_id
       ORDER BY ep.user_name, p.name, ep.user_id, p.id`,
    )

    for (const item of snapshot.rows) {
      await client.query(
        `INSERT INTO access_review_items (
           id, campaign_id, target_user_id, target_user_name,
           target_user_email, role_name, permission_id, permission_name,
           permission_description, permission_resource, permission_action,
           permission_source
         )
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)`,
        [
          randomUUID(),
          campaignId,
          item.user_id,
          item.user_name,
          item.user_email,
          item.role_name,
          item.permission_id,
          item.permission_name,
          item.permission_description,
          item.permission_resource,
          item.permission_action,
          item.permission_source,
        ],
      )
    }

    let completedAt: Date | null = null
    if (snapshot.rows.length === 0) {
      const completed = await client.query<{ completed_at: Date }>(
        `UPDATE access_review_campaigns
         SET status = 'completed', completed_at = NOW()
         WHERE id = $1
         RETURNING completed_at`,
        [campaignId],
      )
      completedAt = completed.rows[0]!.completed_at
    }

    await insertAuditEvent(client, {
      eventType: 'access_review.campaign_created',
      actorId: input.actor.id,
      actorName: input.actor.name,
      targetType: 'access_review_campaign',
      targetId: campaignId,
    })

    const row = inserted.rows[0]!
    return mapCampaign({
      ...row,
      status: snapshot.rows.length === 0 ? 'completed' : 'in_progress',
      completed_at: completedAt,
      total_items: snapshot.rows.length,
      completed_items: 0,
    })
  })
}

export type RecordAccessReviewDecisionResult =
  | { kind: 'not_found' }
  | { kind: 'campaign_completed' }
  | { kind: 'item_not_found' }
  | { kind: 'already_decided' }
  | { kind: 'invalid_reason' }
  | { kind: 'forbidden' }
  | { kind: 'recorded'; item: AccessReviewItem; campaignCompleted: boolean }

export async function recordAccessReviewDecision(
  database: Pool,
  input: {
    campaignId: string
    itemId: string
    decision: AccessReviewDecision
    reason: string | null
    actor: AccessReviewActor
  },
): Promise<RecordAccessReviewDecisionResult> {
  const reason = input.reason?.trim() ?? null
  const reasonLength = reason ? Array.from(reason).length : 0
  if (
    input.decision === 'revoke_recommended' &&
    (reasonLength < 10 || reasonLength > 1000)
  ) {
    return { kind: 'invalid_reason' }
  }

  const storedReason = input.decision === 'revoke_recommended' ? reason : null

  return withTransaction(database, async (client: PoolClient) => {
    const campaignResult = await client.query<{
      status: AccessReviewCampaignStatus
    }>(
      `SELECT status
       FROM access_review_campaigns
       WHERE id = $1
       FOR UPDATE`,
      [input.campaignId],
    )
    const campaign = campaignResult.rows[0]
    if (!campaign) return { kind: 'not_found' }
    if (campaign.status === 'completed') {
      return { kind: 'campaign_completed' }
    }

    const itemResult = await client.query<{
      id: string
      target_user_id: string
      decision: AccessReviewDecision | null
    }>(
      `SELECT id, target_user_id, decision
       FROM access_review_items
       WHERE id = $1 AND campaign_id = $2
       FOR UPDATE`,
      [input.itemId, input.campaignId],
    )
    const item = itemResult.rows[0]
    if (!item) return { kind: 'item_not_found' }
    if (item.target_user_id === input.actor.id) {
      return { kind: 'forbidden' }
    }
    if (item.decision !== null) return { kind: 'already_decided' }

    const updatedResult = await client.query<ItemRow>(
      `UPDATE access_review_items
       SET decision = $3,
           reason = $4,
           reviewer_id = $5,
           reviewer_name = $6,
           decided_at = NOW(),
           remediation_status = $7
       WHERE id = $1 AND campaign_id = $2 AND decision IS NULL
       RETURNING id, target_user_id, target_user_name, target_user_email,
                 role_name, permission_id, permission_name,
                 permission_description, permission_resource, permission_action,
                 permission_source, decision, reason, reviewer_id,
                 reviewer_name, decided_at, remediation_status,
                 remediation_completed_at`,
      [
        input.itemId,
        input.campaignId,
        input.decision,
        storedReason,
        input.actor.id,
        input.actor.name,
        input.decision === 'retain' ? 'not_required' : 'required',
      ],
    )
    const updatedItem = updatedResult.rows[0]
    if (!updatedItem) return { kind: 'already_decided' }

    const pendingResult = await client.query<{ pending: boolean }>(
      `SELECT EXISTS (
         SELECT 1
         FROM access_review_items
         WHERE campaign_id = $1 AND decision IS NULL
       ) AS pending`,
      [input.campaignId],
    )
    const campaignCompleted = pendingResult.rows[0]?.pending === false
    if (campaignCompleted) {
      await client.query(
        `UPDATE access_review_campaigns
         SET status = 'completed', completed_at = NOW()
         WHERE id = $1 AND status = 'in_progress'`,
        [input.campaignId],
      )
    }

    await insertAuditEvent(client, {
      eventType: input.decision === 'retain'
        ? 'access_review.access_retained'
        : 'access_review.revocation_recommended',
      actorId: input.actor.id,
      actorName: input.actor.name,
      targetType: 'access_review_item',
      targetId: input.itemId,
    })
    return {
      kind: 'recorded',
      item: mapItem(updatedItem),
      campaignCompleted,
    }
  })
}

export type AccessReviewRemediationResult =
  | { kind: 'not_found' | 'item_not_found' | 'not_recommended' | 'already_completed' }
  | { kind: 'actor_not_found' | 'target_user_not_found' | 'role_not_found' | 'forbidden' }
  | { kind: 'confirmation_required'; affectedUserCount: number }
  | { kind: 'completed'; item: AccessReviewItem }

export async function remediateAccessReviewDecision(
  database: Pool,
  input: {
    campaignId: string
    itemId: string
    actor: AccessReviewActor
    confirmRoleRemoval: boolean
  },
): Promise<AccessReviewRemediationResult> {
  return withTransaction(database, async (client: PoolClient) => {
    const campaignResult = await client.query<{ id: string }>(
      `SELECT id
       FROM access_review_campaigns
       WHERE id = $1
       FOR UPDATE`,
      [input.campaignId],
    )
    if (!campaignResult.rows[0]) return { kind: 'not_found' }

    const itemResult = await client.query<ItemRow>(
      `SELECT id, target_user_id, target_user_name, target_user_email,
              role_name, permission_id, permission_name,
              permission_description, permission_resource, permission_action,
              permission_source, decision, reason, reviewer_id, reviewer_name,
              decided_at, remediation_status, remediation_completed_at
       FROM access_review_items
       WHERE id = $1 AND campaign_id = $2
       FOR UPDATE`,
      [input.itemId, input.campaignId],
    )
    const item = itemResult.rows[0]
    if (!item) return { kind: 'item_not_found' }
    if (item.decision !== 'revoke_recommended') {
      return { kind: 'not_recommended' }
    }
    if (item.remediation_status === 'completed') {
      return { kind: 'already_completed' }
    }
    if (item.remediation_status !== 'required') {
      return { kind: 'not_recommended' }
    }

    const userIds = [...new Set([input.actor.id, item.target_user_id])].sort()
    const usersResult = await client.query<{
      id: string
      role: string
      status: 'active' | 'inactive'
    }>(
      `SELECT id, role, status
       FROM users
       WHERE id = ANY($1::text[])
       ORDER BY id
       FOR UPDATE`,
      [userIds],
    )
    const actor = usersResult.rows.find((user) => user.id === input.actor.id)
    if (!actor || actor.status !== 'active') {
      return { kind: 'actor_not_found' }
    }
    const target = usersResult.rows.find(
      (user) => user.id === item.target_user_id,
    )
    if (!target) return { kind: 'target_user_not_found' }
    if (target.role === 'SYSTEM_ADMIN') return { kind: 'forbidden' }
    if (target.id === input.actor.id) return { kind: 'forbidden' }

    const roleNames = [...new Set([actor.role, target.role])].sort()
    const rolesResult = await client.query<{ name: string }>(
      `SELECT name
       FROM roles
       WHERE name = ANY($1::text[])
       ORDER BY name
       FOR UPDATE`,
      [roleNames],
    )
    const lockedRoles = new Set(rolesResult.rows.map((row) => row.name))
    if (!lockedRoles.has(actor.role) || !lockedRoles.has(target.role)) {
      return { kind: 'role_not_found' }
    }

    const actorPermissions = new Set(
      await loadEffectivePermissions(client, actor.id, actor.role),
    )
    if (
      !actorPermissions.has('access-reviews.approve') ||
      !actorPermissions.has(item.permission_id)
    ) {
      return { kind: 'forbidden' }
    }

    const rolePermissionResult = await client.query<{ permission_id: string }>(
      `SELECT permission_id
       FROM role_permissions
       WHERE role_name = $1 AND permission_id = $2`,
      [target.role, item.permission_id],
    )
    const directAssignmentResult = await client.query<{ id: string }>(
      `SELECT id
       FROM user_permission_assignments
       WHERE user_id = $1
         AND permission_id = $2
         AND revoked_at IS NULL
         AND starts_at <= NOW()
         AND (expires_at IS NULL OR expires_at > NOW())
       ORDER BY id
       FOR UPDATE`,
      [target.id, item.permission_id],
    )

    if (rolePermissionResult.rows.length > 0) {
      if (!actorPermissions.has('roles.update')) {
        return { kind: 'forbidden' }
      }
      if (!input.confirmRoleRemoval) {
        const memberCountResult = await client.query<{ count: string }>(
          `SELECT COUNT(*)::text AS count
           FROM users
           WHERE role = $1 AND status = 'active'`,
          [target.role],
        )
        return {
          kind: 'confirmation_required',
          affectedUserCount: Number(memberCountResult.rows[0]?.count ?? 0),
        }
      }
      await client.query(
        `DELETE FROM role_permissions
         WHERE role_name = $1 AND permission_id = $2`,
        [target.role, item.permission_id],
      )
      await insertAuditEvent(client, {
        eventType: 'permission.assignment_revoked',
        actorId: input.actor.id,
        actorName: input.actor.name,
        targetType: 'role_permission',
        targetId: `${target.role}:${item.permission_id}`,
      })
    }

    if (directAssignmentResult.rows.length > 0) {
      const revoked = await client.query<{ id: string }>(
        `UPDATE user_permission_assignments
         SET revoked_at = NOW()
         WHERE user_id = $1
           AND permission_id = $2
           AND revoked_at IS NULL
           AND starts_at <= NOW()
           AND (expires_at IS NULL OR expires_at > NOW())
         RETURNING id`,
        [target.id, item.permission_id],
      )
      for (const assignment of revoked.rows) {
        await insertAuditEvent(client, {
          eventType: 'permission.assignment_revoked',
          actorId: input.actor.id,
          actorName: input.actor.name,
          targetType: 'permission_assignment',
          targetId: assignment.id,
        })
      }
    }

    const remaining = await loadEffectivePermissions(
      client,
      target.id,
      target.role,
    )
    if (remaining.includes(item.permission_id)) {
      return { kind: 'forbidden' }
    }

    const updatedResult = await client.query<ItemRow>(
      `UPDATE access_review_items
       SET remediation_status = 'completed',
           remediation_completed_at = NOW()
       WHERE id = $1
         AND campaign_id = $2
         AND remediation_status = 'required'
       RETURNING id, target_user_id, target_user_name, target_user_email,
                 role_name, permission_id, permission_name,
                 permission_description, permission_resource, permission_action,
                 permission_source, decision, reason, reviewer_id,
                 reviewer_name, decided_at, remediation_status,
                 remediation_completed_at`,
      [input.itemId, input.campaignId],
    )
    const updated = updatedResult.rows[0]
    if (!updated) return { kind: 'already_completed' }

    await insertAuditEvent(client, {
      eventType: 'access_review.remediation_completed',
      actorId: input.actor.id,
      actorName: input.actor.name,
      targetType: 'access_review_item',
      targetId: input.itemId,
    })
    return { kind: 'completed', item: mapItem(updated) }
  })
}
