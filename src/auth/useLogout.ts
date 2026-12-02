import { useApolloClient } from '@apollo/client/react'
import { useCallback } from 'react'
import { useAuth } from './useAuth.ts'

/**
 * Returns `logout()` for a Log out button: AuthContext's `logout` (removes the token, and `Protected`
 * sends the user to /login), then clears the Apollo cache, so the previous user's data is gone. The
 * server has no logout, so nothing is sent; the token stays valid until it expires. Needs both
 * AuthProvider and the ApolloProvider.
 */
export function useLogout(): () => void {
  const { logout } = useAuth()
  const client = useApolloClient()

  return useCallback(() => {
    // Token first: anything the cache reset makes refetch then goes out without it.
    logout()
    // clearStore rejects the queries still in flight; that is expected.
    client.clearStore().catch(() => {})
  }, [logout, client])
}
