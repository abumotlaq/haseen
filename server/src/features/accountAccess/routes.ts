import { Router } from 'express'
import rateLimit from 'express-rate-limit'
import type { Pool } from 'pg'
import { requirePermission } from '../../auth.js'
import {
  completeAccountAccessController,
  createGenerateAccountAccessLinkController,
} from './controller.js'

const accountAccessLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 10,
  standardHeaders: true,
  legacyHeaders: false,
  message: { message: 'تعذر تنفيذ الطلب حالياً. حاول مجدداً لاحقاً.' },
})

export const publicAccountAccessRouter = Router()
publicAccountAccessRouter.post(
  '/auth/complete-account-access',
  accountAccessLimiter,
  completeAccountAccessController,
)

export function createProtectedAccountAccessRouter(database: Pool) {
  const router = Router()
  router.post(
    '/users/:id/account-access-link',
    accountAccessLimiter,
    requirePermission('users.update'),
    createGenerateAccountAccessLinkController(database),
  )
  return router
}
