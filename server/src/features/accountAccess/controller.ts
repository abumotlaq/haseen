import bcrypt from 'bcryptjs'
import type { NextFunction, Request, Response } from 'express'
import { pool } from '../../db.js'
import {
  completeAccountAccess,
  generateAccountAccessLink,
  hashAccountAccessToken,
  isAccountAccessToken,
} from '../../accountAccess.js'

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

export async function generateAccountAccessLinkController(
  request: Request,
  response: Response,
): Promise<void> {
  const userId = request.params.id
  if (typeof userId !== 'string') {
    response.status(400).json({ message: 'معرّف المستخدم غير صالح.' })
    return
  }

  try {
    const result = await generateAccountAccessLink(
      pool,
      userId,
      process.env.WEB_ORIGIN ?? 'http://localhost:5173',
    )
    if (result.kind === 'not_found') {
      response.status(404).json({ message: 'المستخدم غير موجود.' })
      return
    }
    if (result.kind === 'inactive') {
      response.status(409).json({
        message: 'لا يمكن تفعيل دخول مستخدم غير نشط. فعّل ملف المستخدم أولاً.',
      })
      return
    }
    response.status(201).json(result.value)
  } catch (error) {
    console.error('Failed to generate account access link:', error)
    response.status(500).json({
      message: 'تعذر إنشاء الرابط. يرجى المحاولة مجدداً.',
    })
  }
}
