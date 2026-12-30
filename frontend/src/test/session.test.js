import { test, expect, vi, beforeEach } from 'vitest'
import { getCurrentSession, signIn, signOut, onSessionChange } from '../services/session.js'

const reply = (status, body) => Promise.resolve(new Response(body ? JSON.stringify(body) : null, { status }))
const session = (name, seconds) => ({ access_token: name, refresh_token: `r-${name}`, expires_at: Math.floor(Date.now() / 1000) + seconds })
beforeEach(() => { localStorage.clear(); vi.unstubAllGlobals() })

test('sign in stores the session and sign out clears it even without network', async () => {
  const events = []
  const stop = onSessionChange((event) => events.push(event))
  vi.stubGlobal('fetch', vi.fn(() => reply(200, { session: session('one', 3600) })))
  await signIn({ email: 'a@b.cd', password: 'secret-123' })
  expect((await getCurrentSession()).access_token).toBe('one')
  vi.stubGlobal('fetch', vi.fn(() => Promise.reject(new TypeError('offline'))))
  await signOut()
  expect(await getCurrentSession()).toBeNull()
  expect(events).toEqual(['SIGNED_IN', 'SIGNED_OUT'])
  stop()
})
test('concurrent requests renew an expired token only once', async () => {
  localStorage.setItem('kadi.session', JSON.stringify(session('old', 10)))
  const fetch = vi.fn(() => reply(200, { session: session('new', 3600) }))
  vi.stubGlobal('fetch', fetch)
  const results = await Promise.all([getCurrentSession(), getCurrentSession()])
  expect(results.map((item) => item.access_token)).toEqual(['new', 'new'])
  expect(fetch).toHaveBeenCalledTimes(1)
})
test('a refused renewal signs out, a network failure does not', async () => {
  localStorage.setItem('kadi.session', JSON.stringify(session('old', 10)))
  vi.stubGlobal('fetch', vi.fn(() => Promise.reject(new TypeError('offline'))))
  expect((await getCurrentSession()).access_token).toBe('old')
  vi.stubGlobal('fetch', vi.fn(() => reply(401, { message: 'Session expirée.' })))
  expect(await getCurrentSession()).toBeNull()
})
