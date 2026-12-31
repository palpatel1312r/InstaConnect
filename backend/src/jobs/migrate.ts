import mysql from 'mysql2/promise'
import { readdir, readFile } from 'node:fs/promises'
import { config } from '../config/db.js'
async function connect() {
  for (let i = 0; i < 6; i++) {
    try {
      return await mysql.createConnection({ ...config, multipleStatements: true })
    } catch (e: any) {
      if (e?.code !== 'ER_USER_LIMIT_REACHED' || i === 5) throw e
      await new Promise((r) => setTimeout(r, 2000))
    }
  }
  throw new Error('Could not connect to database')
}
const c = await connect()
try {
  if ((await c.query<any>("SELECT GET_LOCK('instaconnect_migrate',30) acquired"))[0][0].acquired !== 1)
    throw new Error('Migration lock timeout')
  await c.query(
    'CREATE TABLE IF NOT EXISTS schema_migrations(name VARCHAR(150) PRIMARY KEY, applied_at DATETIME DEFAULT CURRENT_TIMESTAMP)',
  )
  for (const name of (await readdir('migrations')).filter((x) => x.endsWith('.sql')).sort()) {
    if ((await c.query<any>('SELECT name FROM schema_migrations WHERE name=?', [name]))[0].length)
      continue
    await c.query(await readFile('migrations/' + name, 'utf8'))
    await c.execute('INSERT INTO schema_migrations(name) VALUES(?)', [name])
    console.log('Applied', name)
  }
} finally {
  await c.end()
}
console.log('Migrations up to date')
process.exit(0)
