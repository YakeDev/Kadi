import { beforeEach, expect, test, vi } from 'vitest'
import request from 'supertest'
import { toCsv, parseCsv } from '../utils/csv.js'
import { membershipQuery } from './helpers/membership.js'

test('exports neutralise spreadsheet formulas and round-trip punctuation', () => {
  const csv = toCsv([['Nom', (row) => row.name], ['Total', (row) => row.total]], [{ name: '=HYPERLINK("x");\nok', total: -5 }])
  expect(parseCsv(csv)).toEqual([['Nom', 'Total'], ['\'=HYPERLINK("x");\nok', '-5']])
})
test('comma separated files and Windows line ends are read', () => {
  expect(parseCsv('a,b\r\n1,"x, y"\r\n\r\n')).toEqual([['a', 'b'], ['1', 'x, y']])
  expect(() => parseCsv('a\n"open')).toThrow('guillemet')
})

let app
let inserted
beforeEach(async () => {
  vi.resetModules()
  inserted = []
  const database = {
    auth: { getUser: vi.fn(async () => ({ data: { user: { id: 'user-1', email: 'a@example.invalid' } }, error: null })) },
    from: vi.fn((table) => table === 'memberships' ? membershipQuery() : { insert: vi.fn(async (rows) => { inserted.push(...rows); return { error: null } }) })
  }
  vi.doMock('../models/supabaseClient.js', () => ({ supabase: database, createAuthClient: () => database }))
  app = (await import('../app.js')).default
})
const importClients = (csv) => request(app).post('/api/data/import/clients').set('Authorization', 'Bearer token').send({ csv })

test('clients are imported into the active company only', async () => {
  const response = await importClients('Nom;Téléphone;tenant_id\nAlpha;+243 1 234 567;other\n')
  expect(response.status).toBe(201)
  expect(inserted).toEqual([expect.objectContaining({ company_name: 'Alpha', tenant_id: 'tenant-1' })])
})
test('one invalid line imports nothing', async () => {
  const response = await importClients('Nom;Email\nAlpha;a@b.cd\nBeta;pas-un-email\n')
  expect(response.status).toBe(400)
  expect(response.body.message).toContain('Ligne 3')
  expect(inserted).toEqual([])
})
