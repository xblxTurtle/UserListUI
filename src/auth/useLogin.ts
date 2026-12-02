import { CombinedGraphQLErrors, ServerError, ServerParseError } from '@apollo/client'
import { useMutation } from '@apollo/client/react'
import { useCallback } from 'react'
import type { LoginError, LoginOutcome } from './AuthContext.ts'
import { LOGIN } from './queries.ts'
import { usernameFromToken } from './token.ts'
import { useAuth } from './useAuth.ts'

/**
 * Maps a failed Login to what the form shows. Login needs no token, so a 401 always means wrong
 * credentials. Any other answer from the server (or the proxy in front of it) is a server error, and
 * an error that never got an answer is a network error.
 */
function loginError(error: unknown): LoginError {
  if (ServerError.is(error) && error.statusCode === 401) return 'invalid-credentials'
  if (ServerError.is(error) || ServerParseError.is(error) || CombinedGraphQLErrors.is(error)) return 'server'
  return 'network'
}

/**
 * Returns `login(username, password)`, which sends the Login mutation and, on success, stores the
 * token through AuthContext's `saveToken`. It never rejects: it resolves to `{ ok: true }` or
 * `{ ok: false, error }`, and a failure changes nothing. Needs both AuthProvider and the ApolloProvider.
 */
export function useLogin(): (username: string, password: string) => Promise<LoginOutcome> {
  const { saveToken } = useAuth()
  const [loginMutation] = useMutation(LOGIN)

  return useCallback(
    async (username: string, password: string): Promise<LoginOutcome> => {
      try {
        const { data } = await loginMutation({ variables: { username, password } })
        const token = data?.login?.token
        if (typeof token !== 'string' || usernameFromToken(token) === null) return { ok: false, error: 'server' }
        saveToken(token)
        return { ok: true }
      } catch (error) {
        return { ok: false, error: loginError(error) }
      }
    },
    [loginMutation, saveToken],
  )
}
