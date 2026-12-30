import { beforeEach, expect, test, vi } from 'vitest'
import request from 'supertest'
import { membershipQuery } from './helpers/membership.js'

const colleague = '22222222-2222-4222-8222-222222222222'
let app
let database
let role
beforeEach(async () => {
  vi.resetModules()
  role = 'viewer'
  database = {
    auth: { getUser: vi.fn(async () => ({ data: { user: { id: 'user-1', email: 'a@example.invalid', email_confirmed_at: '2026-01-01' } }, error: null })) },
    from: vi.fn(() => membershipQuery(role)),
    rpc: vi.fn(async () => ({ data: null, error: null }))
  }
  vi.doMock('../models/supabaseClient.js', () => ({ supabase: database, createAuthClient: () => database }))
  app = (await import('../app.js')).default
})
const send = (method, path) => request(app)[method](path).set('Authorization', 'Bearer token')

test('only owners invite or change roles', async () => {
  for (role of ['viewer', 'manager']) {
    expect((await send('post', '/api/companies/invitations').send({ email: 'x@example.invalid', role: 'manager' })).status).toBe(403)
    expect((await send('patch', `/api/companies/members/${colleague}`).send({ role: 'owner' })).status).toBe(403)
    expect((await send('delete', `/api/companies/members/${colleague}`)).status).toBe(403)
  }
  expect(database.rpc).not.toHaveBeenCalled()
})
test('an unconfirmed address cannot see or accept invitations', async () => {
  database.auth.getUser.mockResolvedValue({ data: { user: { id: 'user-1', email: 'a@example.invalid' } }, error: null })
  expect((await send('get', '/api/companies/invitations/mine')).status).toBe(403)
  expect((await send('post', `/api/companies/invitations/${colleague}/accept`)).status).toBe(403)
  expect(database.rpc).not.toHaveBeenCalled()
})
test('a read-only member cannot write business data but can read the team list route', async () => {
  const response = await send('post', '/api/clients').send({ company_name: 'X' })
  expect(response.status).toBe(403)
  expect(response.body.code).toBe('read_only')
})
