import { createContext } from 'react'
import type { AuthenticatedUser } from '../api/auth'

export interface AuthContextValue {
  user: AuthenticatedUser | null
  isLoading: boolean
  error: string | null
  refreshSession: () => Promise<void>
  login: (email: string, password: string) => Promise<void>
  logout: () => Promise<void>
}

export const AuthContext = createContext<AuthContextValue | null>(null)
