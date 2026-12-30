import { vi as jest, describe, test, expect, beforeEach } from 'vitest'

let database
let profileQuery
let requireAuth
beforeEach(async () => {
  jest.resetModules()
  profileQuery = {
    select: jest.fn().mockReturnThis(), eq: jest.fn()
  }
  database = {
    auth: { getUser: jest.fn().mockResolvedValue({ data: { user: { id: 'user-1', email: 'one@example.com' } }, error: null }) },
    from: jest.fn(() => profileQuery), rpc: jest.fn()
  }
  await jest.doMock('../models/supabaseClient.js', () => ({ supabase: database }))
  ;({ requireAuth } = await import('../middleware/requireAuth.js'))
})
const response = () => ({ status: jest.fn().mockReturnThis(), json: jest.fn() })
describe('Authentication never provisions or reassigns an enterprise', () => {
  const run = async (headers = {}, method = 'GET') => {
    const req = { method, headers: { authorization: 'Bearer token', ...headers } }
    const res = response()
    const next = jest.fn()
    await requireAuth(req, res, next)
    return { req, res, next }
  }
  const memberships = (rows, error = null) => profileQuery.eq.mockResolvedValue({ data: rows, error })
  const member = (tenant_id, role = 'owner') => ({ tenant_id, role, tenant: { name: tenant_id } })
  const first = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
  const second = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'
  const foreign = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc'

  test('database errors fail closed without any write', async () => {
    memberships(null, { code: '08006', message: 'temporary database outage' })
    const { next } = await run()
    expect(next).toHaveBeenCalledWith(expect.objectContaining({ status: 503 }))
    expect(database.from).toHaveBeenCalledTimes(1)
    expect(database.from).toHaveBeenCalledWith('memberships')
    expect(database.rpc).not.toHaveBeenCalled()
  })
  test('an account without a company gets 403 without a new tenant', async () => {
    memberships([])
    const { res, next } = await run()
    expect(res.status).toHaveBeenCalledWith(403)
    expect(next).not.toHaveBeenCalled()
    expect(database.from).not.toHaveBeenCalledWith('tenants')
  })
  test('the requested company is used only when the account belongs to it', async () => {
    memberships([member(first), member(second, 'manager')])
    const chosen = await run({ 'x-kadi-tenant': second })
    expect(chosen.req.tenantId).toBe(second)
    expect(chosen.req.role).toBe('manager')
    const denied = await run({ 'x-kadi-tenant': foreign })
    expect(denied.res.status).toHaveBeenCalledWith(403)
    expect(denied.next).not.toHaveBeenCalled()
    expect(denied.req.tenantId).toBeUndefined()
  })
  test('a read-only member can read but never write', async () => {
    memberships([member(first, 'viewer')])
    expect((await run()).next).toHaveBeenCalled()
    for (const method of ['POST', 'PATCH', 'DELETE']) {
      const attempt = await run({}, method)
      expect(attempt.res.status).toHaveBeenCalledWith(403)
      expect(attempt.next).not.toHaveBeenCalled()
    }
  })
})
