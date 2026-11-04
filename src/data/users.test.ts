import { describe, expect, it } from 'vitest'
import { isUsers } from './users'
import type { User } from './users'

const validUser: User = {
  id: 'user-1',
  name: 'Ahmed Ali',
  email: 'ahmed@example.com',
  role: 'Administrator',
  status: 'active',
}

describe('isUsers', () => {
  it('accepts a valid users array', () => {
    expect(isUsers([validUser])).toBe(true)
  })

  it('accepts an empty array', () => {
    expect(isUsers([])).toBe(true)
  })

  it('rejects a value that is not an array', () => {
    expect(isUsers({ id: 'user-1' })).toBe(false)
    expect(isUsers(null)).toBe(false)
  })

  it('rejects a user with an invalid role', () => {
    const invalidUser = {
      ...validUser,
      role: 'UnknownRole',
    }

    expect(isUsers([invalidUser])).toBe(false)
  })

  it('rejects a user with an invalid status', () => {
    const invalidUser = {
      ...validUser,
      status: 'pending',
    }

    expect(isUsers([invalidUser])).toBe(false)
  })

  it('rejects a user with an invalid email format', () => {
    const invalidUser = {
      ...validUser,
      email: 'not-an-email',
    }

    expect(isUsers([invalidUser])).toBe(false)
  })

  it('rejects duplicate user IDs', () => {
    const anotherUser = {
      ...validUser,
      name: 'Sara Hassan',
      email: 'sara@example.com',
    }

    expect(isUsers([validUser, anotherUser])).toBe(false)
  })

  it('rejects a user with an empty name', () => {
    const invalidUser = {
      ...validUser,
      name: '   ',
    }

    expect(isUsers([invalidUser])).toBe(false)
  })
})