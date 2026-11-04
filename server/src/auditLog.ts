import { randomUUID } from 'node:crypto'
import type { Pool, PoolClient } from 'pg'

export type AuditEventType =
  | 'request.created'
  | 'request.approved'
  | 'request.rejected'
  | 'request.cancelled'
  | 'request.expired'
  | 'access_review.campaign_created'
  | 'access_review.access_retained'
  | 'access_review.revocation_recommended'

export interface AuditEvent {
  eventType: AuditEventType
  actorId: string | null
  actorName: string
  targetRequestId?: string
  targetType?: string
  targetId?: string
}

export async function withTransaction<T>(
  database: Pool,
  operation: (client: PoolClient) => Promise<T>,
): Promise<T> {
  const client = await database.connect()

  try {
    await client.query('BEGIN')
    const result = await operation(client)
    await client.query('COMMIT')
    return result
  } catch (error) {
    try {
      await client.query('ROLLBACK')
    } catch (rollbackError) {
      console.error('Failed to roll back database transaction:', rollbackError)
    }
    throw error
  } finally {
    client.release()
  }
}

export async function insertAuditEvent(
  client: PoolClient,
  event: AuditEvent,
): Promise<void> {
  await client.query(
    `INSERT INTO audit_logs (
       id,
       event_type,
       actor_id,
       actor_name,
      target_request_id,
      target_type,
      target_id
    )
    VALUES ($1, $2, $3, $4, $5, $6, $7)`,
    [
     randomUUID(),
     event.eventType,
     event.actorId,
     event.actorName,
     event.targetRequestId ?? null,
     event.targetType ?? null,
     event.targetId ?? null,
    ],
  )
}
