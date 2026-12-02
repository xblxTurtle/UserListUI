import { ApolloClient, ApolloLink, HttpLink, InMemoryCache, ServerError } from '@apollo/client'
import { ErrorLink } from '@apollo/client/link/error'
import { readToken } from '../auth/token.ts'

export type ApolloClientOptions = {
  /** Called on a 401 that means the token is no good. AuthContext's `logout`, which removes it. */
  onUnauthorized: () => void
}

/**
 * Sends the stored token as `Authorization: Bearer <token>`, read from localStorage for every request,
 * so it is always the latest one AuthProvider saved. With no token it adds nothing.
 */
const authLink = new ApolloLink((operation, forward) => {
  const token = readToken()
  if (token !== null) {
    operation.setContext(({ headers }: { headers?: Record<string, string> }) => ({
      headers: { ...headers, Authorization: `Bearer ${token}` },
    }))
  }
  return forward(operation)
})

/**
 * Creates the app's Apollo Client. It calls VITE_GRAPHQL_URL_PATH on the app's own origin, which Vite
 * proxies to UserListServer, and sends `Authorization: Bearer <token>` when there is a token.
 *
 * On an HTTP 401 (the token is missing, expired or invalid) it clears the cache, so the previous user's
 * data is gone, and calls `onUnauthorized`. Only the status counts, not GraphQL error codes in a 200.
 * Login's 401 means wrong credentials, not a lost session, so it is skipped.
 * It never writes localStorage: logging out is AuthContext's `logout`.
 * The app creates one client in AppApolloProvider, with logout from AuthContext.
 */
export function createApolloClient({ onUnauthorized }: ApolloClientOptions) {
  const unauthorizedLink = new ErrorLink(({ error, operation }) => {
    if (!ServerError.is(error) || error.statusCode !== 401) return
    if (operation.operationName === 'Login') return
    // clearStore rejects the queries still in flight; they fail anyway, so ignore that.
    operation.client.clearStore().catch(() => {})
    onUnauthorized()
  })

  return new ApolloClient({
    link: ApolloLink.from([
      unauthorizedLink,
      authLink,
      // Plain JSON, not the default application/graphql-response+json. In that format Apollo Client reads
      // a 401 with a GraphQL body as GraphQL errors and drops the status, so neither the 401 check above
      // nor useLogin's could see it. In plain JSON every non-2xx response is a ServerError with its status.
      new HttpLink({ uri: import.meta.env.VITE_GRAPHQL_URL_PATH, headers: { Accept: 'application/json' } }),
    ]),
    cache: new InMemoryCache(),
  })
}
