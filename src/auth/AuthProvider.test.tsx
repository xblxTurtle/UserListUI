// AuthProvider with the real localStorage: it reads the token once on mount, and saveToken and logout
// change its state and localStorage together. Login itself is tested in useLogin.test.tsx.
import { StrictMode, type ReactNode } from 'react'
import { afterEach, describe, expect, test, vi } from 'vitest'
import { renderHook } from 'vitest-browser-react'
import { fakeToken } from '../test/auth.ts'
import AuthProvider from './AuthProvider.tsx'
import { TOKEN_STORAGE_KEY } from './token.ts'
import { useAuth } from './useAuth.ts'

const wrapper = ({ children }: { children: ReactNode }) => (
  <StrictMode>
    <AuthProvider>{children}</AuthProvider>
  </StrictMode>
)

const renderAuth = () => renderHook(() => useAuth(), { wrapper })

const ADA_TOKEN = fakeToken('ada')
const LOGGED_OUT = { isAuthenticated: false, username: null }
const storedToken = () => localStorage.getItem(TOKEN_STORAGE_KEY)

afterEach(() => {
  localStorage.clear()
  vi.restoreAllMocks()
})

describe('on mount', () => {
  test('is logged out when no token is stored', async () => {
    const { result } = await renderAuth()

    expect(result.current).toMatchObject(LOGGED_OUT)
  })

  test('is logged in at once, with the username from the stored token', async () => {
    localStorage.setItem(TOKEN_STORAGE_KEY, ADA_TOKEN)

    const { result } = await renderAuth()

    expect(result.current).toMatchObject({ isAuthenticated: true, username: 'ada' })
  })

  test('trusts an expired token until the server answers 401', async () => {
    localStorage.setItem(TOKEN_STORAGE_KEY, fakeToken('ada', { exp: 1 }))

    const { result } = await renderAuth()

    expect(result.current).toMatchObject({ isAuthenticated: true, username: 'ada' })
  })

  test.each([
    ['not a JWT', 'garbage'],
    ['a JWT without a username', 'x.eyJleHAiOjF9.y'],
  ])('is logged out, and removes the token, when the stored token is %s', async (_label, token) => {
    localStorage.setItem(TOKEN_STORAGE_KEY, token)

    const { result } = await renderAuth()

    expect(result.current).toMatchObject(LOGGED_OUT)
    expect(storedToken()).toBeNull()
  })

  test('is logged out, and never throws, when localStorage is unavailable', async () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new DOMException('denied', 'SecurityError')
    })

    const { result } = await renderAuth()

    expect(result.current).toMatchObject(LOGGED_OUT)
  })

  test('has no loading state: the answer is known on the first render', async () => {
    const { result } = await renderAuth()

    expect(result.current).not.toHaveProperty('isLoading')
  })
})

describe('reads localStorage only on mount', () => {
  test('does not read it again on later renders, saveToken or logout', async () => {
    const getItem = vi.spyOn(Storage.prototype, 'getItem')
    const { result, rerender } = await renderAuth()
    const readsOnMount = getItem.mock.calls.length
    expect(readsOnMount).toBeGreaterThan(0)

    await rerender()
    result.current.saveToken(ADA_TOKEN)
    await vi.waitFor(() => expect(result.current.isAuthenticated).toBe(true))
    result.current.logout()
    await vi.waitFor(() => expect(result.current.isAuthenticated).toBe(false))

    expect(getItem.mock.calls.length).toBe(readsOnMount)
  })

  test('ignores a token written to localStorage by anything else after mount', async () => {
    const { result, rerender } = await renderAuth()

    localStorage.setItem(TOKEN_STORAGE_KEY, ADA_TOKEN)
    await rerender()

    expect(result.current).toMatchObject(LOGGED_OUT)
  })
})

describe('saveToken', () => {
  test('stores the token in localStorage and logs in with the username in it', async () => {
    const { result } = await renderAuth()

    result.current.saveToken(ADA_TOKEN)

    expect(storedToken()).toBe(ADA_TOKEN)
    await vi.waitFor(() => expect(result.current).toMatchObject({ isAuthenticated: true, username: 'ada' }))
  })

  test('writes localStorage straight away, so a request sent before the next render carries the token', async () => {
    const { result } = await renderAuth()
    const { saveToken } = result.current

    saveToken(ADA_TOKEN)

    expect(storedToken()).toBe(ADA_TOKEN)
  })
})

describe('logout', () => {
  test('logs the user out and removes the token from localStorage', async () => {
    localStorage.setItem(TOKEN_STORAGE_KEY, ADA_TOKEN)
    const { result } = await renderAuth()
    const { logout } = result.current

    logout()

    expect(storedToken()).toBeNull()
    await vi.waitFor(() => expect(result.current).toMatchObject(LOGGED_OUT))
  })
})

test('saveToken and logout keep the same functions across renders', async () => {
  const { result } = await renderAuth()
  const first = result.current

  first.saveToken(ADA_TOKEN)
  await vi.waitFor(() => expect(result.current.isAuthenticated).toBe(true))

  expect(result.current.saveToken).toBe(first.saveToken)
  expect(result.current.logout).toBe(first.logout)
})

test('has no getToken: the Apollo client reads the token with readToken()', async () => {
  const { result } = await renderAuth()

  expect(result.current).not.toHaveProperty('getToken')
})

test('useAuth throws outside AuthProvider', async () => {
  const { result } = await renderHook(() => {
    try {
      useAuth()
      return null
    } catch (error) {
      return error
    }
  })

  expect(result.current).toBeInstanceOf(Error)
})
