import {
  useCallback,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react'
import {
  clearCsrfToken,
  getCurrentSession,
  login as loginRequest,
  logout as logoutRequest,
} from '../api/auth'
import type { AuthenticatedUser } from '../api/auth'
import { AuthContext } from './authContext'

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<AuthenticatedUser | null>(null)
  const [isLoading, setIsLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  const refreshSession = useCallback(async () => {
    setIsLoading(true)
    setError(null)
    try {
      const currentSession = await getCurrentSession()
      setUser(currentSession.user)
    } catch {
      setUser(null)
      setError('تعذر التحقق من جلستك. يرجى المحاولة مجدداً.')
    } finally {
      setIsLoading(false)
    }
  }, [])

  useEffect(() => {
    let active = true
    void getCurrentSession()
      .then((currentSession) => {
        if (active) setUser(currentSession.user)
      })
      .catch(() => {
        if (active) {
          setUser(null)
          setError('تعذر التحقق من جلستك. يرجى المحاولة مجدداً.')
        }
      })
      .finally(() => {
        if (active) setIsLoading(false)
      })

    return () => {
      active = false
    }
  }, [])

  useEffect(() => {
    function handleUnauthorized() {
      clearCsrfToken()
      setUser(null)
      void refreshSession()
    }

    window.addEventListener('haseen:unauthorized', handleUnauthorized)
    return () =>
      window.removeEventListener('haseen:unauthorized', handleUnauthorized)
  }, [refreshSession])

  const login = useCallback(async (email: string, password: string) => {
    const authenticatedUser = await loginRequest(email, password)
    setUser(authenticatedUser)
    setError(null)
  }, [])

  const logout = useCallback(async () => {
    await logoutRequest()
    setUser(null)
    setError(null)
    void refreshSession()
  }, [refreshSession])

  const value = useMemo(
    () => ({ user, isLoading, error, refreshSession, login, logout }),
    [user, isLoading, error, refreshSession, login, logout],
  )

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}
