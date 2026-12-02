import { afterEach, describe, expect, test, vi } from 'vitest'
import { fakeToken } from '../test/auth.ts'
import { readToken, TOKEN_STORAGE_KEY, usernameFromToken } from './token.ts'

afterEach(() => {
  localStorage.clear()
  vi.restoreAllMocks()
})

describe('readToken', () => {
  test('returns null when no token is stored', () => {
    expect(readToken()).toBeNull()
  })

  test('returns the stored token', () => {
    localStorage.setItem(TOKEN_STORAGE_KEY, 'stored-token')

    expect(readToken()).toBe('stored-token')
  })

  test('reads localStorage on every call, so it sees a token saved since the last one', () => {
    expect(readToken()).toBeNull()

    localStorage.setItem(TOKEN_STORAGE_KEY, 'new-token')

    expect(readToken()).toBe('new-token')
  })

  test('returns null, never throws, when localStorage is unavailable', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new DOMException('denied', 'SecurityError')
    })

    expect(readToken()).toBeNull()
  })

  test('never writes to localStorage', () => {
    const setItem = vi.spyOn(Storage.prototype, 'setItem')
    const removeItem = vi.spyOn(Storage.prototype, 'removeItem')

    localStorage.setItem(TOKEN_STORAGE_KEY, 'garbage')
    setItem.mockClear()
    readToken()

    expect(setItem).not.toHaveBeenCalled()
    expect(removeItem).not.toHaveBeenCalled()
  })
})

describe('usernameFromToken', () => {
  test('reads the username from the token payload (sub)', () => {
    expect(usernameFromToken(fakeToken('ada'))).toBe('ada')
  })

  test('reads usernames with non-ASCII characters', () => {
    const payload = btoa(String.fromCharCode(...new TextEncoder().encode(JSON.stringify({ sub: 'zoë' }))))
      .replace(/\+/g, '-')
      .replace(/\//g, '_')
      .replace(/=+$/, '')

    expect(usernameFromToken(`x.${payload}.y`)).toBe('zoë')
  })

  test('does not check the expiry: the server decides that', () => {
    expect(usernameFromToken(fakeToken('ada', { exp: 1 }))).toBe('ada')
  })

  test.each([
    ['an empty string', ''],
    ['not a JWT', 'not-a-jwt'],
    ['a payload that is not base64url JSON', 'a.%%%.c'],
    ['a payload without sub', `x.${btoa(JSON.stringify({ exp: 1 }))}.y`],
    ['a payload with a non-string sub', `x.${btoa(JSON.stringify({ sub: 42 }))}.y`],
    ['a payload that is JSON null', `x.${btoa('null')}.y`],
  ])('returns null for %s', (_label, token) => {
    expect(usernameFromToken(token)).toBeNull()
  })
})
