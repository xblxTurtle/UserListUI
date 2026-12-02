// The real route table with each auth state. The guards themselves are tested in src/auth/.
import { ApolloClient, ApolloLink, InMemoryCache } from '@apollo/client'
import { ApolloProvider } from '@apollo/client/react'
import { MemoryRouter } from 'react-router'
import { throwError } from 'rxjs'
import { describe, expect, test } from 'vitest'
import { page } from 'vitest/browser'
import { render } from 'vitest-browser-react'
import App from './App.tsx'
import type { Auth } from './auth/AuthContext.ts'
import { AuthContext } from './auth/AuthContext.ts'
import { fakeAuth, loggedOut } from './test/auth.ts'
import './index.css'

/** Renders the app at the route in this auth state. The pages tested here send no requests, so any request fails. */
function renderApp(auth: Auth, route: string) {
  const link = new ApolloLink(() => throwError(() => new Error('No requests expected')))
  const client = new ApolloClient({ link, cache: new InMemoryCache() })
  return render(
    <ApolloProvider client={client}>
      <AuthContext value={auth}>
        <MemoryRouter initialEntries={[route]}>
          <App />
        </MemoryRouter>
      </AuthContext>
    </ApolloProvider>,
  )
}

const loginForm = () => page.getByRole('heading', { level: 1, name: 'Log in' })

describe('logged out', () => {
  test.each(['/', '/users', '/about', '/no-such-page'])(
    '%s shows the login form inside the layout',
    async (route) => {
      await renderApp(loggedOut(), route)

      await expect.element(loginForm()).toBeVisible()
      await expect.element(page.getByRole('textbox', { name: /^Username/ })).toBeVisible()
      await expect.element(page.getByRole('banner')).toBeVisible()
    },
  )

  test('/login shows the login form', async () => {
    await renderApp(loggedOut(), '/login')

    await expect.element(loginForm()).toBeVisible()
  })
})

describe('logged in', () => {
  test('/login sends the user to the home page', async () => {
    await renderApp(fakeAuth(), '/login')

    await expect.element(page.getByRole('heading', { level: 1, name: 'Welcome' })).toBeVisible()
    await expect.element(loginForm()).not.toBeInTheDocument()
  })

  test.each([
    ['/', 'Welcome'],
    ['/about', 'About'],
    ['/no-such-page', 'Page not found'],
  ])('%s shows its page', async (route, heading) => {
    await renderApp(fakeAuth(), route)

    await expect.element(page.getByRole('heading', { level: 1, name: heading })).toBeVisible()
  })
})

test.each([
  ['logged out', loggedOut(), '/'],
  ['logged in', fakeAuth(), '/login'],
])('never shows a session check spinner (%s at %s)', async (_label, auth, route) => {
  await renderApp(auth, route)

  await expect.element(page.getByRole('heading', { level: 1 })).toBeVisible()
  await expect.element(page.getByRole('progressbar', { name: 'Checking your session' })).not.toBeInTheDocument()
})
