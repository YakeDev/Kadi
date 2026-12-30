import bcrypt from 'bcryptjs'
import { query } from './database.js'
import { hashToken, randomToken, signJwt, verifyJwt } from './tokens.js'

const ACCESS_SECONDS = 60 * 60
const SESSION_DAYS = 30
const COST = 12
// Compared when the address is unknown, so both answers take the same time.
const DUMMY_HASH = bcrypt.hashSync('kadi-no-such-account', COST)

const failure = (message, status = 400) => ({ data: { user: null, session: null }, error: Object.assign(new Error(message), { status }) })
const normalizeEmail = (email) => String(email).trim().toLowerCase()
const publicUser = (row) => ({
  id: row.id,
  email: row.email,
  user_metadata: row.raw_user_meta_data ?? {},
  email_confirmed_at: row.email_confirmed_at
})

const sessionPayload = (user, sessionId, refreshToken) => {
  const expiresAt = Math.floor(Date.now() / 1000) + ACCESS_SECONDS
  return {
    access_token: signJwt({ sub: user.id, email: user.email, sid: sessionId, exp: expiresAt }, 'AUTH_SECRET'),
    refresh_token: refreshToken,
    token_type: 'bearer',
    expires_in: ACCESS_SECONDS,
    expires_at: expiresAt,
    user: publicUser(user)
  }
}

export const createSession = async (user) => {
  const refreshToken = randomToken()
  await query('delete from auth.sessions where user_id = $1 and expires_at < now()', [user.id])
  const { rows } = await query(
    `insert into auth.sessions (user_id, refresh_hash, expires_at)
     values ($1, $2, now() + make_interval(days => $3)) returning id`,
    [user.id, hashToken(refreshToken), SESSION_DAYS])
  await query('update auth.users set last_sign_in_at = now() where id = $1', [user.id])
  return sessionPayload(user, rows[0].id, refreshToken)
}

// The refresh token changes at each use. The previous one stays valid for one
// minute so that two open tabs refreshing together do not sign each other out.
export const refreshSession = async (refreshToken) => {
  const hash = hashToken(refreshToken)
  const next = randomToken()
  const { rows } = await query(
    `update auth.sessions s set refresh_hash = $2, previous_hash = $1, rotated_at = now(),
       expires_at = now() + make_interval(days => $3)
     from auth.users u
     where u.id = s.user_id and s.expires_at > now()
       and (s.refresh_hash = $1 or (s.previous_hash = $1 and s.rotated_at > now() - interval '1 minute'))
     returning s.id as session_id, u.*`,
    [hash, hashToken(next), SESSION_DAYS])
  return rows[0] ? sessionPayload(rows[0], rows[0].session_id, next) : null
}

export const signInWithPassword = async ({ email, password }) => {
  const { rows } = await query('select * from auth.users where email = $1', [normalizeEmail(email)])
  const user = rows[0]
  const matches = await bcrypt.compare(password, user?.encrypted_password || DUMMY_HASH)
  if (!user?.encrypted_password || !matches) return failure('Invalid login credentials')
  if (!user.email_confirmed_at) return failure('Email not confirmed')
  const session = await createSession(user)
  return { data: { user: session.user, session }, error: null }
}

// Ending a session takes effect at once: each request checks it still exists.
export const getUser = async (token) => {
  const claims = verifyJwt(token, 'AUTH_SECRET')
  if (!claims) return failure('Invalid token', 401)
  const { rows } = await query(
    `select u.* from auth.users u join auth.sessions s on s.user_id = u.id
     where u.id = $1 and s.id = $2 and s.expires_at > now()`, [claims.sub, claims.sid])
  return rows[0] ? { data: { user: publicUser(rows[0]) }, error: null } : failure('Session ended', 401)
}

const setPassword = async (userId, password) => {
  await query('update auth.users set encrypted_password = $2, updated_at = now() where id = $1',
    [userId, await bcrypt.hash(password, COST)])
}

const consume = async (token, kind) => {
  const { rows } = await query(
    `delete from auth.one_time_tokens t using auth.users u
     where t.token_hash = $1 and t.kind = $2 and t.user_id = u.id
     returning u.*, t.expires_at > now() as valid`, [hashToken(token), kind])
  return rows[0]?.valid ? rows[0] : null
}

const confirmEmail = (userId) =>
  query('update auth.users set email_confirmed_at = coalesce(email_confirmed_at, now()) where id = $1', [userId])

export const verifyEmail = async (token) => {
  const user = await consume(token, 'magiclink')
  if (!user) return null
  await confirmEmail(user.id)
  return createSession({ ...user, email_confirmed_at: user.email_confirmed_at ?? new Date() })
}

// Receiving the link proves ownership of the address; every session is closed.
export const resetPassword = async (token, password) => {
  const user = await consume(token, 'recovery')
  if (!user) return false
  await setPassword(user.id, password)
  await confirmEmail(user.id)
  await query('delete from auth.sessions where user_id = $1', [user.id])
  return true
}

export const admin = {
  async createUser({ email, password, email_confirm: confirmed, user_metadata: metadata }) {
    const { rows } = await query(
      `insert into auth.users (email, encrypted_password, raw_user_meta_data, email_confirmed_at)
       values ($1, $2, $3, case when $4 then now() end) on conflict (email) do nothing returning *`,
      [normalizeEmail(email), await bcrypt.hash(password, COST), JSON.stringify(metadata ?? {}), Boolean(confirmed)])
    if (!rows[0]) return failure('A user with this email address has already been registered', 422)
    return { data: { user: publicUser(rows[0]) }, error: null }
  },
  async deleteUser(userId) {
    await query('delete from auth.users where id = $1', [userId])
    return { data: {}, error: null }
  },
  async updateUserById(userId, { password }) {
    await setPassword(userId, password)
    return { data: {}, error: null }
  },
  async signOut(accessToken) {
    const claims = verifyJwt(accessToken, 'AUTH_SECRET')
    if (claims) await query('delete from auth.sessions where id = $1', [claims.sid])
    return { error: null }
  },
  // A new link replaces the previous one of the same kind.
  async generateLink({ type, email, options }) {
    const token = randomToken()
    const { rows } = await query('select id from auth.users where email = $1', [normalizeEmail(email)])
    if (!rows[0]) return failure('User not found', 404)
    await query('delete from auth.one_time_tokens where user_id = $1 and kind = $2', [rows[0].id, type])
    await query(
      `insert into auth.one_time_tokens (token_hash, user_id, kind, expires_at)
       values ($1, $2, $3, now() + interval '1 hour')`, [hashToken(token), rows[0].id, type])
    const link = new URL(options.redirectTo)
    link.searchParams.set(type === 'recovery' ? 'token' : 'verify', token)
    return { data: { properties: { action_link: link.toString() } }, error: null }
  }
}
