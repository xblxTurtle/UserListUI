import type { ReactNode } from 'react'
import { Navigate, useLocation } from 'react-router'
import { useAuth } from './useAuth.ts'

/**
 * Renders its children only for a logged-in user. Anyone else is sent to /login, replacing the
 * history entry, with `state.from` set to the page they asked for.
 */
function Protected({ children }: { children: ReactNode }) {
  const { isAuthenticated } = useAuth()
  const location = useLocation()

  if (!isAuthenticated) return <Navigate to="/login" replace state={{ from: location }} />
  return children
}

export default Protected
