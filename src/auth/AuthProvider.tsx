import { useCallback, useMemo, useState, type ReactNode } from 'react'
import { AuthContext, type Auth } from './AuthContext.ts'
import { readToken, TOKEN_STORAGE_KEY, usernameFromToken } from './token.ts'

/**
 * The token stored by an earlier visit, or null. A stored token without a username can't be used, so
 * it is removed (the Apollo client would otherwise keep sending it).
 */
function initialToken(): string | null {
  const token = readToken()
  if (token === null || usernameFromToken(token) !== null) return token
  localStorage.removeItem(TOKEN_STORAGE_KEY)
  return null
}

/**
 * Provides `useAuth`. It owns the token and is the only code that writes localStorage: it reads the
 * token once, on mount, and `saveToken` and `logout` change its state and localStorage together.
 * They write localStorage synchronously, so the Apollo client (which reads it with `readToken` for
 * every request) sees the change before any component re-renders. It sits outside the ApolloProvider,
 * because the client needs `logout`.
 */
function AuthProvider({ children }: { children: ReactNode }) {
  const [token, setToken] = useState(initialToken)

  const saveToken = useCallback((newToken: string) => {
    localStorage.setItem(TOKEN_STORAGE_KEY, newToken)
    setToken(newToken)
  }, [])

  const logout = useCallback(() => {
    localStorage.removeItem(TOKEN_STORAGE_KEY)
    setToken(null)
  }, [])

  const auth = useMemo<Auth>(() => {
    const username = token === null ? null : usernameFromToken(token)
    return { isAuthenticated: username !== null, username, saveToken, logout }
  }, [token, saveToken, logout])

  return <AuthContext value={auth}>{children}</AuthContext>
}

export default AuthProvider
