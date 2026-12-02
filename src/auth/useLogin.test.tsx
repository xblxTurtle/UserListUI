// useLogin inside the real providers (AuthProvider > AppApolloProvider), with fetch stubbed and the real
// localStorage: the Login request it sends, and how every response maps to a result and to the auth state.
import { StrictMode, type ReactNode } from 'react'
import { afterEach, describe, expect, test, vi } from 'vitest'
import { renderHook } from 'vitest-browser-react'
import AppApolloProvider from '../apollo/AppApolloProvider.tsx'
import { fakeToken } from '../test/auth.ts'
import AuthProvider from './AuthProvider.tsx'
import { TOKEN_STORAGE_KEY } from './token.ts'
import { useAuth } from './useAuth.ts'
import { useLogin } from './useLogin.ts'

type Handler = () => Promise<Response>

/** A GraphQL request as the stubbed server received it. */
type Sent = {
  method: string
  url: URL
  contentType: string | null
  operationName: string
  query: string
  variables: Record<string, unknown>
}

const raw = (status: number, body: string): Handler => () =>
  Promise.resolve(new Response(body, { status, headers: { 'Content-Type': 'application/json' } }))
const json = (status: number, body: unknown) => raw(status, JSON.stringify(body))
const networkError: Handler = () => Promise.reject(new TypeError('Failed to fetch'))

const ADA_TOKEN = fakeToken('ada')
const loginOk = (username: string, token: string) =>
  json(200, { data: { login: { __typename: 'LoginResult', username, token } } })
const wrongCredentials = json(401, {
  data: null,
  errors: [{ message: 'Invalid username or password', extensions: { code: 'UNAUTHENTICATED' } }],
})

/** A response the test sends by hand, to act while the request is still in flight. */
function deferred() {
  let send: (response: Response) => void = () => {}
  const handler: Handler = () => new Promise((resolve) => (send = resolve))
  return { handler, send: (respond: Handler) => respond().then(send) }
}

/** Stubs fetch. Login goes to the handler; every request is recorded, and any other one fails. */
function stubServer(login: Handler) {
  const sent: Sent[] = []
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
    const request = new Request(input, init)
    const body = (await request.clone().json()) as Omit<Sent, 'method' | 'url' | 'contentType'>
    sent.push({
      method: request.method,
      url: new URL(request.url),
      contentType: request.headers.get('Content-Type'),
      ...body,
    })
    if (body.operationName === 'Login') return login()
    throw new Error(`Unexpected operation: ${body.operationName}`)
  })
  return { sent }
}

const wrapper = ({ children }: { children: ReactNode }) => (
  <StrictMode>
    <AuthProvider>
      <AppApolloProvider>{children}</AppApolloProvider>
    </AuthProvider>
  </StrictMode>
)

/** Renders useLogin next to useAuth, so a test can log in and look at the state. */
const renderLogin = () => renderHook(() => ({ login: useLogin(), auth: useAuth() }), { wrapper })

const LOGGED_OUT = { isAuthenticated: false, username: null }
const storedToken = () => localStorage.getItem(TOKEN_STORAGE_KEY)

afterEach(() => {
  localStorage.clear()
  vi.restoreAllMocks()
})

test('POSTs the Login mutation to /graphql with the credentials as variables, once', async () => {
  const server = stubServer(loginOk('ada', ADA_TOKEN))
  const { result } = await renderLogin()

  await result.current.login('ada', 'secret')

  expect(server.sent).toHaveLength(1)
  const [request] = server.sent
  expect(request.operationName).toBe('Login')
  expect(request.method).toBe('POST')
  expect(request.url.origin).toBe(location.origin)
  expect(request.url.pathname).toBe('/graphql')
  expect(request.contentType).toMatch(/^application\/json/)
  expect(request.variables).toEqual({ username: 'ada', password: 'secret' })
  // The credentials travel as variables only, never inside the query text.
  expect(request.query).not.toContain('secret')
  expect(request.query).toMatch(/\btoken\b/)
})

test('success stores the token through AuthContext and logs in with the username in it', async () => {
  stubServer(loginOk('ada', ADA_TOKEN))
  const { result } = await renderLogin()

  expect(await result.current.login('someone-else', 'secret')).toEqual({ ok: true })

  expect(storedToken()).toBe(ADA_TOKEN)
  await vi.waitFor(() =>
    expect(result.current.auth).toMatchObject({ isAuthenticated: true, username: 'ada' }),
  )
})

test('a 401 returns invalid-credentials, stores nothing and stays logged out', async () => {
  stubServer(wrongCredentials)
  const { result } = await renderLogin()

  expect(await result.current.login('ada', 'wrong')).toEqual({ ok: false, error: 'invalid-credentials' })

  expect(storedToken()).toBeNull()
  expect(result.current.auth).toMatchObject(LOGGED_OUT)
})

test('a 401 from the real server (which answers in the format the client asks for) is invalid-credentials too', async () => {
  // Apollo Server answers in application/graphql-response+json when the request accepts it, and Apollo
  // Client reads such a 401 as GraphQL errors without the status. The client must not ask for it.
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
    const request = new Request(input, init)
    const type = request.headers.get('Accept')?.includes('application/graphql-response+json')
      ? 'application/graphql-response+json; charset=utf-8'
      : 'application/json; charset=utf-8'
    const body = { data: null, errors: [{ message: 'Invalid username or password', extensions: { code: 'UNAUTHENTICATED' } }] }
    return new Response(JSON.stringify(body), { status: 401, headers: { 'Content-Type': type } })
  })
  const { result } = await renderLogin()

  expect(await result.current.login('ada', 'wrong')).toEqual({ ok: false, error: 'invalid-credentials' })
})

test('a network error returns network', async () => {
  stubServer(networkError)
  const { result } = await renderLogin()

  await expect(result.current.login('ada', 'secret')).resolves.toEqual({ ok: false, error: 'network' })
})

test.each([
  ['a 400', json(400, { errors: [{ message: 'Variable "$password" of required type "String!" was not provided.' }] })],
  ['a 500', json(500, { errors: [{ message: 'boom' }] })],
  ['a 502 from the proxy with a non-JSON body', raw(502, 'Bad Gateway')],
  ['a 200 with a GraphQL error', json(200, { data: null, errors: [{ message: 'boom' }] })],
  ['a 200 without login data', json(200, { data: {} })],
  ['a 200 with a body that is not JSON', raw(200, 'not json')],
  ['a 200 with a token that holds no username', loginOk('ada', 'not-a-jwt')],
])('%s returns server, stores nothing, never rejects', async (_label, handler) => {
  stubServer(handler)
  const { result } = await renderLogin()

  await expect(result.current.login('ada', 'secret')).resolves.toEqual({ ok: false, error: 'server' })
  expect(storedToken()).toBeNull()
  expect(result.current.auth).toMatchObject(LOGGED_OUT)
})

describe('with an existing session', () => {
  test.each([
    ['a 401', wrongCredentials],
    ['a network error', networkError],
    ['a 500', json(500, { errors: [{ message: 'boom' }] })],
  ])('%s leaves it as it is', async (_label, handler) => {
    stubServer(handler)
    localStorage.setItem(TOKEN_STORAGE_KEY, ADA_TOKEN)
    const { result } = await renderLogin()

    await result.current.login('ada', 'secret')

    expect(storedToken()).toBe(ADA_TOKEN)
    expect(result.current.auth).toMatchObject({ isAuthenticated: true, username: 'ada' })
  })
})

test('does not log in before the response arrives', async () => {
  const login = deferred()
  stubServer(login.handler)
  const { result } = await renderLogin()

  const pending = result.current.login('ada', 'secret')
  await new Promise((resolve) => setTimeout(resolve, 20))
  expect(result.current.auth).toMatchObject(LOGGED_OUT)

  await login.send(loginOk('ada', ADA_TOKEN))
  await pending
  await vi.waitFor(() => expect(result.current.auth.isAuthenticated).toBe(true))
})
