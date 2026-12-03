export const assignableUserRoles = [
  'Administrator',
  'Manager',
  'Developer',
  'Analyst',
  'Viewer',
] as const

export const userRoles = [...assignableUserRoles, 'SYSTEM_ADMIN'] as const

export type AssignableUserRole = (typeof assignableUserRoles)[number]
export type UserRole = (typeof userRoles)[number]

export const userStatuses = ['active', 'inactive'] as const

export type UserStatus = (typeof userStatuses)[number]

export interface User {
  id: string
  name: string
  email: string
  role: UserRole
  status: UserStatus
  hasLoginAccess?: boolean
}

const validUserRoles = new Set<string>(userRoles)
const validUserStatuses = new Set<string>(userStatuses)

function isUser(value: unknown): value is User {
  if (
    typeof value !== 'object' ||
    value === null ||
    Array.isArray(value)
  ) {
    return false
  }

  const candidate = value as Record<string, unknown>

  return (
    typeof candidate.id === 'string' &&
    candidate.id.trim().length > 0 &&
    typeof candidate.name === 'string' &&
    candidate.name.trim().length > 0 &&
    typeof candidate.email === 'string' &&
    /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(candidate.email) &&
    typeof candidate.role === 'string' &&
    validUserRoles.has(candidate.role) &&
    typeof candidate.status === 'string' &&
    validUserStatuses.has(candidate.status) &&
    (candidate.hasLoginAccess === undefined ||
      typeof candidate.hasLoginAccess === 'boolean')
  )
}

export function isUsers(value: unknown): value is User[] {
  if (!Array.isArray(value)) {
    return false
  }

  const validatedUsers: User[] = []

  for (const item of value as unknown[]) {
    if (!isUser(item)) {
      return false
    }

    validatedUsers.push(item)
  }

  const uniqueIds = new Set(
    validatedUsers.map((user) => user.id),
  )

  return uniqueIds.size === validatedUsers.length
}

export const users: User[] = [
  {
    id: '1',
    name: 'Ahmed Ali',
    email: 'ahmed@example.com',
    role: 'Administrator',
    status: 'active',
  },
  {
    id: '2',
    name: 'Sara Hassan',
    email: 'sara@example.com',
    role: 'Manager',
    status: 'active',
  },
  {
    id: '3',
    name: 'Omar Khaled',
    email: 'omar@example.com',
    role: 'Developer',
    status: 'inactive',
  },
  {
    id: '4',
    name: 'Lina Ahmad',
    email: 'lina@example.com',
    role: 'Analyst',
    status: 'active',
  },
  {
    id: '5',
    name: 'Yousef Saleh',
    email: 'yousef@example.com',
    role: 'Viewer',
    status: 'active',
  },
]  