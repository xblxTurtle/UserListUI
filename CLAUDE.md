# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Overview

This is the frontend of a full-stack "user list" app: React 19, TypeScript, Vite, and MUI v9 (`@mui/material`) with Emotion for styling. The backend is the GraphQL server in the sibling `../UserListServer`, which is outside this repo. The UI talks to it through Apollo Client 4. Routing (react-router, declarative mode) and a responsive layout shell are in place. UsersPage shows the users in an MUI table with client-side pagination (the query returns the whole list), plus loading, error with retry, and empty states. HomePage and AboutPage are static text. LoginPage (`/login`) logs in through `useAuth().login`. `AuthProvider` (`src/auth/`) reads the stored token on mount and owns it; `useLogin()` logs in. Every page except `/login` requires a logged-in user.

## Commands

Node version is pinned in `.nvmrc` (v22.23.2).

- `npm run dev`: Vite dev server with HMR
- `npm run build`: `codegen:check`, then `tsc -b` type-check, then `vite build` to `dist/`
- `npm run codegen`: regenerate GraphQL types (after editing a query or `schema.graphql`)
- `npm run schema:pull`: refresh `schema.graphql` from a running server
- `npm run lint`: oxlint (config in `.oxlintrc.json`)
- `npm run preview`: serve the built `dist/`

- `npm test`: behavior tests (Vitest browser mode, Playwright, headless Chromium)
- `npm run test:vrt`: visual regression tests (Vitest browser mode, Playwright, headless Chromium)
- `npm run test:vrt:update`: regenerate all reference screenshots after an intentional UI change

## Behavior tests

- The `behavior` project in `vitest.config.ts` picks up `src/**/*.test.{ts,tsx}`, except `*.vrt.test.tsx`. Files sit next to their source, for example `src/pages/UsersPage.test.tsx`. Use `.ts` for tests with no JSX, such as `src/auth/token.test.ts`.
- They assert on the DOM and take no screenshots. Each test builds its own Apollo Client with a fake link, so it controls success, failure and timing.
- Do not assert on MUI propTypes warnings (for example "page is out of range"). React 19 ignores propTypes, so they never fire. Assert on what is rendered.

## Visual regression tests

- Config is in `vitest.config.ts` (the `vrt` project, merged with `vite.config.ts`). The project picks up `src/**/*.vrt.test.tsx`, one file per component or page, next to its source.
- Reference screenshots are written to `screenshots/`, mirroring `src/`. For example, `src/components/Header.vrt.test.tsx` writes to `screenshots/components/Header/<name>-chromium-darwin.png`. Commit them.
- Each test captures the xs (375), md (900) and lg (1200) widths through `page.viewport()`. The `viewports` list lives in `src/test/vrt.tsx`.
- Use the helpers in `src/test/vrt.tsx`:
  - `renderWithRouter(ui, route, auth?)` for components that use `NavLink`/`Link`. It also provides `AuthContext`, logged in by default so the header shows its nav. Pass `loggedOut()` from `src/test/auth.ts` for the logged-out state, as `Header.vrt.test.tsx` does.
  - `renderPage(<XPage/>, route, auth?)` for pages (logged in by default; `LoginPage.vrt.test.tsx` passes `loggedOut()`). It renders them inside the real `MainLayout`, without the route guards, and the screenshot is taken with `bodyLocator()`. As a result, a Header or Footer change also fails every page test.
  - For a page that fetches, wait for its data before the screenshot, as `UsersPage.vrt.test.tsx` does. Otherwise it can capture the spinner.
  - `bodyLocator()` is also needed for portals such as the open Drawer.
- `renderWithRouter` (and so `renderPage`) also wraps the tree in Apollo's `MockedProvider` with the mocks in `src/test/vrt.tsx`. They include a `Login` for `ada` / `wrong` that answers 401, for the wrong-credentials screenshots. Tests never reach the network. When a component runs a new query, add a mock for it there. Otherwise the query errors and logs a "no more mocked responses" warning.
- `src/test/vrt.setup.ts` freezes `Date` before each test file loads, because Footer's © year is computed at module load.
- Screenshots depend on the OS (system fonts), so the file name carries the platform. Mac references won't match Linux CI.
- Screenshots for renamed or deleted tests are not removed automatically. Delete them by hand.
- Failed-run diffs and actual images go to `.vitest/`, which is gitignored.
- If Chromium is missing, run `npx playwright install chromium` once.
- The first run after a new dependency import (for example a new MUI component or Apollo entry point) can fail with "Failed to import test file" while Vite rebuilds its dependency cache. Run it again before investigating.

## Structure and config

- Entry point: `index.html` → `src/main.tsx` (renders `<App/>` inside `StrictMode` > `AuthProvider` > `AppApolloProvider` > `BrowserRouter`) → `src/App.tsx` (the `<Routes>` table). `AuthProvider` sits outside Apollo so the client can send its token and a 401 can log out.
- GraphQL:
  - Server address: two variables, with defaults only in the committed `.env`. Override them in `.env.local` (gitignored) or the shell, and do not add fallbacks in code.
    - `VITE_SERVER_URL`: the server's origin, `http://localhost:4000`.
    - `VITE_GRAPHQL_URL_PATH`: the GraphQL path, `/graphql`.
  - The browser never calls the server directly. All traffic, login included, is GraphQL: Apollo calls `VITE_GRAPHQL_URL_PATH` on the app's own origin, and the Vite dev and preview servers proxy it to `VITE_SERVER_URL` (`vite.config.ts`):
    - It is forwarded unchanged, to `VITE_SERVER_URL` + the path. The server has no REST routes and no cookies.
    - A production deployment needs the same forwarding (or CORS on the server, which already allows the `Authorization` header).
  - `serverEnv.ts` reads the two variables (through Vite's `loadEnv`) for `vite.config.ts`, so the app and the proxy always use the same server.
  - Start the server with `npm run dev` in `../UserListServer`.
  - `src/apollo/client.ts` exports `createApolloClient()`. It is a factory, not a module-level client. Its links, outermost first:
    It takes `{ onUnauthorized }`, which `AppApolloProvider` fills with `useAuth().logout`.
    - `unauthorizedLink` (an `ErrorLink`): on any HTTP 401 (`ServerError.is(error) && error.statusCode === 401`) except from `Login`, whose 401 means wrong credentials, it calls `operation.client.clearStore()`, so the previous user's data is gone, then `onUnauthorized()`. Only the status counts; a GraphQL error code inside a 200 doesn't.
    - `authLink`: adds `Authorization: Bearer <token>` with the token from `readToken()` (`src/auth/token.ts`), read from `localStorage` for every request, so it is always the latest one `AuthProvider` saved. With no token it adds nothing. The client never writes `localStorage`.
    - `HttpLink` to `VITE_GRAPHQL_URL_PATH`, with `Accept: application/json`. Don't drop that header. By default Apollo Client asks for `application/graphql-response+json`, Apollo Server answers in it, and Apollo Client then reads a 401 that carries GraphQL errors as GraphQL errors, with no status. That breaks both 401 checks (the logout here and `invalid-credentials` in `useLogin`). In plain JSON every non-2xx response is a `ServerError` with `statusCode`. `client.test.ts` and `useLogin.test.tsx` each have a test whose stub answers like Apollo Server, in the format the request's `Accept` header asks for.
    - `src/apollo/AppApolloProvider.tsx` creates the one app client in `useState`, passing `logout` (stable), and provides it with `ApolloProvider`.
    - Tests still build their own clients: a fake link in `UsersPage.test.tsx`, `MockedProvider` in the visual tests. `client.test.ts` covers the links with a stubbed `fetch`, and `AppApolloProvider.test.tsx` covers the whole flow end to end.
  - Queries live by domain, for example `GET_USERS` in `src/users/queries.ts`. Type each document as `TypedDocumentNode<XQuery, XQueryVariables>` with the generated types, so `useQuery` infers `data`. Never write GraphQL types by hand; derive them from the generated ones (e.g. `GetUsersQuery['users'][number]`).
  - Types come from GraphQL Code Generator. The server is a separate repo, so the client commits its own copy of the schema in `schema.graphql`:
    - `npm run schema:pull` (`codegen.schema.ts`) copies the schema from the server repo's SDL file, `../UserListServer/src/schema/typeDefs.graphql`, into `schema.graphql`. It doesn't need the server running, which matters because `/graphql` requires a session and introspection would get a 401. It assumes the repos sit side by side. Run it only when the server API changes, and commit the diff.
    - `npm run codegen` (`codegen.ts`) generates `src/types/__generated__/graphql.ts` from `schema.graphql` and the `gql` documents in `src/`. It needs no server. Never edit the generated file. Commit it.
    - `npm run codegen:check` fails if the generated file is out of date. `npm run build` runs it first, so a query edit without `npm run codegen` fails the build.
    - The codegen CLI needs the pinned Node 22 (it uses `fs.glob`). On Node 20 it crashes with "does not provide an export named 'glob'".
  - Apollo Client 4 import paths: core (`ApolloClient`, `gql`, `HttpLink`) from `@apollo/client`, hooks and `ApolloProvider` from `@apollo/client/react`, and `MockedProvider` from `@apollo/client/testing/react`.
- Auth (`src/auth/`):
  - Auth is a JWT. The server's `Login` mutation (`LOGIN` in `src/auth/queries.ts`) returns `{ username, token }`, and every other request must send `Authorization: Bearer <token>`. The server has no `me` query and no cookie.
  - `AuthProvider` owns the token, and it is the only code that writes `localStorage` (key `TOKEN_STORAGE_KEY`, `userlist.token`, in `src/auth/token.ts`). Anything may read it with `readToken()`, which the Apollo client does for every request.
    - It reads the token once, on mount (`readToken()` in the `useState` initializer), so the state is known on the first render, with no request and no loading state. It never reads `localStorage` again. A token written there by another tab doesn't change its state until the next full load (though the client already sends it).
    - A stored token with no readable `sub` counts as logged out and is removed. When `localStorage` is unavailable it starts logged out.
    - A stored token that has expired still counts as logged in until the server answers 401. Then the client calls `logout()` and `Protected` sends the user to `/login`, so a protected page can show briefly first.
  - Read the state with `useAuth()`, which returns `{ isAuthenticated, username, saveToken, logout }` and throws outside the provider.
    - `username` is the token's `sub`, from `usernameFromToken(token)` in `src/auth/token.ts`. It decodes only, without checking the signature or `exp`, because the server verifies every request.
    - `saveToken(token)` stores the token in state and `localStorage`, which logs the user in. `logout()` removes it from both. Both are stable across renders. They write `localStorage` synchronously, so a request sent right after a login (before any re-render) already carries the new token.
    - `logout()` doesn't clear the Apollo cache (the provider sits outside Apollo). The 401 path clears it in the link, and the Log out button uses `useLogout()` (`src/auth/useLogout.ts`), which calls `logout()` and then `client.clearStore()`. There is no server logout: a copied token stays valid until it expires.
  - `useLogin()` (`src/auth/useLogin.ts`) returns `login(username, password)`. It sends the `Login` mutation (`useMutation`), and on success stores the token with `saveToken`. It needs both providers. It never rejects; it resolves to `{ ok: true }` or `{ ok: false, error: 'invalid-credentials' | 'network' | 'server' }`:
    - a 401 is `invalid-credentials`;
    - any other answer from the server or the proxy (`ServerError`, `ServerParseError`, GraphQL errors, a 200 without `login` data, or a token with no readable `sub`) is `server`;
    - no answer at all is `network`.
  - A failed login changes nothing, including an existing session. The client doesn't call `logout()` on `Login`'s 401.
  - The files are split so each component file exports only a component: `AuthContext.ts` (context and types, `LoginError` included), `AuthProvider.tsx`, `useAuth.ts`, `useLogin.ts`, `useLogout.ts`, `token.ts` and `queries.ts`.
  - `Protected` renders its children for a logged-in user. Anyone else gets `<Navigate to="/login" replace state={{ from: location }}/>`. `from` is the whole location (path, query and hash), and `GuestOnly` reads it after login.
  - `GuestOnly` is the reverse. It renders its children for a logged-out user. A logged-in user is sent, with `replace`, back to `state.from`, restoring path, query and hash, or to `/` when there is no usable `from`.
    - This also handles the redirect after a successful login: the auth state changes and `GuestOnly` re-renders, so `LoginPage` never navigates.
    - `returnTo()` accepts only an object whose `pathname` starts with a single `/`, so malformed or foreign state falls back to `/`. `from` only ever comes from `Protected`'s navigation state, never from a URL parameter.
  - There is no session check to wait for, so both decide on the first render, and a logged-in user never sees the login form flash before the redirect.
  - `LoginPage`:
    - Empty fields are checked on the client (a username of only spaces counts as empty). They get MUI error text, focus moves to the first empty one, and no request is sent.
    - While `login()` runs, the button uses MUI's `loading` (a spinner, "Logging in…", disabled). The disabled submit button is what blocks a second click or Enter; a `submitting` check in the handler is a backstop.
    - Errors show in an `Alert` above the fields, one message per `LoginError`.
    - A 401 clears the password. Any failure moves focus to the password field, because disabling the button dropped focus to `<body>`.
    - On success the page does nothing; `GuestOnly` redirects.
  - The guards only react to the auth state. A token that expires while the user is on a page goes unnoticed until the next request gets a 401.
  - Tests that need a fixed auth state (the guards, `Header.test.tsx`, `App.test.tsx`, `UsersPage.test.tsx`) don't stub `fetch`. They provide `<AuthContext value={fakeAuth(...)}>` from `src/test/auth.ts`, which is logged in as `ada` by default, with `loggedOut()` for the other state. A test that renders `<App/>` needs this, or every page redirects to `/login`.
  - `fakeToken(username, { exp? })` in `src/test/auth.ts` builds a JWT-shaped token with a fake signature, for tests that put a token in `localStorage`. Tests that touch `localStorage` call `localStorage.clear()` in `afterEach`.
  - A test that renders `LoginPage` (directly or through `<App/>`) needs an `ApolloProvider` too, because `useLogin` uses `useMutation`. `LoginPage.test.tsx` gives it a client whose link hands each Login's credentials to the test's `login` fake and turns its outcome into the matching server answer. `App.test.tsx` gives it a client that fails any request.
  - `src/auth/AuthProvider.test.tsx` covers the state on mount, that `localStorage` is read only then, and `saveToken` and `logout`, with the real `localStorage`. `src/auth/useLogin.test.tsx` runs `useLogin` inside the real `AuthProvider` > `AppApolloProvider` with `fetch` stubbed by `operationName`. It covers the `Login` request (`POST /graphql`, credentials only in `variables`) and how every status, network error and malformed body maps to a result and to the state. `src/auth/token.test.ts` covers `readToken` and `usernameFromToken`.
- All routes are nested under the pathless `src/layouts/MainLayout.tsx` (Header, `<Outlet/>` in a `<main>` Container, Footer). Pages live in `src/pages/`.
- Route guards (`src/auth/`), both inside `MainLayout`:
  - Every page except `/login` sits in a pathless `<Protected><Outlet/></Protected>` route, the 404 page included.
  - `/login` is wrapped in `GuestOnly`.
  - Put a new private page inside the `Protected` group in `App.tsx`. Wrap a page meant only for logged-out users, such as a future register page, in `GuestOnly`.
- Header links come from `src/navItems.ts`. To add a page, add an entry there and a `<Route>` in `App.tsx`. On `sm` and up the links render inline; below `sm` they move into a Drawer opened by a menu button. The nav (links, menu button and Drawer) shows only when `useAuth().isAuthenticated`. So does the Log out button, which sits outside the nav, in the toolbar's right corner on every width (it isn't in the Drawer). It is an outlined `Button` with a `LogoutIcon`, so it reads as an action rather than a page link, and it calls `useLogout()`. When logged out, the header shows just the title. `Header.test.tsx` renders inside an `ApolloProvider` because of `useLogout`.
- MUI v9 has no system props (`color`, `mt`, `align`, ...) on `Box`/`Typography`/`Stack`/etc. Use `sx`. Router links use `component={NavLink}` / `component={Link}`, and the active link is styled through `'&.active'` in `sx`.
- TypeScript uses project references: `tsconfig.app.json` covers `src/` and `tsconfig.node.json` covers the root config files (`vite.config.ts`, `vitest.config.ts`, `codegen*.ts`, `serverEnv.ts`). It is TypeScript `~7.0` (the native Go-based compiler).
- The compiler settings are strict about some things:
  - `verbatimModuleSyntax`: type-only imports must use `import type`.
  - `erasableSyntaxOnly`: no `enum`, `namespace` or constructor parameter properties.
  - `noUnusedLocals` and `noUnusedParameters` are errors, so `npm run build` fails on unused variables and parameters.
  - Imports use explicit `.tsx`/`.ts` extensions (`allowImportingTsExtensions`).
- Lint uses the react, typescript and oxc plugins. `react/rules-of-hooks` is an error, and `react/only-export-components` is a warning (constant exports allowed), which keeps component files Fast Refresh friendly.
