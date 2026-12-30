import { rows, type Row } from '../config/db.js'
// Cache the public taxonomy only. Viewer-specific query results are never shared.
type Cache = {
  get: (key: string) => Promise<string | null>
  setEx: (key: string, seconds: number, value: string) => Promise<unknown>
  del: (key: string) => Promise<unknown>
}
let redis: Cache | undefined
export function registerCatalog(client: Cache) {
  redis = client
}
const key = 'instaconnect:categories:v1'
export async function categories(): Promise<Row[]> {
  const cached = await redis?.get(key).catch(() => null)
  if (cached) return JSON.parse(cached)
  const list = await rows('SELECT * FROM categories ORDER BY name')
  await redis?.setEx(key, 300, JSON.stringify(list)).catch(() => {})
  return list
}
export async function clearCatalog() {
  await redis?.del(key).catch(() => {})
}
