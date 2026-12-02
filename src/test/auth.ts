// Shared helpers for tests that need a fixed auth state or a stored token.
import type { Auth } from '../auth/AuthContext.ts'

/**
 * A complete `useAuth()` value. Provide it with `<AuthContext value={fakeAuth(...)}>` to render in any
 * auth state without stubbing fetch. Logged in as `ada` by default; pass `username: null` for logged out.
 */
export function fakeAuth({ username = 'ada' }: { username?: string | null } = {}): Auth {
  return {
    isAuthenticated: username !== null,
    username,
    saveToken: () => {},
    logout: () => {},
  }
}

export const loggedOut = () => fakeAuth({ username: null })

const base64url = (value: unknown) =>
  btoa(JSON.stringify(value)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')

/**
 * A JWT shaped like the server's (`sub` is the username), with a fake signature: the app only reads the
 * payload, and the server is the one that verifies it. Expires 5 minutes from now unless `exp` says otherwise.
 */
export function fakeToken(username: string, { exp = Math.floor(Date.now() / 1000) + 300 } = {}): string {
  const iat = exp - 300
  return `${base64url({ alg: 'HS256' })}.${base64url({ sub: username, iat, exp })}.fake-signature`
}
