import { randomUUID } from 'node:crypto'
import type { Pool, PoolClient } from 'pg'
import { insertAuditEvent, withTransaction } from './auditLog.js'

export type AccessReviewCampaignStatus = 'in_progress' | 'completed'
export type AccessReviewDecision = 'retain' | 'revoke_recommended'
export type AccessReviewRemediationStatus =
  | 'not_required'
  | 'required'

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
  decision: AccessReviewDecision | null
  reason: string | null
  reviewerId: string | null
  reviewerName: string | null
  decidedAt: string | null
  remediationStatus: AccessReviewRemediationStatus | null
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
    decision: row.decision,
    reason: row.reason,
    reviewerId: row.reviewer_id,
    reviewerName: row.reviewer_name,
    decidedAt: row.decided_at?.toISOString() ?? null,
    remediationStatus: row.remediation_status,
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
            remediation_status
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
    }>(
      `SELECT DISTINCT
         u.id AS user_id, u.name AS user_name, u.email AS user_email,
         u.role AS role_name, p.id AS permission_id, p.name AS permission_name,
         p.description AS permission_description, p.resource AS permission_resource,
         p.action AS permission_action
       FROM users u
       INNER JOIN role_permissions rp ON rp.role_name = u.role
       INNER JOIN permissions p ON p.id = rp.permission_id
       WHERE u.status = 'active'
       ORDER BY u.name, p.name, u.id, p.id`,
    )

    for (const item of snapshot.rows) {
      await client.query(
        `INSERT INTO access_review_items (
           id, campaign_id, target_user_id, target_user_name,
           target_user_email, role_name, permission_id, permission_name,
           permission_description, permission_resource, permission_action
         )
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)`,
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
      decision: AccessReviewDecision | null
    }>(
      `SELECT id, decision
       FROM access_review_items
       WHERE id = $1 AND campaign_id = $2
       FOR UPDATE`,
      [input.itemId, input.campaignId],
    )
    const item = itemResult.rows[0]
    if (!item) return { kind: 'item_not_found' }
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
                 decision, reason, reviewer_id, reviewer_name, decided_at,
                 remediation_status`,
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
