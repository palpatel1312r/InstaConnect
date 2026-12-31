import { OAuth2Client } from 'google-auth-library'
import { env } from '../config/db.js'

const clientId = env.GOOGLE_DRIVE_CLIENT_ID
const clientSecret = env.GOOGLE_DRIVE_CLIENT_SECRET
const refreshToken = env.GOOGLE_DRIVE_REFRESH_TOKEN
const folderId = env.GOOGLE_DRIVE_FOLDER_ID

export const driveEnabled = !!(clientId && clientSecret && refreshToken)

const oauth = driveEnabled ? new OAuth2Client(clientId, clientSecret) : null
if (oauth && refreshToken) oauth.setCredentials({ refresh_token: refreshToken })

const idCache = new Map<string, string>()

async function authHeader() {
  if (!oauth) throw new Error('Google Drive is not configured')
  const { token } = await oauth.getAccessToken()
  if (!token) throw new Error('Failed to obtain Google Drive access token')
  return { Authorization: `Bearer ${token}` }
}

export async function driveFind(name: string): Promise<string | null> {
  const cached = idCache.get(name)
  if (cached) return cached
  const headers = await authHeader()
  const safeName = name.replace(/'/g, "\\'")
  const parts = [`name = '${safeName}'`, 'trashed = false']
  if (folderId) parts.push(`'${folderId.replace(/'/g, "\\'")}' in parents`)
  const q = encodeURIComponent(parts.join(' and '))
  const r = await fetch(`https://www.googleapis.com/drive/v3/files?q=${q}&fields=files(id)&pageSize=1`, {
    headers,
  })
  if (!r.ok) return null
  const data = (await r.json()) as { files?: { id: string }[] }
  const id = data.files?.[0]?.id || null
  if (id) idCache.set(name, id)
  return id
}

export async function driveUpload(name: string, body: Buffer, contentType: string) {
  const headers = await authHeader()
  const boundary = 'instaconnect_' + Math.random().toString(36).slice(2)
  const meta: Record<string, any> = { name }
  if (folderId) meta.parents = [folderId]

  const preamble = Buffer.from(
    `--${boundary}\r\n` +
      'Content-Type: application/json; charset=UTF-8\r\n\r\n' +
      JSON.stringify(meta) +
      `\r\n--${boundary}\r\n` +
      `Content-Type: ${contentType}\r\n\r\n`,
  )
  const closing = Buffer.from(`\r\n--${boundary}--`)
  const payload = Buffer.concat([preamble, body, closing])

  const r = await fetch(
    'https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id',
    {
      method: 'POST',
      headers: {
        ...headers,
        'Content-Type': `multipart/related; boundary=${boundary}`,
        'Content-Length': String(payload.length),
      },
      body: payload,
    },
  )
  if (!r.ok) {
    const errText = await r.text().catch(() => '')
    throw new Error(`Google Drive upload failed (${r.status}): ${errText}`)
  }
  const data = (await r.json()) as { id: string }
  if (data.id) idCache.set(name, data.id)
  return data.id
}

export async function driveStream(name: string, range?: string) {
  const id = await driveFind(name)
  if (!id) return null
  const headers: Record<string, string> = await authHeader()
  if (range) headers.Range = range
  const r = await fetch(`https://www.googleapis.com/drive/v3/files/${id}?alt=media`, { headers })
  if (!r.ok) {
    if (r.status === 404) {
      idCache.delete(name)
      return null
    }
    throw new Error(`Google Drive download failed (${r.status})`)
  }
  return {
    status: r.status,
    body: r.body,
    contentRange: r.headers.get('content-range'),
    contentLength: r.headers.get('content-length'),
  }
}

export async function driveRead(name: string): Promise<Buffer | null> {
  const res = await driveStream(name)
  if (!res || !res.body) return null
  const chunks: Uint8Array[] = []
  const reader = res.body.getReader()
  while (true) {
    const { done, value } = await reader.read()
    if (done) break
    if (value) chunks.push(value)
  }
  return Buffer.concat(chunks)
}
