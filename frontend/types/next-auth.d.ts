import type { DefaultSession } from 'next-auth'

// Fields app/api/auth/[...nextauth]/route.ts adds to the NextAuth user, token and session
declare module 'next-auth' {
  interface User {
    token?: string // the backend JWT returned by /api/auth/signin
  }
  interface Session {
    accessToken?: string
    user: { _id?: string; id?: string } & DefaultSession['user']
  }
}

declare module 'next-auth/jwt' {
  interface JWT {
    accessToken?: string
    userId?: string
  }
}
