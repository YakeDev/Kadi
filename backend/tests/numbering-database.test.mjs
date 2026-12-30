import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { readFile, readdir } from 'node:fs/promises'
import { PGlite } from '@electric-sql/pglite'

const user = '11111111-1111-4111-8111-111111111111'
let db
let company
let other
let client
let otherClient
const run = (sql, params) => db.query(sql, params).then((result) => result.rows)
before(async () => {
  db = new PGlite()
  await db.exec(`create role anon; create role authenticated; create role service_role bypassrls;
    create schema auth; create table auth.users(id uuid primary key, email text);
    create function auth.uid() returns uuid language sql stable as 'select nullif(current_setting(''request.jwt.claim.sub'', true), '''')::uuid';
    grant usage on schema auth, public to anon, authenticated, service_role;`)
  const directory = new URL('../../supabase/migrations/', import.meta.url)
  for (const [index, file] of (await readdir(directory)).sort().entries()) {
    await db.exec(await readFile(new URL(file, directory), 'utf8'))
    if (index === 0) await db.exec('alter table invoices add column tax_rate numeric default 0; alter table invoices add column tax_amount numeric default 0;')
  }
  await db.query('insert into auth.users values ($1, $2)', [user, 'a@example.invalid'])
  company = (await run('select create_kadi_company($1, $2, $3) as id', [user, 'a@example.invalid', 'A']))[0].id
  other = (await run('select create_kadi_company($1, $2, $3) as id', [user, 'a@example.invalid', 'B']))[0].id
  const addClient = async (tenant) => (await run('insert into clients(tenant_id, company_name) values ($1, $2) returning id', [tenant, 'C']))[0].id
  client = await addClient(company)
  otherClient = await addClient(other)
})
after(async () => { await db?.close() })

let serial = 0
const draft = async (tenant = company, owner = client, date = '2026-03-01') => (await run(
  `insert into invoices(tenant_id, client_id, invoice_number, issue_date, items, subtotal_amount, total_amount)
   values ($1, $2, $3, $4, '[{"description":"x","quantity":1,"unitPrice":10}]', 10, 10) returning id, invoice_number`,
  [tenant, owner, `BRO-${++serial}`, date]))[0]
const issue = async (id) => (await run(
  `update invoices set status='sent', client_snapshot='{}', issuer_snapshot='{}', issued_at=now() where id=$1 returning invoice_number`, [id]))[0].invoice_number
const cancel = (id, tenant = company) => run('select cancel_kadi_invoice($1, $2, $3, $4) as n', [tenant, id, user, 'Erreur de saisie'])

test('numbers are continuous per company and year, assigned only at issue', async () => {
  const abandoned = await draft()
  assert.match(abandoned.invoice_number, /^BRO-/)
  await run('delete from invoices where id=$1', [abandoned.id])
  assert.equal(await issue((await draft()).id), 'FAC-2026-0001')
  assert.equal(await issue((await draft()).id), 'FAC-2026-0002')
  assert.equal(await issue((await draft(other, otherClient)).id), 'FAC-2026-0001')
  assert.equal(await issue((await draft(company, client, '2027-01-02')).id), 'FAC-2027-0001')
})
test('a failed issue leaves no gap', async () => {
  const bill = await draft()
  await assert.rejects(run(`update invoices set status='sent' where id=$1`, [bill.id]))
  assert.equal(await issue(bill.id), 'FAC-2026-0003')
})
test('cancellation keeps the invoice, numbers the credit note and freezes everything', async () => {
  const bill = await draft()
  await assert.rejects(cancel(bill.id), /brouillon/)
  const number = await issue(bill.id)
  assert.match((await cancel(bill.id))[0].n, /^AV-\d{4}-0001$/)
  assert.match((await cancel(bill.id))[0].n, /^AV-\d{4}-0001$/, 'repeating the request creates no second credit note')
  const [saved] = await run('select invoice_number, total_amount::int as total, cancel_reason from invoices where id=$1', [bill.id])
  assert.deepEqual(saved, { invoice_number: number, total: 10, cancel_reason: 'Erreur de saisie' })
  await assert.rejects(run(`update invoices set status='paid', paid_at=now() where id=$1`, [bill.id]), /annulée/)
  await assert.rejects(run('delete from invoices where id=$1', [bill.id]), /immutable/)
  await assert.rejects(run('select record_kadi_payment($1, $2, gen_random_uuid(), 5, $3, $4, null, $5)',
    [company, bill.id, '2026-03-02', 'cash', user]), /annulée/)
})
test('money received blocks cancellation', async () => {
  const bill = await draft()
  await issue(bill.id)
  await run('select record_kadi_payment($1, $2, gen_random_uuid(), 5, $3, $4, null, $5)', [company, bill.id, '2026-03-02', 'cash', user])
  await assert.rejects(cancel(bill.id), /versements/)
})
