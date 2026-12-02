import react from '@vitejs/plugin-react'
import { defineConfig, type ProxyOptions } from 'vite'
import { graphqlPath, serverUrl } from './serverEnv.ts'

// The browser sends every server request to its own origin, and the dev and preview servers forward it
// to UserListServer (VITE_SERVER_URL), so no CORS setup is needed.
// The path is forwarded unchanged, to VITE_SERVER_URL + VITE_GRAPHQL_URL_PATH. All server traffic,
// login included, is GraphQL, so the proxy never touches the UI's own pages such as /login.
const proxy: Record<string, ProxyOptions> = {
  [graphqlPath]: { target: serverUrl },
}

export default defineConfig({
  plugins: [react()],
  server: { proxy },
  preview: { proxy },
})
