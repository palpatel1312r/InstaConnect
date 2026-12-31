import 'dotenv/config'
import mysql, { type PoolConnection } from 'mysql2/promise'
import { pino } from 'pino'
export const env = process.env,
  production = env.NODE_ENV === 'production',
  origin = env.WEB_ORIGIN || 'http://localhost:5173'
export const log = pino()
export const config = {
  host: env.DB_HOST,
  port: Number(env.DB_PORT || 3306),
  user: env.DB_USER,
  password: env.DB_PASSWORD,
  database: env.DB_NAME,
  timezone: 'Z',
  charset: 'utf8mb4',
  ...(!production || env.DB_ALLOW_PUBLIC_KEY_RETRIEVAL === 'true'
    ? { allowPublicKeyRetrieval: true }
    : {}),
  ...(env.DB_SSL === 'true'
    ? { ssl: { rejectUnauthorized: env.DB_SSL_REJECT_UNAUTHORIZED !== 'false' } }
    : {}),
}
export const db = mysql.createPool({
  ...config,
  connectionLimit: Number(env.DB_CONNECTION_LIMIT || 2),
  maxIdle: 1,
  idleTimeout: 60000,
})
db.pool.on('connection', (c) => c.query("SET time_zone='+00:00'"))
export type Row = Record<string, any>
export function queries(c: PoolConnection | typeof db) {
  async function rows<T = Row>(sql: string, args: any[] = []): Promise<T[]> {
    return (await c.execute(sql, args))[0] as T[]
  }
  async function one(sql: string, args: any[] = []): Promise<Row | undefined> {
    return (await rows(sql, args))[0]
  }
  async function run(sql: string, args: any[] = []) {
    return (await c.execute<mysql.ResultSetHeader>(sql, args))[0]
  }
  return { rows, one, run }
}
export const { one, rows, run } = queries(db)
export async function tx<T>(fn: (q: ReturnType<typeof queries>) => Promise<T>) {
  const c = await db.getConnection()
  try {
    await c.beginTransaction()
    const result = await fn(queries(c))
    await c.commit()
    return result
  } catch (err) {
    await c.rollback()
    throw err
  } finally {
    c.release()
  }
}
const settingCache = new Map<string, { value: any; exp: number }>()
export function clearSettingCache(name?: string) {
  if (name) settingCache.delete(name)
  else settingCache.clear()
}
export async function setting(name: string) {
  const hit = settingCache.get(name)
  if (hit && hit.exp > Date.now()) return hit.value
  const value = (await one('SELECT setting FROM platform_settings WHERE name=?', [name]))?.setting
  settingCache.set(name, { value, exp: Date.now() + 60000 })
  return value
}
export async function logAction(id: number, action: string, target = '') {
  await run('INSERT INTO user_activity_logs(user_id,action,target) VALUES(?,?,?)', [
    id,
    action,
    String(target).slice(0, 128),
  ])
}
