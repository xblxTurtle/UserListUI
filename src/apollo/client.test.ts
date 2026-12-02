import { afterEach, describe, expect, test, vi } from 'vitest'
import { LOGIN } from '../auth/queries.ts'
import { TOKEN_STORAGE_KEY } from '../auth/token.ts'
import { fakeToken } from '../test/auth.ts'
import type { GetUsersQuery } from '../types/__generated__/graphql.ts'
import { GET_USERS } from '../users/queries.ts'
import { createApolloClient } from './client.ts'

type Client = ReturnType<typeof createApolloClient>

const users: GetUsersQuery['users'] = [
  {
    __typename: 'User',
    id: 'id-1',
    firstName: 'Ada',
    lastName: 'Lovelace',
    email: 'ada@example.com',
    role: 'admin',
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  },
]

const json = (status: number, body: unknown) => () =>
  Promise.resolve(
    new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } }),
  )
const UNAUTHENTICATED = {
  data: null,
  errors: [{ message: 'Not logged in', extensions: { code: 'UNAUTHENTICATED' } }],
}
const ADA_TOKEN = fakeToken('ada')

/**
 * Stubs fetch with one response for every request, and records each request's path and Authorization
 * and Accept headers. `respond` gets the request, for responses that depend on it.
 */
function stubFetch(respond: (request: Request) => Promise<Response>) {
  const requests: { path: string; authorization: string | null; accept: string | null }[] = []
  vi.spyOn(globalThis, 'fetch').mockImplementation((input, init) => {
    const request = new Request(input, init)
    requests.push({
      path: new URL(request.url).pathname,
      authorization: request.headers.get('Authorization'),
      accept: request.headers.get('Accept'),
    })
    return respond(request)
  })
  return requests
}

/**
 * Answers like Apollo Server: in `application/graphql-response+json` when the request's Accept header
 * allows it, else in `application/json`. Apollo Client reads a non-2xx graphql-response+json body as
 * GraphQL errors, without the status, so this is what catches a client that asks for that format.
 */
const likeApolloServer = (status: number, body: unknown) => (request: Request) => {
  const type = request.headers.get('Accept')?.includes('application/graphql-response+json')
    ? 'application/graphql-response+json; charset=utf-8'
    : 'application/json; charset=utf-8'
  return Promise.resolve(new Response(JSON.stringify(body), { status, headers: { 'Content-Type': type } }))
}

/** A client as AppApolloProvider builds it, with `token` in localStorage (null for none). */
function clientWith(token: string | null) {
  if (token !== null) localStorage.setItem(TOKEN_STORAGE_KEY, token)
  const onUnauthorized = vi.fn()
  const client = createApolloClient({ onUnauthorized })
  return { client, onUnauthorized }
}

/** A logged-in client whose cache already holds the users list, as after a successful load. */
function loggedInClient() {
  const result = clientWith(ADA_TOKEN)
  result.client.writeQuery({ query: GET_USERS, data: { users } })
  return result
}

const queryFromNetwork = (client: Client) =>
  client.query({ query: GET_USERS, fetchPolicy: 'network-only' }).catch((error: unknown) => error)

const cachedUsers = (client: Client) => client.readQuery({ query: GET_USERS })?.users ?? null
afterEach(() => {
  localStorage.clear()
  vi.restoreAllMocks()
})

test('asks for plain JSON, so an error status reaches the client as a ServerError with its status code', async () => {
  const requests = stubFetch(json(200, { data: { users } }))

  await queryFromNetwork(loggedInClient().client)

  expect(requests[0].accept).toBe('application/json')
})

test('sends GraphQL to /graphql on the app origin', async () => {
  const requests = stubFetch(json(200, { data: { users } }))

  await queryFromNetwork(loggedInClient().client)

  expect(requests.map((r) => r.path)).toEqual(['/graphql'])
})

describe('the Authorization header', () => {
  test('carries the token stored in localStorage as Bearer', async () => {
    const requests = stubFetch(json(200, { data: { users } }))

    await queryFromNetwork(loggedInClient().client)

    expect(requests[0].authorization).toBe(`Bearer ${ADA_TOKEN}`)
  })

  test('is left out when no token is stored', async () => {
    const requests = stubFetch(json(200, { data: { users } }))

    await queryFromNetwork(clientWith(null).client)

    expect(requests[0].authorization).toBeNull()
  })

  test('reads localStorage for each request, so a token saved after the client was made is sent', async () => {
    const requests = stubFetch(json(200, { data: { users } }))
    const { client } = clientWith(null)

    localStorage.setItem(TOKEN_STORAGE_KEY, ADA_TOKEN)
    await queryFromNetwork(client)

    expect(requests[0].authorization).toBe(`Bearer ${ADA_TOKEN}`)
  })

  test('is left out again once the token is removed', async () => {
    const requests = stubFetch(json(200, { data: { users } }))
    const { client } = loggedInClient()

    localStorage.removeItem(TOKEN_STORAGE_KEY)
    await queryFromNetwork(client)

    expect(requests[0].authorization).toBeNull()
  })

  test('never writes to localStorage: only AuthProvider does', async () => {
    stubFetch(json(401, UNAUTHENTICATED))
    const { client } = loggedInClient()
    const setItem = vi.spyOn(Storage.prototype, 'setItem')
    const removeItem = vi.spyOn(Storage.prototype, 'removeItem')

    await queryFromNetwork(client)

    expect(setItem).not.toHaveBeenCalled()
    expect(removeItem).not.toHaveBeenCalled()
  })
})

describe('a 401 response', () => {
  test('calls onUnauthorized once (AuthContext logout)', async () => {
    stubFetch(json(401, UNAUTHENTICATED))
    const { client, onUnauthorized } = loggedInClient()

    await queryFromNetwork(client)

    expect(onUnauthorized).toHaveBeenCalledOnce()
  })

  test('clears the cache, so the previous user data is gone', async () => {
    stubFetch(json(401, UNAUTHENTICATED))
    const { client } = loggedInClient()
    expect(cachedUsers(client)).toHaveLength(1)

    await queryFromNetwork(client)

    await vi.waitFor(() => expect(cachedUsers(client)).toBeNull())
  })

  test('from the real server (which answers in the format the client asks for) logs out too', async () => {
    stubFetch(likeApolloServer(401, UNAUTHENTICATED))
    const { client, onUnauthorized } = loggedInClient()

    await queryFromNetwork(client)

    expect(onUnauthorized).toHaveBeenCalledOnce()
    await vi.waitFor(() => expect(cachedUsers(client)).toBeNull())
  })

  test('still fails the query', async () => {
    stubFetch(json(401, UNAUTHENTICATED))

    expect(await queryFromNetwork(loggedInClient().client)).toBeInstanceOf(Error)
  })

  test('from Login (wrong credentials) does not log out and leaves the cache alone', async () => {
    stubFetch(json(401, { data: null, errors: [{ message: 'Invalid username or password' }] }))
    const { client, onUnauthorized } = loggedInClient()

    await client.mutate({ mutation: LOGIN, variables: { username: 'ada', password: 'wrong' } }).catch(() => {})

    expect(onUnauthorized).not.toHaveBeenCalled()
    expect(cachedUsers(client)).toHaveLength(1)
  })
})

describe('other responses leave the session and the cache alone', () => {
  test.each([
    ['200 with data', json(200, { data: { users } })],
    ['500', json(500, { errors: [{ message: 'boom' }] })],
    ['403', json(403, { errors: [{ message: 'Forbidden' }] })],
    ['200 with an UNAUTHENTICATED GraphQL error (only the status counts)', json(200, UNAUTHENTICATED)],
    ['a network error', () => Promise.reject(new TypeError('Failed to fetch'))],
  ])('%s', async (_label, respond) => {
    stubFetch(respond)
    const { client, onUnauthorized } = loggedInClient()

    await queryFromNetwork(client)

    expect(onUnauthorized).not.toHaveBeenCalled()
    expect(cachedUsers(client)).toHaveLength(1)
  })
})
