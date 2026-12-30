import pg from 'pg'

// Direct access, used for the accounts schema only: it is never exposed over REST.
let pool
let driver
// Tests run the same SQL on an in-process PostgreSQL.
export const useDriver = (run) => { driver = run }
export const query = (text, values) => {
  if (driver) return driver(text, values)
  pool ??= new pg.Pool({ connectionString: process.env.DATABASE_URL, max: 10 })
  return pool.query(text, values)
}
export const closePool = async () => { await pool?.end(); pool = undefined }
