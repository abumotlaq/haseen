import { timingSafeEqual, randomBytes } from 'node:crypto'
import type { Request, RequestHandler } from 'express'
import type { Pool } from 'pg'

export interface AuthenticatedUser {
  id: string
  name: string
  email: string
  role: string
  status: 'active'
  permissions: string[]
}

export async function findAuthenticatedUser(
  pool: Pool,
  userId: string,
): Promise<AuthenticatedUser | null> {
  const userResult = await pool.query<{
    id: string
    name: string
    email: string
    role: string
    status: 'active'
  }>(
    `SELECT id, name, email, role, status
     FROM users
     WHERE id = $1 AND status = 'active'`,
    [userId],
  )

  const user = userResult.rows[0]
  if (!user) {
    return null
  }

  const permissionResult = await pool.query<{ permission_id: string }>(
    `SELECT permission_id
     FROM role_permissions
     WHERE role_name = $1`,
    [user.role],
  )

  return {
    ...user,
    permissions: permissionResult.rows.map((row) => row.permission_id),
  }
}

export function createCsrfToken(): string {
  return randomBytes(32).toString('hex')
}

export function hasValidCsrfToken(
  request: Request,
  submittedToken: string | undefined,
): boolean {
  const expectedToken = request.session.csrfToken
  if (!expectedToken || !submittedToken) {
    return false
  }

  const expected = Buffer.from(expectedToken)
  const submitted = Buffer.from(submittedToken)
  return (
    expected.length === submitted.length &&
    timingSafeEqual(expected, submitted)
  )
}

export function requirePermission(
  permissionId: string,
): RequestHandler {
  return (request, response, next) => {
    const user = request.authUser
    if (!user) {
      response.status(401).json({ message: 'Authentication required.' })
      return
    }

    if (!user.permissions.includes(permissionId)) {
      response.status(403).json({ message: 'Permission denied.' })
      return
    }

    next()
  }
}

declare module 'express-serve-static-core' {
  interface Request {
    authUser?: AuthenticatedUser
  }
}
