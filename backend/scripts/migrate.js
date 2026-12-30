// Applies database/bootstrap.sql then every pending migration, in name order.
// Usage: node scripts/migrate.js [--until=20261030180000]
import { readFile, readdir } from 'node:fs/promises'
import dotenv from 'dotenv'
import pg from 'pg'

dotenv.config()

const root = new URL('../../database/', import.meta.url)

export const migrate = async ({ connectionString, apiPassword, until, log = console.log }) => {
  const client = new pg.Client({ connectionString })
  await client.connect()
  try {
    await client.query("select pg_advisory_lock(hashtext('kadi-migrations'))")
    await client.query(await readFile(new URL('bootstrap.sql', root), 'utf8'))
    if (apiPassword) {
      // ALTER ROLE takes no bind parameters: let the server quote the literal.
      const { rows } = await client.query("select format('alter role authenticator password %L', $1::text) as statement", [apiPassword])
      await client.query(rows[0].statement)
    }
    await client.query(`create schema if not exists kadi_migrations;
      create table if not exists kadi_migrations.applied (name text primary key, applied_at timestamptz not null default now())`)
    const done = new Set((await client.query('select name from kadi_migrations.applied')).rows.map((row) => row.name))
    const files = (await readdir(new URL('migrations/', root))).filter((name) => name.endsWith('.sql')).sort()
    for (const name of files) {
      if (done.has(name) || (until && name.split('_')[0] > until)) continue
      await client.query(await readFile(new URL(`migrations/${name}`, root), 'utf8'))
      await client.query('insert into kadi_migrations.applied (name) values ($1)', [name])
      log(`Migration appliquée : ${name}`)
    }
    await client.query("notify pgrst, 'reload schema'")
  } finally {
    await client.end()
  }
}

if (process.argv[1] === new URL(import.meta.url).pathname) {
  if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL est requis.')
  await migrate({
    connectionString: process.env.DATABASE_URL,
    apiPassword: process.env.POSTGREST_DB_PASSWORD,
    until: process.argv.find((arg) => arg.startsWith('--until='))?.slice(8)
  })
}
