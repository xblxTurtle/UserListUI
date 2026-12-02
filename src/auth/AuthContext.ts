import { createContext } from 'react'

export type LoginError = 'invalid-credentials' | 'network' | 'server'

/** What `useLogin()`'s login resolves to. It never rejects. */
export type LoginOutcome = { ok: true } | { ok: false; error: LoginError }

export type Auth = {
  isAuthenticated: boolean
  /** The logged-in username (the token's `sub`), or null when logged out. */
  username: string | null
  /**
   * Stores the token (state and localStorage), which logs the user in. Called by `useLogin`. The
   * Apollo client reads the token from localStorage itself (`readToken`).
   */
  saveToken: (token: string) => void
  /**
   * Removes the token (state and localStorage): the state becomes logged out and `Protected` sends
   * the user to /login. The Apollo client calls it on any 401, after clearing its cache.
   */
  logout: () => void
}

/** Null outside `AuthProvider`. Read it with `useAuth`, which throws there instead. */
export const AuthContext = createContext<Auth | null>(null)
