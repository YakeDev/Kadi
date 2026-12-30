import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { readFile, readdir, mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { PGlite } from '@electric-sql/pglite'
import { useDriver } from '../services/database.js'
import * as auth from '../services/auth.js'
import { storage, isValidSignature } from '../services/files.js'

process.env.AUTH_SECRET = 'test-auth-secret-0123456789-0123456789'
process.env.PUBLIC_URL = 'https://kadi.example'

const root = new URL('../../database/', import.meta.url)
let db
before(async () => {
  db = new PGlite()
  await db.exec(await readFile(new URL('bootstrap.sql', root), 'utf8'))
  // The real chain must apply on a plain PostgreSQL, without any hosted platform.
  for (const name of (await readdir(new URL('migrations/', root))).sort()) {
    await db.exec(await readFile(new URL(`migrations/${name}`, root), 'utf8'))
  }
  useDriver((text, values) => db.query(text, values))
  process.env.STORAGE_DIR = await mkdtemp(join(tmpdir(), 'kadi-files-'))
})
after(async () => {
  await db?.close()
  await rm(process.env.STORAGE_DIR, { recursive: true, force: true })
})

const tokenFrom = async (type, email, name) => {
  const { data } = await auth.admin.generateLink({ type, email, options: { redirectTo: 'https://kadi.example/login' } })
  return new URL(data.properties.action_link).searchParams.get(name)
}

test('account life cycle: confirmation, sessions, reset and removal', async () => {
  const created = await auth.admin.createUser({ email: 'A@Example.com', password: 'motdepasse-1', user_metadata: { company: 'Acme' } })
  assert.equal(created.error, null)
  assert.equal(created.data.user.email, 'a@example.com')
  assert.match((await auth.admin.createUser({ email: 'a@example.com', password: 'motdepasse-1' })).error.message, /already been registered/)

  assert.equal((await auth.signInWithPassword({ email: 'a@example.com', password: 'motdepasse-1' })).error.message, 'Email not confirmed')
  assert.equal((await auth.signInWithPassword({ email: 'a@example.com', password: 'faux' })).error.message, 'Invalid login credentials')
  assert.equal((await auth.signInWithPassword({ email: 'absent@example.com', password: 'faux' })).error.message, 'Invalid login credentials')

  const verify = await tokenFrom('magiclink', 'a@example.com', 'verify')
  const session = await auth.verifyEmail(verify)
  assert.equal((await auth.getUser(session.access_token)).data.user.user_metadata.company, 'Acme')
  assert.equal(await auth.verifyEmail(verify), null, 'an email link works once')

  const renewed = await auth.refreshSession(session.refresh_token)
  assert.notEqual(renewed.refresh_token, session.refresh_token)
  assert.ok(await auth.refreshSession(session.refresh_token), 'a second tab keeps a short grace period')
  await db.query("update auth.sessions set rotated_at = now() - interval '2 minutes'")
  assert.equal(await auth.refreshSession(session.refresh_token), null)

  assert.equal((await auth.getUser(`${session.access_token}x`)).data.user, null)
  await auth.admin.signOut(session.access_token)
  assert.equal((await auth.getUser(session.access_token)).data.user, null, 'signing out takes effect at once')

  const other = (await auth.signInWithPassword({ email: 'a@example.com', password: 'motdepasse-1' })).data.session
  assert.equal(await auth.resetPassword(await tokenFrom('recovery', 'a@example.com', 'token'), 'motdepasse-2'), true)
  assert.equal((await auth.getUser(other.access_token)).data.user, null, 'a reset closes every session')
  const signedIn = await auth.signInWithPassword({ email: 'a@example.com', password: 'motdepasse-2' })
  assert.equal(signedIn.error, null)

  const expired = await tokenFrom('recovery', 'a@example.com', 'token')
  await db.query("update auth.one_time_tokens set expires_at = now() - interval '1 second'")
  assert.equal(await auth.resetPassword(expired, 'motdepasse-3'), false)

  await auth.admin.deleteUser(created.data.user.id)
  assert.equal((await auth.getUser(signedIn.data.session.access_token)).data.user, null)
})

test('files stay private: signed, expiring addresses inside the storage folder', async () => {
  const bucket = storage.from('logos')
  assert.equal((await bucket.upload('user-1/logo.png', Buffer.from([1, 2, 3]))).error, null)
  assert.equal((await bucket.download('user-1/logo.png')).data.size, 3)
  const url = new URL((await bucket.createSignedUrl('user-1/logo.png', 60)).data.signedUrl)
  const [expires, signature] = [url.searchParams.get('expires'), url.searchParams.get('signature')]
  assert.equal(isValidSignature('user-1/logo.png', expires, signature), true)
  assert.equal(isValidSignature('user-2/logo.png', expires, signature), false)
  assert.equal(isValidSignature('user-1/logo.png', 1, signature), false)
  assert.ok((await bucket.download('../secret')).error)
  await bucket.remove(['user-1/logo.png'])
  assert.ok((await bucket.createSignedUrl('user-1/logo.png', 60)).error)
})
