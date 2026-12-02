/**
 * Where the JWT from the login mutation is kept. Only AuthProvider writes it (`saveToken`, `logout`);
 * anything may read it with `readToken`.
 */
export const TOKEN_STORAGE_KEY = 'userlist.token'

/**
 * The stored token, read from localStorage on every call, or null. Also null when localStorage is
 * unavailable (blocked by the browser). The Apollo client calls it for every request; AuthProvider
 * calls it once, on mount.
 */
export function readToken(): string | null {
  try {
    return localStorage.getItem(TOKEN_STORAGE_KEY)
  } catch {
    return null
  }
}

/**
 * The username (`sub`) in a JWT's payload, or null if the token isn't a JWT with a string `sub`. It
 * only decodes, without checking the signature or the expiry: the server verifies every request, and
 * answers 401 for a bad or expired token.
 */
export function usernameFromToken(token: string): string | null {
  try {
    const payload = token.split('.')[1]
    if (!payload) return null
    const base64 = payload.replace(/-/g, '+').replace(/_/g, '/')
    const bytes = Uint8Array.from(atob(base64), (char) => char.charCodeAt(0))
    const { sub } = (JSON.parse(new TextDecoder().decode(bytes)) ?? {}) as { sub?: unknown }
    return typeof sub === 'string' ? sub : null
  } catch {
    return null
  }
}
