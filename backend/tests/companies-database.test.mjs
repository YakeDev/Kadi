import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { readFile, readdir } from 'node:fs/promises'
import { PGlite } from '@electric-sql/pglite'

const owner = '11111111-1111-4111-8111-111111111111'
const colleague = '22222222-2222-4222-8222-222222222222'
const outsider = '33333333-3333-4333-8333-333333333333'
const company = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
let db
const run = (sql, params) => db.query(sql, params).then((result) => result.rows)
before(async () => {
  db = new PGlite()
  await db.exec(`create role anon; create role authenticated; create role service_role bypassrls;
    create schema auth; create table auth.users(id uuid primary key, email text);
    create function auth.uid() returns uuid language sql stable as 'select nullif(current_setting(''request.jwt.claim.sub'', true), '''')::uuid';
    grant usage on schema auth, public to anon, authenticated, service_role;
    grant execute on function auth.uid() to anon, authenticated;`)
  const directory = new URL('../../supabase/migrations/', import.meta.url)
  for (const [index, file] of (await readdir(directory)).sort().entries()) {
    if (file.includes('companies_and_teams')) {
      await db.exec(`insert into auth.users values ('${owner}', 'owner@example.invalid'), ('${colleague}', 'colleague@example.invalid'), ('${outsider}', 'out@example.invalid');
        insert into tenants(id, name) values ('${company}', 'Old name');
        insert into profiles(id, tenant_id, email, company, nif, logo_url)
          values ('${owner}', '${company}', 'owner@example.invalid', 'Mwamba SARL', 'NIF-1', '${owner}/logo.png');
        insert into clients(tenant_id, company_name) values ('${company}', 'Client');`)
    }
    await db.exec(await readFile(new URL(file, directory), 'utf8'))
    if (index === 0) await db.exec('alter table invoices add column tax_rate numeric default 0; alter table invoices add column tax_amount numeric default 0;')
  }
})
after(async () => { await db?.close() })

test('existing companies keep their identity and their owner', async () => {
  const [tenant] = await run('select name, nif, logo_url, logo_owner_id from tenants where id=$1', [company])
  assert.deepEqual(tenant, { name: 'Mwamba SARL', nif: 'NIF-1', logo_url: `${owner}/logo.png`, logo_owner_id: owner })
  assert.deepEqual(await run('select user_id, role from memberships'), [{ user_id: owner, role: 'owner' }])
})
test('an invitation only admits the invited address, once', async () => {
  const [{ id }] = await run(`insert into invitations(tenant_id, email, role, invited_by) values ($1, 'colleague@example.invalid', 'viewer', $2) returning id`, [company, owner])
  await assert.rejects(run('select accept_kadi_invitation($1, $2, $3)', [outsider, 'out@example.invalid', id]), /introuvable/)
  await run('select accept_kadi_invitation($1, $2, $3)', [colleague, 'colleague@example.invalid', id])
  await assert.rejects(run('select accept_kadi_invitation($1, $2, $3)', [colleague, 'colleague@example.invalid', id]), /introuvable/)
  assert.equal((await run('select role from memberships where user_id=$1', [colleague]))[0].role, 'viewer')
})
test('only writers can record money, and only owners manage the team', async () => {
  const can = async (user) => (await run('select kadi_can_write($1, $2) as ok', [user, company]))[0].ok
  assert.equal(await can(owner), true)
  assert.equal(await can(colleague), false)
  assert.equal(await can(outsider), false)
  await assert.rejects(run('select set_kadi_member($1, $2, $3, $4)', [colleague, company, colleague, 'owner']), /propriétaire/)
  await run('select set_kadi_member($1, $2, $3, $4)', [owner, company, colleague, 'manager'])
  assert.equal(await can(colleague), true)
})
test('a company always keeps an owner, and members may leave', async () => {
  await assert.rejects(run('select set_kadi_member($1, $2, $1, null)', [owner, company]), /au moins un propriétaire/)
  await run('select set_kadi_member($1, $2, $1, null)', [colleague, company])
  assert.equal((await run('select count(*)::int as n from memberships'))[0].n, 1)
})
test('one account can own several companies and each member reads only theirs', async () => {
  const [{ id: second }] = await run('select create_kadi_company($1, $2, $3) as id', [owner, 'owner@example.invalid', 'Second'])
  await run(`insert into clients(tenant_id, company_name) values ($1, 'Second client')`, [second])
  const [{ id: foreign }] = await run('select create_kadi_company($1, $2, $3) as id', [outsider, 'out@example.invalid', 'Foreign'])
  await run(`insert into clients(tenant_id, company_name) values ($1, 'Secret')`, [foreign])
  await db.exec(`set role authenticated; set request.jwt.claim.sub = '${owner}';`)
  try {
    assert.deepEqual((await run('select company_name from clients order by company_name')).map((row) => row.company_name), ['Client', 'Second client'])
    await assert.rejects(run('select create_kadi_company($1, $2, $3)', [owner, 'owner@example.invalid', 'Forged']), /permission denied/)
  } finally { await db.exec('reset role') }
})
