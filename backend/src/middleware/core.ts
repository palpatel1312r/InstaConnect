import { z } from 'zod'
import { one, run, env, production, origin, log } from '../config/db.js'
import type { Request, Response, NextFunction, ErrorRequestHandler } from 'express'
import jwt from 'jsonwebtoken'
import { createHash, randomBytes, createCipheriv, createDecipheriv } from 'node:crypto'
import { MulterError } from 'multer'
export const id = z.coerce.number().int().positive().safe()
export const text = (n: number) => z.string().trim().min(1).max(n)
export const handle = z
  .string()
  .trim()
  .toLowerCase()
  .regex(/^[a-z0-9_]{3,30}$/, 'Use 3–30 letters, numbers or underscores')
  .refine((v) => !['settings', 'directory', 'activity', 'requests'].includes(v), 'Reserved username')
export const password = z
  .string()
  .min(10)
  .refine((x) => x.trim().length >= 10, 'Use at least ten non-padding characters')
  .refine((x) => Buffer.byteLength(x) <= 72, 'Max 72 bytes')
export const page = (v: unknown) => z.coerce.number().int().min(0).max(1000000).default(0).parse(v)
export const secret = env.JWT_SECRET!,
  key = Buffer.from(env.DATA_KEY || '', 'hex')
if (!secret || secret.length < 40 || key.length !== 32 || (production && !origin.startsWith('https://')))
  throw Error('Run npm run setup and check secrets and WEB_ORIGIN')
export const random = () => randomBytes(32).toString('hex')
export const digest = (x: string) => createHash('sha256').update(x).digest('hex')
export function seal(x: string) {
  const iv = randomBytes(12),
    c = createCipheriv('aes-256-gcm', key, iv)
  const data = Buffer.concat([c.update(x), c.final()])
  return Buffer.concat([iv, c.getAuthTag(), data]).toString('base64')
}
export function open(x: string) {
  const b = Buffer.from(x, 'base64'),
    d = createDecipheriv('aes-256-gcm', key, b.subarray(0, 12))
  d.setAuthTag(b.subarray(12, 28))
  return Buffer.concat([d.update(b.subarray(28)), d.final()]).toString()
}
export function ensure(ok: unknown, status = 404, message = 'Unavailable'): asserts ok {
  if (!ok) throw Object.assign(new Error(message), { http: status })
}
declare global {
  namespace Express {
    interface Request {
      uid: number
      sid: number
      role?: string
    }
  }
}
export const cookie = { httpOnly: true, secure: production, sameSite: 'lax' as const, path: '/' }
export function issue(res: Response, uid: number, sid: number, refresh: string) {
  const access = jwt.sign({ uid, sid }, secret, { issuer: 'instaconnect', expiresIn: '15m' })
  res
    .cookie('access', access, { ...cookie, maxAge: 900000 })
    .cookie('refresh', refresh, { ...cookie, path: '/api/auth', maxAge: 30 * 86400000 })
}
export function verify(token: string) {
  try {
    return jwt.verify(token, secret, { algorithms: ['HS256'], issuer: 'instaconnect' }) as {
      uid: number
      sid: number
      exp: number
    }
  } catch {
    throw Object.assign(new Error('Sign in again'), { http: 401 })
  }
}
export async function active(uid: number, sid: number) {
  const s = await one(
    "SELECT a.role FROM users u JOIN user_sessions s ON s.user_id=u.id LEFT JOIN admin_users a ON a.user_id=u.id WHERE s.id=? AND u.id=? AND u.state='active' AND s.revoked IS NULL AND s.expires>NOW()",
    [sid, uid],
  )
  ensure(s, 401, 'Session expired')
  return s.role
}
export async function auth(req: Request, res: Response, next: NextFunction) {
  const { uid, sid } = verify(req.cookies.access)
  req.role = await active(uid, sid)
  req.uid = uid
  req.sid = sid
  await run(
    'UPDATE users SET last_active=NOW() WHERE id=? AND (last_active IS NULL OR last_active<NOW()-INTERVAL 1 MINUTE)',
    [uid],
  )
  next()
}
export const errors: ErrorRequestHandler = (err, req, res, next) => {
  if (res.headersSent) return next(err)
  const status =
    err instanceof z.ZodError
      ? 400
      : err instanceof MulterError
        ? 413
        : err.code === 'ER_DUP_ENTRY'
          ? 409
          : err.code === 'ER_NO_REFERENCED_ROW_2'
            ? 400
            : err.http || err.status || 500
  if (status >= 500)
    log.error(
      { code: err.code, path: req.path, stack: String(err.stack).split('\n').slice(1, 5) },
      'Request failed',
    )
  res
    .status(status)
    .json({
      error:
        err instanceof z.ZodError
          ? [err.issues[0].path.join('.'), err.issues[0].message].filter(Boolean).join(': ')
          : err.http
            ? err.message
            : status === 409
              ? 'Already in use'
              : status === 413
                ? 'Upload too large'
                : status >= 500
                  ? 'Server error'
                  : 'Invalid request',
    })
}
