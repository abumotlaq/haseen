import bcrypt from 'bcryptjs'
import type { NextFunction, Request, RequestHandler, Response } from 'express'
import type { Pool } from 'pg'
import { insertAuditEvent, withTransaction } from '../../auditLog.js'
import { pool } from '../../db.js'
import {
  completeAccountAccess,
  hashAccountAccessToken,
  isAccountAccessToken,
} from '../../accountAccess.js'
import { authorizeRoleAssignment } from '../../roleAssignmentAuthorization.js'

export async function completeAccountAccessController(
  request: Request,
  response: Response,
  next: NextFunction,
): Promise<void> {
  const body: unknown = request.body
  if (typeof body !== 'object' || body === null) {
    response.status(400).json({
      code: 'ACCOUNT_ACCESS_LINK_INVALID',
      message: 'الرابط غير صالح أو انتهت صلاحيته.',
    })
    return
  }

  const record = body as Record<string, unknown>
  const token = record.token
  const password = record.password
  const passwordConfirmation = record.passwordConfirmation

  if (
    !('token' in record) ||
    !isAccountAccessToken(token) ||
    !('password' in record) ||
    typeof password !== 'string' ||
    !('passwordConfirmation' in record) ||
    typeof passwordConfirmation !== 'string'
  ) {
    response.status(400).json({
      code: 'ACCOUNT_ACCESS_LINK_INVALID',
      message: 'الرابط غير صالح أو انتهت صلاحيته.',
    })
    return
  }

  if (
    password.length < 12 ||
    Buffer.byteLength(password, 'utf8') > 72 ||
    password !== passwordConfirmation
  ) {
    response.status(400).json({
      code: 'ACCOUNT_ACCESS_PASSWORD_INVALID',
      message: 'تأكد من تطابق كلمتي المرور. يجب ألا تقل عن ١٢ حرفاً وألا تتجاوز ٧٢ بايتاً.',
    })
    return
  }

  try {
    const passwordHash = await bcrypt.hash(password, 12)
    const result = await completeAccountAccess(
      pool,
      hashAccountAccessToken(token),
      passwordHash,
    )
    if (result.kind === 'invalid') {
      response.status(400).json({
        code: 'ACCOUNT_ACCESS_LINK_INVALID',
        message: 'الرابط غير صالح أو انتهت صلاحيته.',
      })
      return
    }
    if (result.kind === 'expired') {
      response.status(400).json({
        code: 'ACCOUNT_ACCESS_LINK_EXPIRED',
        message: 'انتهت صلاحية هذا الرابط. اطلب رابطاً جديداً من مسؤول النظام.',
      })
      return
    }
    response.status(200).json({
      message: 'تم تعيين كلمة المرور. يمكنك الآن تسجيل الدخول.',
    })
  } catch (error) {
    console.error('Failed to complete account access workflow:', error)
    next(error)
  }
}

export function createGenerateAccountAccessLinkController(
  database: Pool,
): RequestHandler {
  return async (
    request: Request,
    response: Response,
    next: NextFunction,
  ): Promise<void> => {
    const actor = request.authUser
    if (!actor) {
      response.status(401).json({ message: 'Authentication required.' })
      return
    }

    const targetUserId = request.params.id
    if (typeof targetUserId !== 'string') {
      response.status(400).json({ message: 'Invalid user ID.' })
      return
    }

    try {
      const outcome = await withTransaction(database, async (client) => {
        const authorization = await authorizeRoleAssignment(
          client,
          actor.id,
          'users.update',
          undefined,
          targetUserId,
          false,
          true,
        )

        if (authorization.kind !== 'allowed') {
          await insertAuditEvent(client, {
            eventType: 'account_access.authorization_denied',
            actorId: actor.id,
            actorName: actor.name,
            targetType: 'account_access',
            targetId: targetUserId,
          })
          return authorization
        }

        await insertAuditEvent(client, {
          eventType: 'account_access.delivery_unavailable',
          actorId: actor.id,
          actorName: actor.name,
          targetType: 'account_access',
          targetId: targetUserId,
        })
        return { kind: 'delivery_unavailable' as const }
      })

      if (outcome.kind === 'actor_not_found') {
        response.status(401).json({ message: 'Authentication required.' })
        return
      }
      if (outcome.kind === 'forbidden') {
        response.status(403).json({
          message: 'Permission denied.',
        })
        return
      }

      response.status(503).json({
        code: 'ACCOUNT_ACCESS_DELIVERY_UNAVAILABLE',
        message: 'Secure account access delivery is unavailable.',
      })
    } catch (error) {
      console.error('Failed to authorize account access link request:', error)
      next(error)
    }
  }
}
