// Signed-in session against Kadi's own API: stored on the device, renewed before it expires.
const KEY = 'kadi.session'
const RENEW_SECONDS = 60
const listeners = new Set()

const endpoint = (path) => `${(import.meta.env.VITE_BACKEND_URL || '').replace(/\/$/, '')}/api/auth${path}`

const read = () => {
  try { return JSON.parse(localStorage.getItem(KEY)) } catch { return null }
}
const emit = (event, session) => listeners.forEach((listener) => listener(event, session))
const store = (session, event) => {
  if (session) localStorage.setItem(KEY, JSON.stringify(session))
  else localStorage.removeItem(KEY)
  emit(event, session)
  return session
}

const post = async (path, body, token) => {
  const response = await fetch(endpoint(path), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: JSON.stringify(body ?? {})
  })
  const data = response.status === 204 ? null : await response.json().catch(() => null)
  if (!response.ok) throw Object.assign(new Error(data?.message || 'Service indisponible. Réessayez.'), { status: response.status })
  return data
}

// Several requests needing a new token share one renewal.
let renewal = null
const renew = (current) => {
  renewal ??= post('/refresh', { refresh_token: current.refresh_token })
    .then(({ session }) => store(session, 'TOKEN_REFRESHED'))
    .catch((error) => {
      // Offline or server down: keep the session and try again later.
      if (error.status !== 401) return current
      // Another tab may already have renewed it.
      const latest = read()
      return latest && latest.refresh_token !== current.refresh_token ? latest : store(null, 'SIGNED_OUT')
    })
    .finally(() => { renewal = null })
  return renewal
}

export const getCurrentSession = async () => {
  const session = read()
  if (!session) return null
  return session.expires_at - RENEW_SECONDS > Date.now() / 1000 ? session : renew(session)
}

export const getAccessToken = async () => (await getCurrentSession())?.access_token ?? null

export const onSessionChange = (listener) => {
  listeners.add(listener)
  const onStorage = (event) => {
    if (event.key === KEY) listener(event.newValue ? 'SIGNED_IN' : 'SIGNED_OUT', read())
  }
  window.addEventListener('storage', onStorage)
  return () => {
    listeners.delete(listener)
    window.removeEventListener('storage', onStorage)
  }
}

export const signIn = async ({ email, password }) =>
  store((await post('/login', { email, password }))?.session, 'SIGNED_IN')

// The device is always signed out, even when the server cannot be reached.
export const signOut = async () => {
  const session = read()
  store(null, 'SIGNED_OUT')
  if (session) await post('/logout', {}, session.access_token).catch(() => {})
}

// An email link works once: repeated calls share the first answer.
const verifications = new Map()
export const verifyEmail = (token) => {
  if (!verifications.has(token)) {
    verifications.set(token, post('/verify', { token }).then(({ session }) => store(session, 'SIGNED_IN')))
  }
  return verifications.get(token)
}

export const completePasswordReset = (token, password) => post('/password/reset', { token, password })
