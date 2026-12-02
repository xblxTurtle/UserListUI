import { ApolloClient, ApolloLink, InMemoryCache } from '@apollo/client'
import { ApolloProvider } from '@apollo/client/react'
import type { ReactNode } from 'react'
import { MemoryRouter } from 'react-router'
import { throwError } from 'rxjs'
import { describe, expect, test, vi } from 'vitest'
import { page } from 'vitest/browser'
import { render } from 'vitest-browser-react'
import type { Auth } from '../auth/AuthContext.ts'
import { AuthContext } from '../auth/AuthContext.ts'
import { fakeAuth, loggedOut } from '../test/auth.ts'
import { GET_USERS } from '../users/queries.ts'
import Header from './Header.tsx'

const navLabels = ['Home', 'Users', 'About']

/** A client that sends nothing (any request fails), so a test can put data in its cache and look at it. */
const newClient = () =>
  new ApolloClient({
    link: new ApolloLink(() => throwError(() => new Error('No requests expected'))),
    cache: new InMemoryCache(),
  })

function tree(auth: Auth, client: ApolloClient, children: ReactNode = <Header />) {
  return (
    <ApolloProvider client={client}>
      <AuthContext value={auth}>
        <MemoryRouter>{children}</MemoryRouter>
      </AuthContext>
    </ApolloProvider>
  )
}

async function renderHeader(auth: Auth, width: number, client = newClient()) {
  await page.viewport(width, 800)
  return render(tree(auth, client))
}

const title = () => page.getByRole('link', { name: 'User List' })
const menuButton = () => page.getByRole('button', { name: 'open navigation menu' })
const navLink = (label: string) => page.getByRole('link', { name: label, exact: true })
const logoutButton = () => page.getByRole('button', { name: 'Log out', exact: true })

describe('desktop (sm and up)', () => {
  test('shows the nav links to a logged-in user', async () => {
    await renderHeader(fakeAuth(), 900)

    for (const label of navLabels) await expect.element(navLink(label)).toBeVisible()
  })

  test('hides the nav when logged out, but keeps the title', async () => {
    await renderHeader(loggedOut(), 900)

    await expect.element(title()).toBeVisible()
    for (const label of navLabels) await expect.element(navLink(label)).not.toBeInTheDocument()
    await expect.element(page.getByRole('navigation')).not.toBeInTheDocument()
  })
})

describe('mobile (below sm)', () => {
  test('shows the menu button to a logged-in user, and it opens the nav', async () => {
    await renderHeader(fakeAuth(), 375)

    await menuButton().click()

    for (const label of navLabels) await expect.element(navLink(label)).toBeVisible()
  })

  test('hides the menu button when logged out, but keeps the title', async () => {
    await renderHeader(loggedOut(), 375)

    await expect.element(title()).toBeVisible()
    await expect.element(menuButton()).not.toBeInTheDocument()
  })
})

test('shows the nav once the user logs in', async () => {
  const { rerender } = await renderHeader(loggedOut(), 900)
  await expect.element(navLink('Users')).not.toBeInTheDocument()

  await rerender(tree(fakeAuth(), newClient()))

  await expect.element(navLink('Users')).toBeVisible()
})

describe('the Log out button', () => {
  test.each([
    ['desktop', 900],
    ['mobile', 375],
  ])('shows to a logged-in user on %s, in the app bar itself (not in the nav or the drawer)', async (_label, width) => {
    await renderHeader(fakeAuth(), width)

    await expect.element(logoutButton()).toBeVisible()
    expect(logoutButton().element().closest('header')).not.toBeNull()
    expect(logoutButton().element().closest('nav')).toBeNull()
  })

  test.each([
    ['desktop', 900],
    ['mobile', 375],
  ])('is hidden when logged out on %s', async (_label, width) => {
    await renderHeader(loggedOut(), width)

    await expect.element(title()).toBeVisible()
    await expect.element(logoutButton()).not.toBeInTheDocument()
  })

  test.each([
    ['desktop', 900],
    ['mobile', 375],
  ])('sits in the right corner on %s, after everything else in the bar', async (_label, width) => {
    await renderHeader(fakeAuth(), width)
    await expect.element(logoutButton()).toBeVisible()

    const button = logoutButton().element().getBoundingClientRect()
    const bar = page.getByRole('banner').element().getBoundingClientRect()
    // Within the toolbar's end padding of the right edge.
    expect(bar.right - button.right).toBeLessThanOrEqual(32)
    for (const link of page.getByRole('banner').getByRole('link').elements()) {
      expect(link.getBoundingClientRect().right).toBeLessThanOrEqual(button.left)
    }
  })

  test('looks different from the nav links: outlined, with an icon', async () => {
    await renderHeader(fakeAuth(), 900)
    await expect.element(logoutButton()).toBeVisible()

    const button = logoutButton().element()
    const link = navLink('Users').element()
    expect(getComputedStyle(button).borderStyle).toBe('solid')
    expect(getComputedStyle(link).borderStyle).not.toBe('solid')
    expect(button.querySelector('svg')).not.toBeNull()
    expect(link.querySelector('svg')).toBeNull()
  })

  test('logs out once when clicked', async () => {
    const logout = vi.fn()
    await renderHeader({ ...fakeAuth(), logout }, 900)

    await logoutButton().click()

    expect(logout).toHaveBeenCalledOnce()
  })

  test('also clears the Apollo cache, so the previous user data is gone', async () => {
    const client = newClient()
    client.writeQuery({ query: GET_USERS, data: { users: [] } })
    await renderHeader(fakeAuth(), 900, client)

    await logoutButton().click()

    await vi.waitFor(() => expect(client.readQuery({ query: GET_USERS })).toBeNull())
  })
})
