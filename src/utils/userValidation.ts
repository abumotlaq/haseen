import type { User } from '../data/users'

export function isEmailAlreadyUsed(
  users: readonly User[],
  email: string,
  excludeUserId?: string,
): boolean {
  const normalizedEmail = email.trim().toLowerCase()

  return users.some(
    (user) =>
      user.id !== excludeUserId &&
      user.email.trim().toLowerCase() === normalizedEmail,
  )
}