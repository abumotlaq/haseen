import express from 'express'
import cors from 'cors'
import bcrypt from 'bcryptjs'
import connectPgSimple from 'connect-pg-simple'
import rateLimit from 'express-rate-limit'
import session from 'express-session'
import type { Request } from 'express'
import type { Pool } from 'pg'
import { pool } from './db.js'
import { randomBytes, randomUUID } from 'node:crypto'
import {
  createCsrfToken,
  findAuthenticatedUser,
  hasValidCsrfToken,
  requirePermission,
} from './auth.js'
import { insertAuditEvent, withTransaction } from './auditLog.js'
import type { AuditEventType } from './auditLog.js'
import {
  createAccessReviewCampaign,
  getAccessReviewCampaign,
  listAccessReviewCampaigns,
  recordAccessReviewDecision,
} from './accessReviews.js'
import type { AccessReviewCampaignStatus } from './accessReviews.js'
import { isRequestableEntitlement } from '../../shared/resourceCatalog.js'
import {
  protectedAccountAccessRouter,
  publicAccountAccessRouter,
} from './features/accountAccess/routes.js'

type UserRole =
  | 'Administrator'
  | 'Manager'
  | 'Developer'
  | 'Analyst'
  | 'Viewer'

type UserStatus = 'active' | 'inactive'

interface DbUser {
  id: string
  name: string
  email: string
  role: UserRole
  status: UserStatus
}

type AccessRequestStatus =
  | 'pending'
  | 'approved'
  | 'rejected'
  | 'cancelled'
  | 'expired'

interface DbAccessRequestRow {
  id: string
  requester_id: string
  entitlement_id: string
  reason: string
  requested_at: Date
  requested_duration_hours: number
  status: AccessRequestStatus
  reviewed_by: string | null
  reviewed_at: Date | null
  expires_at: Date | null
  cancelled_at: Date | null
}

interface DbAuditLogRow {
  id: string
  event_type: AuditEventType
  actor_id: string | null
  actor_name: string
  target_request_id: string | null
  target_type: string | null
  target_id: string | null
  occurred_at: Date
}

const auditEventTypes: readonly AuditEventType[] = [
  'request.created',
  'request.approved',
  'request.rejected',
  'request.cancelled',
  'request.expired',
  'access_review.campaign_created',
  'access_review.access_retained',
  'access_review.revocation_recommended',
]
const auditEventTypeSet = new Set<string>(auditEventTypes)
const accessReviewCampaignStatuses = new Set<AccessReviewCampaignStatus>([
  'in_progress',
  'completed',
])
const uuidPattern =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i

function isValidDateOnly(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false
  if (value.startsWith('0000')) return false
  const date = new Date(`${value}T00:00:00.000Z`)
  return !Number.isNaN(date.getTime()) &&
    date.toISOString().slice(0, 10) === value
}

function isAuditEventType(value: string): value is AuditEventType {
  return auditEventTypeSet.has(value)
}

const PgSessionStore = connectPgSimple(session)
const dummyPasswordHash = bcrypt.hash(
  randomBytes(32).toString('hex'),
  12,
)

interface AppOptions {
  sessionSecret?: string
  sessionStore?: session.Store
}

function regenerateSession(request: Request): Promise<void> {
  return new Promise((resolve, reject) => {
    request.session.regenerate((error) => {
      if (error) reject(error)
      else resolve()
    })
  })
}

function saveSession(request: Request): Promise<void> {
  return new Promise((resolve, reject) => {
    request.session.save((error) => {
      if (error) reject(error)
      else resolve()
    })
  })
}

export function createApp(
  database: Pool = pool,
  options: AppOptions = {},
): express.Express {
const pool = database
const app = express()
const sessionSecret = options.sessionSecret ?? process.env.SESSION_SECRET

if (!sessionSecret || sessionSecret.length < 32) {
  throw new Error('SESSION_SECRET must contain at least 32 characters.')
}
if (process.env.TRUST_PROXY === '1') {
  app.set('trust proxy', 1)
}

app.use(
  cors({
    origin: process.env.WEB_ORIGIN ?? 'http://localhost:5173',
    credentials: true,
  }),
)
app.use('/api', (_request, response, next) => {
  response.set('Cache-Control', 'no-store')
  next()
})

app.use(express.json({ limit: '32kb' }))
app.use(
  session({
    name: 'haseen.sid',
    secret: sessionSecret,
    resave: false,
    saveUninitialized: false,
    store:
      options.sessionStore ??
      new PgSessionStore({
        pool,
        tableName: 'haseen_sessions',
        createTableIfMissing: false,
        pruneSessionInterval: 15 * 60,
      }),
    cookie: {
      httpOnly: true,
      secure: process.env.NODE_ENV === 'production',
      sameSite: 'lax',
      maxAge: 8 * 60 * 60 * 1000,
      path: '/',
    },
  }),
)

const loginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 10,
  standardHeaders: true,
  legacyHeaders: false,
  message: { message: 'Unable to sign in. Try again later.' },
})
const csrfGuard: express.RequestHandler = (request, response, next) => {
  if (
    !hasValidCsrfToken(
      request,
      request.get('X-CSRF-Token') ?? undefined,
    )
  ) {
    response.status(403).json({ message: 'Invalid security token.' })
    return
  }
  next()
}

app.get('/api/auth/me', async (request, response, next) => {
  try {
    if (request.session.userId) {
      const user = await findAuthenticatedUser(pool, request.session.userId)
      if (user) {
        if (!request.session.csrfToken) {
          request.session.csrfToken = createCsrfToken()
          await saveSession(request)
        }
        response.json({ user, csrfToken: request.session.csrfToken })
        return
      }

      await regenerateSession(request)
    }

    request.session.csrfToken = createCsrfToken()
    await saveSession(request)
    response.json({ user: null, csrfToken: request.session.csrfToken })
  } catch (error) {
    next(error)
  }
})

app.post(
  '/api/auth/login',
  loginLimiter,
  csrfGuard,
  async (request, response, next) => {
    try {
      const body: unknown = request.body
      if (
        typeof body !== 'object' ||
        body === null ||
        !('email' in body) ||
        typeof body.email !== 'string' ||
        !('password' in body) ||
        typeof body.password !== 'string' ||
        !body.email.trim() ||
        body.email.trim().length > 254 ||
        !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(body.email.trim()) ||
        !body.password ||
        Buffer.byteLength(body.password, 'utf8') > 72
      ) {
        response.status(400).json({ message: 'Enter a valid email and password.' })
        return
      }

      const result = await pool.query<{
        id: string
        status: UserStatus
        password_hash: string
      }>(
        `SELECT users.id, users.status, auth_accounts.password_hash
         FROM auth_accounts
         INNER JOIN users ON users.id = auth_accounts.user_id
         WHERE LOWER(users.email) = LOWER($1)`,
        [body.email.trim()],
      )

      const account = result.rows[0]
      const passwordHash = account
        ? account.password_hash
        : await dummyPasswordHash
      const passwordMatches = await bcrypt.compare(
        body.password,
        passwordHash,
      )

      if (!account || account.status !== 'active' || !passwordMatches) {
        response.status(401).json({ message: 'Invalid email or password.' })
        return
      }

      await regenerateSession(request)
      request.session.userId = account.id
      request.session.csrfToken = createCsrfToken()
      await saveSession(request)

      const user = await findAuthenticatedUser(pool, account.id)
      if (!user) {
        await regenerateSession(request)
        response.status(401).json({ message: 'Invalid email or password.' })
        return
      }

      response.json({ user, csrfToken: request.session.csrfToken })
    } catch (error) {
      next(error)
    }
  },
)

app.post('/api/auth/logout', csrfGuard, async (request, response, next) => {
  try {
    await new Promise<void>((resolve, reject) => {
      request.session.destroy((error) => {
        if (error) reject(error)
        else resolve()
      })
    })
    response.clearCookie('haseen.sid', {
      httpOnly: true,
      secure: process.env.NODE_ENV === 'production',
      sameSite: 'lax',
      path: '/',
    })
    response.status(204).end()
  } catch (error) {
    next(error)
  }
})

app.get('/api/health', (_req, res) => {
  res.status(200).json({
    status: 'ok',
    service: 'haseen-api',
    timestamp: new Date().toISOString(),
  })
})

app.use('/api', publicAccountAccessRouter)

app.use('/api', async (request, response, next) => {
  const userId = request.session.userId
  if (!userId) {
    response.status(401).json({ message: 'Authentication required.' })
    return
  }

  try {
    const user = await findAuthenticatedUser(pool, userId)
    if (!user) {
      request.session.destroy(() => undefined)
      response.status(401).json({ message: 'Authentication required.' })
      return
    }
    request.authUser = user
    next()
  } catch (error) {
    next(error)
  }
})

app.use('/api', (request, response, next) => {
  if (['GET', 'HEAD', 'OPTIONS'].includes(request.method)) {
    next()
    return
  }
  csrfGuard(request, response, next)
})

app.use('/api', protectedAccountAccessRouter)

app.get('/api/users', requirePermission('users.read'), async (_req, res) => {
  try {
    const result = await pool.query<DbUser & { has_login_access: boolean }>(`
      SELECT id, name, email, role, status,
             EXISTS (
               SELECT 1 FROM auth_accounts
               WHERE auth_accounts.user_id = users.id
             ) AS has_login_access
      FROM users
      ORDER BY id
    `)

    res.status(200).json({
      users: result.rows.map(({ has_login_access, ...user }) => ({
        ...user,
        hasLoginAccess: has_login_access,
      })),
    })
  } catch (error) {
    console.error('Failed to fetch users:', error)

    res.status(500).json({
      message: 'Failed to fetch users.',
    })
  }
})

app.post('/api/users', requirePermission('users.create'), async (req, res) => {
  const { name, email, role, status } = req.body ?? {}

  const allowedRoles = [
    'Administrator',
    'Manager',
    'Developer',
    'Analyst',
    'Viewer',
  ]

  const allowedStatuses = ['active', 'inactive']

  if (
    typeof name !== 'string' ||
    !name.trim() ||
    typeof email !== 'string' ||
    !email.trim() ||
    !email.includes('@') ||
    typeof role !== 'string' ||
    !allowedRoles.includes(role) ||
    typeof status !== 'string' ||
    !allowedStatuses.includes(status)
  ) {
    return res.status(400).json({
      message: 'Invalid user data.',
    })
  }

  try {
    const id = randomUUID()

    const result = await pool.query<DbUser>(
      `INSERT INTO users (id, name, email, role, status)
       VALUES ($1, $2, $3, $4, $5)
       RETURNING id, name, email, role, status`,
      [id, name.trim(), email.trim(), role, status],
    )

    return res.status(201).json({
      user: {
        ...result.rows[0],
        hasLoginAccess: false,
      },
    })
  } catch (error: unknown) {
    if (
      typeof error === 'object' &&
      error !== null &&
      'code' in error &&
      error.code === '23505'
    ) {
      return res.status(409).json({
        message: 'A user with this email already exists.',
      })
    }

    console.error('Failed to create user:', error)

    return res.status(500).json({
      message: 'Failed to create user.',
    })
  }
})


app.put('/api/users/:id', requirePermission('users.update'), async (req, res) => {
  const { name, email, role, status } = req.body ?? {}

  const allowedRoles = [
    'Administrator',
    'Manager',
    'Developer',
    'Analyst',
    'Viewer',
  ]

  const allowedStatuses = ['active', 'inactive']

  if (
    typeof name !== 'string' ||
    !name.trim() ||
    typeof email !== 'string' ||
    !email.trim() ||
    !email.includes('@') ||
    typeof role !== 'string' ||
    !allowedRoles.includes(role) ||
    typeof status !== 'string' ||
    !allowedStatuses.includes(status)
  ) {
    return res.status(400).json({
      message: 'Invalid user data.',
    })
  }

  try {
    const result = await withTransaction(pool, async (client) => {
      const updated = await client.query<DbUser>(
        `UPDATE users
         SET name = $1,
             email = $2,
             role = $3,
             status = $4
         WHERE id = $5
         RETURNING id, name, email, role, status`,
        [name.trim(), email.trim(), role, status, req.params.id],
      )
      if (updated.rows[0]?.status === 'inactive') {
        await client.query(
          `UPDATE account_access_tokens
           SET used_at = NOW()
           WHERE user_id = $1 AND used_at IS NULL`,
          [req.params.id],
        )
      }
      return updated
    })

    if (result.rows.length === 0) {
      return res.status(404).json({
        message: 'User not found.',
      })
    }

    const accountResult = await pool.query<{ exists: boolean }>(
      `SELECT EXISTS (
         SELECT 1 FROM auth_accounts WHERE user_id = $1
       ) AS exists`,
      [req.params.id],
    )
    return res.status(200).json({
      user: {
        ...result.rows[0],
        hasLoginAccess: accountResult.rows[0]?.exists ?? false,
      },
    })
  } catch (error: unknown) {
    if (
      typeof error === 'object' &&
      error !== null &&
      'code' in error &&
      error.code === '23505'
    ) {
      return res.status(409).json({
        message: 'A user with this email already exists.',
      })
    }

    console.error('Failed to update user:', error)

    return res.status(500).json({
      message: 'Failed to update user.',
    })
  }
})


app.delete('/api/users/:id', requirePermission('users.delete'), async (req, res) => {
  try {
    const result = await pool.query(
      'DELETE FROM users WHERE id = $1 RETURNING id',
      [req.params.id],
    )

    if (result.rows.length === 0) {
      return res.status(404).json({
        message: 'User not found.',
      })
    }

    return res.status(200).json({
      message: 'User deleted successfully.',
      id: result.rows[0].id,
    })
  } catch (error) {
    console.error('Failed to delete user:', error)

    return res.status(500).json({
      message: 'Failed to delete user.',
    })
  }
})

app.get(
  '/api/role-permissions',
  requirePermission('roles.read'),
  async (_req, res) => {
  type RoleName = UserRole

  const rolePermissions: Record<RoleName, string[]> = {
    Administrator: [],
    Manager: [],
    Developer: [],
    Analyst: [],
    Viewer: [],
  }

  try {
    const result = await pool.query<{
      role_name: RoleName
      permission_id: string
    }>(`
      SELECT role_permissions.role_name, role_permissions.permission_id
      FROM role_permissions
      INNER JOIN roles
        ON roles.name = role_permissions.role_name
      INNER JOIN permissions
        ON permissions.id = role_permissions.permission_id
      ORDER BY role_permissions.role_name, role_permissions.permission_id
    `)

    for (const row of result.rows) {
      rolePermissions[row.role_name].push(row.permission_id)
    }

    return res.status(200).json({ rolePermissions })
  } catch (error) {
    console.error('Failed to fetch role permissions:', error)

    return res.status(500).json({
      message: 'Failed to fetch role permissions.',
      },
    )
  }
})



app.put(
  '/api/roles/:roleName/permissions',
  requirePermission('roles.update'),
  async (req, res) => {
  const allowedRoles: string[] = [
    'Administrator',
    'Manager',
    'Developer',
    'Analyst',
    'Viewer',
  ]

  const roleName = req.params.roleName
  const body: unknown = req.body

  if (typeof roleName !== 'string' || !allowedRoles.includes(roleName)) {
    return res.status(400).json({
      message: 'Invalid role.',
      },
    )
  }

  if (
    typeof body !== 'object' ||
    body === null ||
    !('permissionIds' in body) ||
    !Array.isArray(body.permissionIds) ||
    !body.permissionIds.every(
      (id: unknown) => typeof id === 'string',
    )
  ) {
    return res.status(400).json({
      message: 'Invalid permission IDs.',
    })
  }

  const permissionIds = body.permissionIds as string[]

  if (new Set(permissionIds).size !== permissionIds.length) {
    return res.status(400).json({
      message: 'Duplicate permission IDs are not allowed.',
    })
  }

  try {
    const roleResult = await pool.query(
      'SELECT name FROM roles WHERE name = $1',
      [roleName],
    )

    if (roleResult.rows.length === 0) {
      return res.status(404).json({
        message: 'Role not found.',
      })
    }

    const permissionsResult = await pool.query(
      'SELECT id FROM permissions WHERE id = ANY($1::text[])',
      [permissionIds],
    )

    if (permissionsResult.rows.length !== permissionIds.length) {
      return res.status(400).json({
        message: 'One or more permission IDs are invalid.',
      })
    }

    const client = await pool.connect()

    try {
      await client.query('BEGIN')

      await client.query(
        'DELETE FROM role_permissions WHERE role_name = $1',
        [roleName],
      )

      for (const permissionId of permissionIds) {
        await client.query(
          `INSERT INTO role_permissions (role_name, permission_id)
           VALUES ($1, $2)`,
          [roleName, permissionId],
        )
      }

      await client.query('COMMIT')

      return res.status(200).json({
        roleName,
        permissionIds,
      })
    } catch (error) {
      try {
        await client.query('ROLLBACK')
      } catch {
        // Preserve the original database error.
      }

      throw error
    } finally {
      client.release()
    }
  } catch (error) {
    console.error('Failed to update role permissions:', error)

    return res.status(500).json({
      message: 'Failed to update role permissions.',
    })
  }
})

app.get(
  '/api/audit-logs',
  requirePermission('audit-logs.read'),
  async (req, res) => {
    const eventTypeValue = req.query.eventType
    const pageValue = req.query.page ?? '1'
    const pageSize = 25

    if (
      (eventTypeValue !== undefined &&
        (typeof eventTypeValue !== 'string' ||
          !isAuditEventType(eventTypeValue))) ||
      typeof pageValue !== 'string' ||
      !/^[1-9]\d*$/.test(pageValue) ||
      !Number.isSafeInteger(Number(pageValue))
    ) {
      return res.status(400).json({ message: 'Invalid audit log filters.' })
    }

    const eventType = typeof eventTypeValue === 'string'
      ? eventTypeValue
      : null
    const page = Number(pageValue)
    const offset = (page - 1) * pageSize
    if (!Number.isSafeInteger(offset)) {
      return res.status(400).json({ message: 'Invalid audit log filters.' })
    }

    try {
      const [countResult, result] = await Promise.all([
        pool.query<{ total: string }>(
          `SELECT COUNT(*)::text AS total
           FROM audit_logs
           WHERE ($1::text IS NULL OR event_type = $1)`,
          [eventType],
        ),
        pool.query<DbAuditLogRow>(
          `SELECT id, event_type, actor_id, actor_name,
                   target_request_id, target_type, target_id, occurred_at
           FROM audit_logs
           WHERE ($1::text IS NULL OR event_type = $1)
           ORDER BY occurred_at DESC, id DESC
           LIMIT $2 OFFSET $3`,
          [eventType, pageSize, offset],
        ),
      ])
      const total = Number(countResult.rows[0]?.total ?? 0)

      return res.status(200).json({
        entries: result.rows.map((row) => {
          const targetId = row.target_id ?? row.target_request_id
          if (!targetId) {
            throw new Error('Audit log record is missing its target.')
          }
          return {
            id: row.id,
            eventType: row.event_type,
            actorId: row.actor_id,
            actorName: row.actor_name,
            targetRequestId: targetId,
            targetType: row.target_type ?? 'access_request',
            targetId,
            occurredAt: row.occurred_at.toISOString(),
          }
        }),
        page,
        pageSize,
        total,
      })
    } catch (error) {
      console.error('Failed to fetch audit logs:', error)

      return res.status(500).json({
        message: 'Failed to fetch audit logs.',
      })
    }
  },
)

app.get(
  '/api/access-reviews',
  requirePermission('access-reviews.read'),
  async (req, res) => {
    const statusValue = req.query.status
    if (
      statusValue !== undefined &&
      (typeof statusValue !== 'string' ||
        !accessReviewCampaignStatuses.has(statusValue as AccessReviewCampaignStatus))
    ) {
      return res.status(400).json({ message: 'Invalid access review status.' })
    }
    try {
      const campaigns = await listAccessReviewCampaigns(
        pool,
        typeof statusValue === 'string'
          ? statusValue as AccessReviewCampaignStatus
          : null,
      )
      return res.status(200).json({ campaigns })
    } catch (error) {
      console.error('Failed to fetch access review campaigns:', error)
      return res.status(500).json({
        message: 'Failed to fetch access review campaigns.',
      })
    }
  },
)

app.post(
  '/api/access-reviews',
  requirePermission('access-reviews.create'),
  async (req, res) => {
    const body: unknown = req.body
    if (
      typeof body !== 'object' ||
      body === null ||
      !('title' in body) ||
      typeof body.title !== 'string' ||
      !body.title.trim() ||
      Array.from(body.title.trim()).length > 200 ||
      ('dueAt' in body &&
        body.dueAt !== null &&
        (typeof body.dueAt !== 'string' ||
          !isValidDateOnly(body.dueAt)))
    ) {
      return res.status(400).json({ message: 'Invalid access review campaign.' })
    }
    const actor = req.authUser
    if (!actor) {
      return res.status(401).json({ message: 'Authentication required.' })
    }
    const dueAt = 'dueAt' in body && typeof body.dueAt === 'string'
      ? body.dueAt
      : null
    try {
      const campaign = await createAccessReviewCampaign(pool, {
        title: body.title.trim(),
        dueAt,
        actor: { id: actor.id, name: actor.name },
      })
      return res.status(201).json({ campaign })
    } catch (error) {
      console.error('Failed to create access review campaign:', error)
      return res.status(500).json({
        message: 'Failed to create access review campaign.',
      })
    }
  },
)

app.get(
  '/api/access-reviews/:campaignId',
  requirePermission('access-reviews.read'),
  async (req, res) => {
    const campaignId = req.params.campaignId
    if (typeof campaignId !== 'string' || !uuidPattern.test(campaignId)) {
      return res.status(400).json({ message: 'Invalid access review campaign.' })
    }
    try {
      const campaign = await getAccessReviewCampaign(pool, campaignId)
      if (!campaign) {
        return res.status(404).json({ message: 'Access review campaign not found.' })
      }
      return res.status(200).json({ campaign })
    } catch (error) {
      console.error('Failed to fetch access review campaign:', error)
      return res.status(500).json({
        message: 'Failed to fetch access review campaign.',
      })
    }
  },
)

app.post(
  '/api/access-reviews/:campaignId/items/:itemId/decision',
  requirePermission('access-reviews.read'),
  requirePermission('access-reviews.approve'),
  async (req, res) => {
    const { campaignId, itemId } = req.params
    const body: unknown = req.body
    if (
      typeof campaignId !== 'string' ||
      !uuidPattern.test(campaignId) ||
      typeof itemId !== 'string' ||
      !uuidPattern.test(itemId) ||
      typeof body !== 'object' ||
      body === null ||
      !('decision' in body) ||
      (body.decision !== 'retain' && body.decision !== 'revoke_recommended') ||
      ('reason' in body && body.reason !== null && typeof body.reason !== 'string')
    ) {
      return res.status(400).json({ message: 'Invalid access review decision.' })
    }
    const actor = req.authUser
    if (!actor) {
      return res.status(401).json({ message: 'Authentication required.' })
    }
    const reason = 'reason' in body && typeof body.reason === 'string'
      ? body.reason
      : null
    try {
      const result = await recordAccessReviewDecision(pool, {
        campaignId,
        itemId,
        decision: body.decision,
        reason,
        actor: { id: actor.id, name: actor.name },
      })
      switch (result.kind) {
        case 'not_found':
          return res.status(404).json({ message: 'Access review campaign not found.' })
        case 'item_not_found':
          return res.status(404).json({ message: 'Review item not found.' })
        case 'campaign_completed':
        case 'already_decided':
          return res.status(409).json({ message: 'Review item is already complete.' })
        case 'invalid_reason':
          return res.status(400).json({ message: 'A meaningful reason is required for a revocation recommendation.' })
        case 'recorded':
          return res.status(200).json({
            item: result.item,
            campaignCompleted: result.campaignCompleted,
          })
      }
    } catch (error) {
      console.error('Failed to record access review decision:', error)
      return res.status(500).json({
        message: 'Failed to record access review decision.',
      })
    }
  },
)

app.get('/api/access-requests', async (req, res) => {
  try {
    const canViewAllRequests =
      req.authUser?.permissions.includes('access-requests.read') ||
      req.authUser?.permissions.includes('access-requests.approve')
    const ownRequestFilter = canViewAllRequests
      ? ''
      : 'WHERE requester_id = $1'
    const parameters = canViewAllRequests ? [] : [req.authUser?.id]
    const result = await pool.query<DbAccessRequestRow>(`
      SELECT
        id,
        requester_id,
        entitlement_id,
        reason,
        requested_at,
        requested_duration_hours,
        status,
        reviewed_by,
        reviewed_at,
        expires_at,
        cancelled_at
      FROM access_requests
      ${ownRequestFilter}
      ORDER BY requested_at DESC
    `, parameters)

    const requests = result.rows.map((row) => {
      const base = {
        id: row.id,
        requesterId: row.requester_id,
        entitlementId: row.entitlement_id,
        reason: row.reason,
        requestedAt: row.requested_at.toISOString(),
        requestedDurationHours: row.requested_duration_hours,
      }

      switch (row.status) {
        case 'pending':
          return {
            ...base,
            status: 'pending' as const,
          }

        case 'approved':
          return {
            ...base,
            status: 'approved' as const,
            reviewedBy: row.reviewed_by!,
            reviewedAt: row.reviewed_at!.toISOString(),
            expiresAt: row.expires_at!.toISOString(),
          }

        case 'rejected':
          return {
            ...base,
            status: 'rejected' as const,
            reviewedBy: row.reviewed_by!,
            reviewedAt: row.reviewed_at!.toISOString(),
          }

        case 'cancelled':
          return {
            ...base,
            status: 'cancelled' as const,
            cancelledAt: row.cancelled_at!.toISOString(),
          }

        case 'expired':
          return {
            ...base,
            status: 'expired' as const,
            reviewedBy: row.reviewed_by!,
            reviewedAt: row.reviewed_at!.toISOString(),
            expiresAt: row.expires_at!.toISOString(),
          }
      }
    })

    return res.status(200).json({ requests })
  } catch (error) {
    console.error('Failed to fetch access requests:', error)

    return res.status(500).json({
      message: 'Failed to fetch access requests.',
    })
  }
})

app.post('/api/access-requests', async (req, res) => {
  const {
    entitlementId,
    reason,
    requestedDurationHours,
  } = req.body ?? {}

  if (
    typeof entitlementId !== 'string' ||
    !entitlementId.trim() ||
    typeof reason !== 'string' ||
    reason.trim().length < 10 ||
    reason.trim().length > 500 ||
    typeof requestedDurationHours !== 'number' ||
    !Number.isInteger(requestedDurationHours) ||
    requestedDurationHours < 1 ||
    requestedDurationHours > 48 ||
    !isRequestableEntitlement(entitlementId.trim())
  ) {
    return res.status(400).json({
      message: 'Invalid access request data.',
    })
  }

  try {
    const normalizedRequesterId = req.authUser?.id
    if (!normalizedRequesterId) {
      return res.status(401).json({
        message: 'Authentication required.',
      })
    }

    const id = randomUUID()
    const requestedAt = new Date()
    const actor = req.authUser
    if (!actor) {
      return res.status(401).json({
        message: 'Authentication required.',
      })
    }

    const row = await withTransaction(pool, async (client) => {
      const requesterResult = await client.query(
        'SELECT id FROM users WHERE id = $1',
        [normalizedRequesterId],
      )

      if (requesterResult.rows.length === 0) {
        return null
      }

      const result = await client.query<DbAccessRequestRow>(
        `INSERT INTO access_requests (
           id,
           requester_id,
           entitlement_id,
           reason,
           requested_at,
           requested_duration_hours,
           status
         )
         VALUES ($1, $2, $3, $4, $5, $6, 'pending')
         RETURNING
           id,
           requester_id,
           entitlement_id,
           reason,
           requested_at,
           requested_duration_hours,
           status,
           reviewed_by,
           reviewed_at,
           expires_at,
           cancelled_at`,
        [
          id,
          normalizedRequesterId,
          entitlementId.trim(),
          reason.trim(),
          requestedAt,
          requestedDurationHours,
        ],
      )

      const createdRequest = result.rows[0]
      await insertAuditEvent(client, {
        eventType: 'request.created',
        actorId: actor.id,
        actorName: actor.name,
        targetRequestId: createdRequest.id,
      })
      return createdRequest
    })

    if (!row) {
      return res.status(404).json({
        message: 'Requester not found.',
      })
    }

    return res.status(201).json({
      request: {
        id: row.id,
        requesterId: row.requester_id,
        entitlementId: row.entitlement_id,
        reason: row.reason,
        requestedAt: row.requested_at.toISOString(),
        requestedDurationHours: row.requested_duration_hours,
        status: row.status,
      },
    })
  } catch (error) {
    console.error('Failed to create access request:', error)

    return res.status(500).json({
      message: 'Failed to create access request.',
    })
  }
})


app.patch(
  '/api/access-requests/:id/review',
  requirePermission('access-requests.approve'),
  async (req, res) => {
  const { decision } = req.body ?? {}

  if (decision !== 'approve' && decision !== 'reject') {
    return res.status(400).json({
      message: 'Invalid review data.',
    })
  }

  try {
    const actor = req.authUser
    if (!actor) {
      return res.status(401).json({
        message: 'Authentication required.',
      })
    }

    const newStatus = decision === 'approve' ? 'approved' : 'rejected'

    const outcome = await withTransaction(pool, async (client) => {
      const result = await client.query<DbAccessRequestRow>(
        `UPDATE access_requests
         SET status = $1,
             reviewed_by = $2,
             reviewed_at = NOW(),
             expires_at = CASE
               WHEN $1 = 'approved'
               THEN NOW() + requested_duration_hours * INTERVAL '1 hour'
               ELSE NULL
             END
         WHERE id = $3
           AND status = 'pending'
         RETURNING
           id,
           requester_id,
           entitlement_id,
           reason,
           requested_at,
           requested_duration_hours,
           status,
           reviewed_by,
           reviewed_at,
           expires_at,
           cancelled_at`,
        [newStatus, actor.id, req.params.id],
      )

      const updatedRequest = result.rows[0]
      if (!updatedRequest) {
        const existingRequest = await client.query(
          'SELECT id FROM access_requests WHERE id = $1',
          [req.params.id],
        )
        return existingRequest.rows.length === 0
          ? { kind: 'missing' as const }
          : { kind: 'conflict' as const }
      }

      await insertAuditEvent(client, {
        eventType: decision === 'approve'
          ? 'request.approved'
          : 'request.rejected',
        actorId: actor.id,
        actorName: actor.name,
        targetRequestId: updatedRequest.id,
      })
      return { kind: 'updated' as const, row: updatedRequest }
    })

    if (outcome.kind === 'missing') {
      return res.status(404).json({
        message: 'Access request not found.',
      })
    }
    if (outcome.kind === 'conflict') {
      return res.status(409).json({
        message: 'Only pending requests can be reviewed.',
      })
    }

    const row = outcome.row

    const base = {
      id: row.id,
      requesterId: row.requester_id,
      entitlementId: row.entitlement_id,
      reason: row.reason,
      requestedAt: row.requested_at.toISOString(),
      requestedDurationHours: row.requested_duration_hours,
      reviewedBy: row.reviewed_by!,
      reviewedAt: row.reviewed_at!.toISOString(),
    }

    if (decision === 'approve') {
      return res.status(200).json({
        request: {
          ...base,
          status: 'approved' as const,
          expiresAt: row.expires_at!.toISOString(),
        },
      })
    }

    return res.status(200).json({
      request: {
        ...base,
        status: 'rejected' as const,
      },
    })
  } catch (error) {
    console.error('Failed to review access request:', error)

    return res.status(500).json({
      message: 'Failed to review access request.',
    })
  }
})



app.patch('/api/access-requests/:id/cancel', async (req, res) => {
  const actor = req.authUser
  if (!actor) {
    return res.status(401).json({
      message: 'Authentication required.',
    })
  }

  try {
    const outcome = await withTransaction(pool, async (client) => {
      const result = await client.query<DbAccessRequestRow>(
        `UPDATE access_requests
         SET status = 'cancelled',
             cancelled_at = NOW()
         WHERE id = $1
           AND requester_id = $2
           AND status = 'pending'
         RETURNING
           id,
           requester_id,
           entitlement_id,
           reason,
           requested_at,
           requested_duration_hours,
           status,
           reviewed_by,
           reviewed_at,
           expires_at,
           cancelled_at`,
        [req.params.id, actor.id],
      )

      const updatedRequest = result.rows[0]
      if (!updatedRequest) {
        const existingResult = await client.query<{
          id: string
          requester_id: string
        }>(
          `SELECT id, requester_id
           FROM access_requests
           WHERE id = $1`,
          [req.params.id],
        )
        const existingRequest = existingResult.rows[0]
        if (!existingRequest) {
          return { kind: 'missing' as const }
        }
        if (existingRequest.requester_id !== actor.id) {
          return { kind: 'forbidden' as const }
        }
        return { kind: 'conflict' as const }
      }

      await insertAuditEvent(client, {
        eventType: 'request.cancelled',
        actorId: actor.id,
        actorName: actor.name,
        targetRequestId: updatedRequest.id,
      })
      return { kind: 'updated' as const, row: updatedRequest }
    })

    if (outcome.kind === 'missing') {
      return res.status(404).json({
        message: 'Access request not found.',
      })
    }
    if (outcome.kind === 'forbidden') {
      return res.status(403).json({
        message: 'Only the requester can cancel this request.',
      })
    }
    if (outcome.kind === 'conflict') {
      return res.status(409).json({
        message: 'Only pending requests can be cancelled.',
      })
    }

    const row = outcome.row
    return res.status(200).json({
      request: {
        id: row.id,
        requesterId: row.requester_id,
        entitlementId: row.entitlement_id,
        reason: row.reason,
        requestedAt: row.requested_at.toISOString(),
        requestedDurationHours: row.requested_duration_hours,
        status: 'cancelled' as const,
        cancelledAt: row.cancelled_at!.toISOString(),
      },
    })
  } catch (error) {
    console.error('Failed to cancel access request:', error)

    return res.status(500).json({
      message: 'Failed to cancel access request.',
    })
  }
})

app.use(
  (
    error: unknown,
    _request: express.Request,
    response: express.Response,
    next: express.NextFunction,
  ) => {
    console.error(
      'Unhandled API error.',
      error instanceof Error ? error.name : 'UnknownError',
    )
    void next
    response.status(500).json({ message: 'Internal server error.' })
  },
)

return app
}

export async function markExpiredAccessRequests(
  database: Pool = pool,
): Promise<void> {
  const result = await database.query(`
      WITH expired_requests AS (
      UPDATE access_requests
      SET status = 'expired'
      WHERE status = 'approved'
        AND expires_at <= NOW()
      RETURNING id
      )
      INSERT INTO audit_logs (
        id,
        event_type,
        actor_id,
        actor_name,
        target_request_id
      )
      SELECT
        gen_random_uuid(),
        'request.expired',
        NULL,
        'System',
        expired_requests.id
      FROM expired_requests
      RETURNING target_request_id
  `)

  if (result.rowCount && result.rowCount > 0) {
    console.info(
      `Marked ${result.rowCount} access request(s) as expired.`,
    )
  }
}