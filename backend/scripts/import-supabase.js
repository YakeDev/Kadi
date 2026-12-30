// One-time copy of an existing Supabase project into the new, still empty database.
// Accounts keep their passwords (bcrypt hashes are copied as they are).
//   SOURCE_DATABASE_URL=...  Supabase "direct connection" string
//   SUPABASE_URL=... SUPABASE_SERVICE_ROLE_KEY=...  only to download the logos
//   SUPABASE_LOGO_BUCKET=company-logos
// The source is only read.
import { mkdir, writeFile } from 'node:fs/promises'
import { dirname } from 'node:path'
import pg from 'pg'
import { migrate } from './migrate.js'
import { filePath } from '../services/files.js'

const LAST_BEFORE_COMPANIES = '20261030180000'
const quote = (name) => `"${name.replaceAll('"', '""')}"`
const columnsOf = async (client, schema, table) => (await client.query(
  `select column_name from information_schema.columns
   where table_schema = $1 and table_name = $2 and is_generated = 'NEVER' order by ordinal_position`,
  [schema, table])).rows.map((row) => row.column_name)
const tablesOf = async (client) => (await client.query(
  `select table_schema as schema, table_name as name from information_schema.tables
   where table_schema in ('public', 'kadi_private') and table_type = 'BASE TABLE' order by 1, 2`)).rows
const exists = async (client, name) => (await client.query('select to_regclass($1) is not null as found', [name])).rows[0].found

export const importSupabase = async ({ source, target, apiPassword, log = console.log }) => {
  const from = new pg.Client({ connectionString: source })
  const to = new pg.Client({ connectionString: target })
  await from.connect()
  await to.connect()
  try {
    // One consistent picture of the source, which stays untouched.
    await from.query('begin transaction isolation level repeatable read read only')
    for (const table of ['auth.users', 'public.tenants']) {
      if (await exists(to, table) && (await to.query(`select 1 from ${table} limit 1`)).rows.length) {
        throw new Error('La base de destination contient déjà des données : import refusé.')
      }
    }
    const upToDate = await exists(from, 'public.memberships')
    await to.query(`drop schema if exists public, kadi_private, kadi_migrations, auth cascade; create schema public`)
    const until = upToDate ? undefined : LAST_BEFORE_COMPANIES
    await migrate({ connectionString: target, apiPassword, until, log })

    await to.query('begin')
    // Rows arrive as they were: triggers and foreign key checks are paused.
    await to.query('set local session_replication_role = replica')
    const users = (await from.query(
      `select coalesce(json_agg(u), '[]')::text as rows from (select id, lower(email) as email, encrypted_password,
         coalesce(raw_user_meta_data, '{}'::jsonb) as raw_user_meta_data, email_confirmed_at, last_sign_in_at,
         coalesce(created_at, now()) as created_at, coalesce(updated_at, now()) as updated_at
       from auth.users where email is not null) u`)).rows[0].rows
    const inserted = await to.query('insert into auth.users select * from json_populate_recordset(null::auth.users, $1)', [users])
    log(`Comptes copiés : ${inserted.rowCount}`)

    const tables = await tablesOf(to)
    for (const { schema, name } of tables) await to.query(`delete from ${quote(schema)}.${quote(name)}`)
    for (const { schema, name } of tables) {
      const table = `${quote(schema)}.${quote(name)}`
      if (!await exists(from, table)) continue
      const available = new Set(await columnsOf(from, schema, name))
      const columns = (await columnsOf(to, schema, name)).filter((column) => available.has(column)).map(quote).join(', ')
      const rows = (await from.query(`select coalesce(json_agg(t), '[]')::text as rows from ${table} t`)).rows[0].rows
      const copied = await to.query(
        `insert into ${table} (${columns}) overriding system value select ${columns} from json_populate_recordset(null::${table}, $1)`, [rows])
      log(`${schema}.${name} : ${copied.rowCount}`)
    }
    // Counters fed by sequences continue after the copied values.
    const sequences = (await to.query(
      `select table_schema as schema, table_name as name, column_name as column,
         pg_get_serial_sequence(format('%I.%I', table_schema, table_name), column_name) as sequence
       from information_schema.columns where table_schema in ('public', 'kadi_private')`)).rows.filter((row) => row.sequence)
    for (const { schema, name, column, sequence } of sequences) {
      await to.query(`select setval($1, coalesce(max(${quote(column)}), 0) + 1, false) from ${quote(schema)}.${quote(name)}`, [sequence])
    }
    await to.query('commit')

    // Newer migrations now run on the real data, as they would have at Supabase.
    await migrate({ connectionString: target, apiPassword, log })
    return (await to.query('select distinct logo_url from public.tenants where logo_url is not null')).rows.map((row) => row.logo_url)
  } finally {
    await from.end()
    await to.end()
  }
}

const downloadLogos = async (paths) => {
  const { SUPABASE_URL: url, SUPABASE_SERVICE_ROLE_KEY: key, SUPABASE_LOGO_BUCKET: bucket = 'company-logos' } = process.env
  if (!paths.length) return
  if (!url || !key) return console.warn(`${paths.length} logo(s) non copié(s) : SUPABASE_URL ou clé manquante. Réimportez-les dans « Mon entreprise ».`)
  for (const path of paths) {
    const response = await fetch(`${url}/storage/v1/object/${bucket}/${path.split('/').map(encodeURIComponent).join('/')}`,
      { headers: { Authorization: `Bearer ${key}`, apikey: key } })
    if (!response.ok) { console.warn(`Logo introuvable (${response.status}) : ${path}`); continue }
    await mkdir(dirname(filePath(path)), { recursive: true })
    await writeFile(filePath(path), Buffer.from(await response.arrayBuffer()))
    console.log(`Logo copié : ${path}`)
  }
}

if (process.argv[1] === new URL(import.meta.url).pathname) {
  const { SOURCE_DATABASE_URL: source, DATABASE_URL: target, POSTGREST_DB_PASSWORD: apiPassword } = process.env
  if (!source || !target) throw new Error('SOURCE_DATABASE_URL et DATABASE_URL sont requis.')
  await downloadLogos(await importSupabase({ source, target, apiPassword }))
  console.log('Import terminé.')
}
