import { Router } from 'express'
import rateLimit from 'express-rate-limit'
import { requirePermission } from '../../auth.js'
import {
  completeAccountAccessController,
  generateAccountAccessLinkController,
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

export const protectedAccountAccessRouter = Router()
protectedAccountAccessRouter.post(
  '/users/:id/account-access-link',
  accountAccessLimiter,
  requirePermission('users.update'),
  generateAccountAccessLinkController,
)
