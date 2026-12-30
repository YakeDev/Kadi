// Data (PostgREST in front of our PostgreSQL), accounts and files, behind one client.
import dotenv from 'dotenv'
import { PostgrestClient } from '@supabase/postgrest-js'
import * as authService from '../services/auth.js'
import { storage } from '../services/files.js'
import { signJwt } from '../services/tokens.js'

dotenv.config()

if (!process.env.DATABASE_URL || !process.env.POSTGREST_URL) {
  console.warn('⚠️ DATABASE_URL ou POSTGREST_URL manquant : la base de données n’est pas configurée.')
}

// A fresh short-lived server token per request: nothing to leak or renew.
const serverFetch = (input, init = {}) => {
  const headers = new Headers(init.headers)
  headers.set('Authorization', `Bearer ${signJwt({ role: 'service_role', exp: Math.floor(Date.now() / 1000) + 60 }, 'POSTGREST_JWT_SECRET')}`)
  return fetch(input, { ...init, headers })
}
const rest = new PostgrestClient(process.env.POSTGREST_URL || 'http://127.0.0.1:3000', { fetch: serverFetch })

export const db = {
  from: (table) => rest.from(table),
  rpc: (name, args) => rest.rpc(name, args),
  auth: authService,
  storage
}

// Password checks go through the accounts service only.
export const createAuthClient = () => ({ auth: authService })
