// End to end in the browser: the real AuthProvider, AppApolloProvider and routes, with fetch stubbed
// and the real localStorage.
import { StrictMode } from 'react'
import { MemoryRouter, useLocation } from 'react-router'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { page } from 'vitest/browser'
import { render } from 'vitest-browser-react'
import App from '../App.tsx'
import AuthProvider from '../auth/AuthProvider.tsx'
import { TOKEN_STORAGE_KEY } from '../auth/token.ts'
import { fakeToken } from '../test/auth.ts'
import AppApolloProvider from './AppApolloProvider.tsx'
import '../index.css'

const json = (status: number, body: unknown) =>
  Promise.resolve(
    new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } }),
  )
const UNAUTHENTICATED = {
  data: null,
  errors: [{ message: 'Not logged in', extensions: { code: 'UNAUTHENTICATED' } }],
}
const ADA_TOKEN = fakeToken('ada')

/** /graphql answers with `graphql`. Records each request's path and Authorization header. */
function stubServer(graphql: () => Promise<Response>) {
  const requests: { path: string; authorization: string | null }[] = []
  vi.spyOn(globalThis, 'fetch').mockImplementation((input, init) => {
    const request = new Request(input, init)
    const { pathname } = new URL(request.url)
    requests.push({ path: pathname, authorization: request.headers.get('Authorization') })
    if (pathname === '/graphql') return graphql()
    return Promise.reject(new Error(`Unexpected request: ${pathname}`))
  })
  return requests
}

function PathProbe() {
  return <p data-testid="path">{useLocation().pathname}</p>
}

function renderApp(route: string) {
  return render(
    <StrictMode>
      <AuthProvider>
        <AppApolloProvider>
          <MemoryRouter initialEntries={[route]}>
            <App />
            <PathProbe />
          </MemoryRouter>
        </AppApolloProvider>
      </AuthProvider>
    </StrictMode>,
  )
}

// Logged in as ada from an earlier visit. Desktop width, so the header shows its nav links inline.
beforeEach(async () => {
  localStorage.setItem(TOKEN_STORAGE_KEY, ADA_TOKEN)
  await page.viewport(1200, 800)
})

afterEach(() => {
  localStorage.clear()
  vi.restoreAllMocks()
})

test('a stored token logs the user in without a request, and is sent with the page queries', async () => {
  const requests = stubServer(() => json(200, { data: { users: [] } }))

  await renderApp('/users')

  await expect.element(page.getByRole('heading', { level: 1, name: 'Users' })).toBeVisible()
  await expect.element(page.getByRole('link', { name: 'Users', exact: true })).toBeVisible()
  expect(requests.length).toBeGreaterThan(0)
  expect(requests.every((r) => r.authorization === `Bearer ${ADA_TOKEN}`)).toBe(true)
})

test('a 401 from /graphql logs the user out, removes the token and sends them to /login', async () => {
  stubServer(() => json(401, UNAUTHENTICATED))

  await renderApp('/users')

  await expect.element(page.getByRole('heading', { level: 1, name: 'Log in' })).toBeVisible()
  await expect.element(page.getByTestId('path')).toHaveTextContent('/login')
  // Logged out: the header hides its nav.
  await expect.element(page.getByRole('link', { name: 'Users', exact: true })).not.toBeInTheDocument()
  expect(localStorage.getItem(TOKEN_STORAGE_KEY)).toBeNull()
})

test('a 500 from /graphql keeps the user logged in on the page', async () => {
  stubServer(() => json(500, { errors: [{ message: 'boom' }] }))

  await renderApp('/users')

  await expect.element(page.getByRole('button', { name: /retry/i })).toBeVisible()
  await expect.element(page.getByTestId('path')).toHaveTextContent('/users')
  await expect.element(page.getByRole('link', { name: 'Users', exact: true })).toBeVisible()
  expect(localStorage.getItem(TOKEN_STORAGE_KEY)).toBe(ADA_TOKEN)
})

test('never calls the old REST routes', async () => {
  const requests = stubServer(() => json(401, UNAUTHENTICATED))

  await renderApp('/users')
  await expect.element(page.getByTestId('path')).toHaveTextContent('/login')

  expect(requests.length).toBeGreaterThan(0)
  expect(requests.every((r) => r.path === '/graphql')).toBe(true)
})

test('Log out removes the token and sends the user to /login, without a request', async () => {
  const requests = stubServer(() => json(200, { data: { users: [] } }))
  await renderApp('/users')
  await expect.element(page.getByRole('heading', { level: 1, name: 'Users' })).toBeVisible()
  const sentBefore = requests.length

  await page.getByRole('button', { name: 'Log out', exact: true }).click()

  await expect.element(page.getByRole('heading', { level: 1, name: 'Log in' })).toBeVisible()
  await expect.element(page.getByTestId('path')).toHaveTextContent('/login')
  await expect.element(page.getByRole('button', { name: 'Log out', exact: true })).not.toBeInTheDocument()
  await expect.element(page.getByRole('link', { name: 'Users', exact: true })).not.toBeInTheDocument()
  expect(localStorage.getItem(TOKEN_STORAGE_KEY)).toBeNull()
  // The server has no logout; at most a refetch without a token, which would answer 401.
  expect(requests.slice(sentBefore).every((r) => r.authorization === null)).toBe(true)
})
