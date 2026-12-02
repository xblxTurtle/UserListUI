import type { TypedDocumentNode } from '@apollo/client'
import { gql } from '@apollo/client'
import type { LoginMutation, LoginMutationVariables } from '../types/__generated__/graphql.ts'

/**
 * Returns a JWT for the user, which AuthProvider keeps (in state and localStorage) and the Apollo client
 * sends on every other request. Wrong credentials answer HTTP 401. Call it through `useLogin()`.
 */
export const LOGIN: TypedDocumentNode<LoginMutation, LoginMutationVariables> = gql`
  mutation Login($username: String!, $password: String!) {
    login(username: $username, password: $password) {
      username
      token
    }
  }
`
