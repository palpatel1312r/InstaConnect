import { Router, type Request, type Response } from 'express'
import { rateLimit } from 'express-rate-limit'
import { z } from 'zod'
import bcrypt from 'bcryptjs'
import { OAuth2Client } from 'google-auth-library'
import { Secret, TOTP } from 'otpauth'
import { env, one, rows, run, tx, setting, logAction, type Row } from '../config/db.js'
import {
  auth,
  ensure,
  handle,
  password,
  id,
  text,
  random,
  digest,
  issue,
  cookie,
  seal,
  open,
} from '../middleware/core.js'
import { randomInt } from 'node:crypto'
import { pushOn, background, tokenMail, mail, disconnect, io } from '../services/notify.js'
const r = Router()
export default r
const availableLimit = rateLimit({
  windowMs: 60000,
  limit: 60,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many username checks, please wait a moment.' },
})
const loginLimit = rateLimit({
  windowMs: 15 * 60000,
  limit: 30,
  skipSuccessfulRequests: true,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many sign-in attempts, please wait a few minutes and try again.' },
})
const limited = rateLimit({
  windowMs: 15 * 60000,
  limit: 50,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many requests, please wait a few minutes and try again.' },
})
const email = z.string().trim().toLowerCase().email().max(254)
const totp = (name: string, secret: string) =>
  new TOTP({ issuer: 'InstaConnect', label: name, secret: Secret.fromBase32(secret) })
function checkCode(u: Row, code: unknown) {
  if (u.totp)
    ensure(
      typeof code === 'string' &&
        totp(u.username, open(u.totp)).validate({ token: code, window: 1 }) !== null,
      403,
      'Enter your authenticator code',
    )
}
async function session(req: Request, res: Response, u: Row) {
  ensure(u.state !== 'suspended', 403, 'Account suspended')
  checkCode(u, req.body.code)
  const refresh = random()
  const sid = await tx(async ({ run }) => {
    await run("UPDATE users SET state='active',last_active=NOW() WHERE id=?", [u.id])
    const device = await run('INSERT INTO user_devices(user_id,agent,ip) VALUES(?,?,?)', [
      u.id,
      (req.get('user-agent') || 'Browser').slice(0, 256),
      req.ip || '',
    ])
    return (
      await run(
        'INSERT INTO user_sessions(user_id,device_id,token_hash,expires) VALUES(?,?,?,NOW()+INTERVAL 30 DAY)',
        [u.id, device.insertId, digest(refresh)],
      )
    ).insertId
  })
  await logAction(u.id, 'Signed in')
  issue(res, u.id, sid, refresh)
  res.json({ id: u.id })
}
export async function newUser(
  username: string,
  name: string,
  email: string,
  hash: string | null,
  google: string | null = null,
) {
  return tx(async ({ run }) => {
    const { insertId: uid } = await run(
      'INSERT INTO users(username,email,password_hash,google_id,email_verified) VALUES(?,?,?,?,?)',
      [username, email, hash, google, !!google],
    )
    await run('INSERT INTO user_profiles(user_id,full_name) VALUES(?,?)', [uid, name])
    await run('INSERT INTO user_settings(user_id) VALUES(?)', [uid])
    return uid
  })
}
r.get('/config', async (req, res) => {
  res.json({
    google: env.GOOGLE_CLIENT_ID || null,
    push: pushOn ? env.VAPID_PUBLIC : null,
    registration: (await setting('registration')) === 'on',
  })
})
r.get('/available', availableLimit, async (req, res) => {
  res.json({
    available: !(await one('SELECT id FROM users WHERE username=?', [handle.parse(req.query.username)])),
  })
})
r.post('/register', limited, async (req, res) => {
  const b = z.object({ username: handle, email, password, full_name: text(80) }).parse(req.body)
  const [reg, pwHash] = await Promise.all([setting('registration'), bcrypt.hash(b.password, 10)])
  ensure(reg === 'on', 403, 'Registration closed')
  const uid = await newUser(b.username, b.full_name, b.email, pwHash)
  background(tokenMail(uid, b.email, 'verify'))
  await session(req, res, { id: uid })
})
r.post('/login', loginLimit, async (req, res) => {
  const b = z.object({ login: text(254), password: text(128) }).parse(req.body)
  const u = await one('SELECT * FROM users WHERE email=? OR username=?', [b.login, b.login])
  ensure(
    u?.password_hash && (await bcrypt.compare(req.body.password, u.password_hash)),
    401,
    'Incorrect login or password',
  )
  await session(req, res, u)
})
r.post('/google', loginLimit, async (req, res) => {
  ensure(env.GOOGLE_CLIENT_ID, 503, 'Google sign-in disabled')
  const ticket = await new OAuth2Client(env.GOOGLE_CLIENT_ID)
    .verifyIdToken({ idToken: text(5000).parse(req.body.credential), audience: env.GOOGLE_CLIENT_ID })
    .catch(() => null)
  const g = ticket?.getPayload()
  ensure(g?.email_verified && g.email, 401)
  let u = await one('SELECT * FROM users WHERE google_id=?', [g.sub])
  if (!u) {
    const byEmail = await one('SELECT * FROM users WHERE email=?', [g.email])
    if (byEmail) {
      await run('UPDATE users SET google_id=?, email_verified=1 WHERE id=?', [g.sub, byEmail.id])
      u = { ...byEmail, google_id: g.sub }
    } else {
      ensure(
        req.body.mode !== 'login',
        404,
        'No account found with this Google email. Please create an account first.',
      )
      ensure((await setting('registration')) === 'on', 403)
      const raw = String(req.body.username || '').trim()
      if (!raw) {
        const base = String(g.name || g.email.split('@')[0] || 'member')
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, '_')
          .replace(/^_+|_+$/g, '')
          .slice(0, 24)
        const suggestion = base.length >= 3 ? base : 'member_' + random().slice(0, 6)
        res.json({
          chooseUsername: true,
          suggestion,
          name: (g.name || 'Member').slice(0, 80),
          email: g.email,
        })
        return
      }
      const chosen = handle.parse(raw)
      const rawPw = typeof req.body.password === 'string' ? req.body.password : ''
      const pwHash = rawPw ? await bcrypt.hash(password.parse(rawPw), 10) : null
      u = {
        id: await newUser(chosen, (g.name || 'Member').slice(0, 80), g.email, pwHash, g.sub),
      }
    }
  }
  await session(req, res, u)
})
r.post('/refresh', async (req, res) => {
  const token = random()
  const s = await tx(async ({ one, run }) => {
    const row = await one(
      "SELECT s.id,s.user_id FROM user_sessions s JOIN users u ON u.id=s.user_id WHERE s.token_hash=? AND s.revoked IS NULL AND s.expires>NOW() AND u.state='active' FOR UPDATE",
      [digest(req.cookies.refresh || '')],
    )
    ensure(row, 401, 'Sign in again')
    await run('UPDATE user_sessions SET token_hash=? WHERE id=?', [digest(token), row.id])
    return row
  })
  issue(res, s.user_id, s.id, token)
  res.json({ ok: true })
})
r.post('/logout', async (req, res) => {
  const tokenHash = digest(req.cookies.refresh || '')
  const session = await one('SELECT id FROM user_sessions WHERE token_hash=?', [tokenHash])
  await run('UPDATE user_sessions SET revoked=NOW() WHERE token_hash=?', [tokenHash])
  if (session) io?.in('session:' + session.id).disconnectSockets(true)
  res
    .clearCookie('access', cookie)
    .clearCookie('refresh', { ...cookie, path: '/api/auth' })
    .json({ ok: true })
})
r.post('/forgot-password', limited, async (req, res) => {
  const u = await one('SELECT id,email FROM users WHERE email=?', [email.parse(req.body.email)])
  if (u) background(tokenMail(u.id, u.email, 'reset'))
  res.json({ ok: true })
})
r.post(['/verify', '/reset-password'], limited, async (req, res) => {
  const reset = req.path === '/reset-password'
  const hash = reset ? await bcrypt.hash(password.parse(req.body.password), 10) : null
  const uid = await tx(async ({ one, run }) => {
    const purpose = reset ? 'reset' : 'verify'
    const t = await one(
      'SELECT user_id FROM tokens WHERE token_hash=? AND purpose=? AND expires>NOW() FOR UPDATE',
      [digest(text(100).parse(req.body.token)), purpose],
    )
    ensure(t, 400, 'Link expired or invalid')
    if (reset) {
      await run('UPDATE users SET password_hash=? WHERE id=?', [hash, t.user_id])
      await run('UPDATE user_sessions SET revoked=NOW() WHERE user_id=?', [t.user_id])
    } else await run('UPDATE users SET email_verified=1 WHERE id=?', [t.user_id])
    await run('DELETE FROM tokens WHERE user_id=? AND purpose=?', [t.user_id, purpose])
    return t.user_id
  })
  if (reset) disconnect(uid)
  res.json({ ok: true })
})
r.use(auth)
r.get('/me', async (req, res) => {
  res.json({
    ...(await one(
      'SELECT u.id,u.username,u.email,u.email_verified,u.verified,u.totp IS NOT NULL two_factor,p.*,s.* FROM users u JOIN user_profiles p ON p.user_id=u.id JOIN user_settings s ON s.user_id=u.id WHERE u.id=?',
      [req.uid],
    )),
    role: req.role,
    sid: req.sid,
  })
})
r.post('/resend', limited, async (req, res) => {
  const u = await one('SELECT email FROM users WHERE id=?', [req.uid])
  background(tokenMail(req.uid, u!.email, 'verify'))
  res.json({ ok: true })
})
r.get('/sessions', async (req, res) => {
  res.json(
    await rows(
      'SELECT s.id,d.agent,d.ip,s.created_at FROM user_sessions s JOIN user_devices d ON s.device_id=d.id WHERE s.user_id=? AND s.revoked IS NULL AND s.expires>NOW() ORDER BY s.id DESC',
      [req.uid],
    ),
  )
})
r.delete('/sessions/:id', async (req, res) => {
  await run('UPDATE user_sessions SET revoked=NOW() WHERE user_id=? AND id=?', [
    req.uid,
    id.parse(req.params.id),
  ])
  disconnect(req.uid)
  res.json({ ok: true })
})
r.post('/delete/otp', limited, async (req, res) => {
  ensure(env.BREVO_API_KEY || env.SMTP_URL, 503, 'Email service is not configured yet')
  const u = await one('SELECT email,username FROM users WHERE id=?', [req.uid])
  ensure(u?.email, 404)
  const otp = String(randomInt(100000, 1000000))
  await run("DELETE FROM tokens WHERE user_id=? AND purpose='delete'", [req.uid])
  await run(
    "INSERT INTO tokens(user_id,token_hash,purpose,expires) VALUES(?,?,'delete',NOW()+INTERVAL 10 MINUTE)",
    [req.uid, digest(req.uid + ':' + otp)],
  )
  background(
    mail(
      u.email,
      'Your InstaConnect account deletion OTP',
      `Hi @${u.username},\n\nYour 6-digit OTP to permanently delete your InstaConnect account is:\n\n${otp}\n\nThis code expires in 10 minutes. If you did not request this, you can safely ignore this email.`,
    ),
  )
  res.json({ ok: true })
})
r.post('/delete/confirm', limited, async (req, res) => {
  const otp = z.string().trim().regex(/^\d{6}$/, 'Enter the 6-digit OTP').parse(req.body.otp)
  const hash = digest(req.uid + ':' + otp)
  await tx(async ({ one, run }) => {
    const t = await one(
      "SELECT user_id FROM tokens WHERE user_id=? AND token_hash=? AND purpose='delete' AND expires>NOW() FOR UPDATE",
      [req.uid, hash],
    )
    ensure(t, 400, 'Invalid or expired OTP')
    await run("DELETE FROM tokens WHERE user_id=? AND purpose='delete'", [req.uid])
    await run('DELETE FROM users WHERE id=?', [req.uid])
  })
  disconnect(req.uid)
  res
    .clearCookie('access', cookie)
    .clearCookie('refresh', { ...cookie, path: '/api/auth' })
    .json({ ok: true })
})
r.post('/security/:action', limited, async (req, res) => {
  const u = await one('SELECT * FROM users WHERE id=?', [req.uid])
  ensure(u?.password_hash, 400, 'Set a password via password reset first')
  ensure(
    await bcrypt.compare(z.string().min(1).max(128).parse(req.body.current), u.password_hash),
    403,
    'Incorrect password',
  )
  checkCode(u, req.body.code)
  const a = z
    .enum(['change', 'setup', 'enable', 'disable', 'deactivate', 'delete'])
    .parse(req.params.action)
  if (a === 'setup') {
    ensure(!u.totp, 409)
    const s = new Secret().base32
    await run('UPDATE users SET pending_totp=? WHERE id=?', [seal(s), u.id])
    res.json({ uri: totp(u.username, s).toString(), secret: s })
    return
  }
  if (a === 'enable') {
    ensure(!u.totp && u.pending_totp, 400)
    checkCode({ ...u, totp: u.pending_totp }, req.body.code)
    await run('UPDATE users SET totp=pending_totp,pending_totp=NULL WHERE id=?', [u.id])
  }
  if (a === 'disable') await run('UPDATE users SET totp=NULL,pending_totp=NULL WHERE id=?', [u.id])
  if (a === 'change')
    await run('UPDATE users SET password_hash=? WHERE id=?', [
      await bcrypt.hash(password.parse(req.body.password), 10),
      u.id,
    ])
  if (a === 'deactivate') await run("UPDATE users SET state='inactive' WHERE id=?", [u.id])
  if (a === 'delete') await run('DELETE FROM users WHERE id=?', [u.id])
  else {
    await run('UPDATE user_sessions SET revoked=NOW() WHERE user_id=? AND (id<>? OR ?=1)', [
      u.id,
      req.sid,
      a === 'deactivate',
    ])
    await logAction(u.id, a)
  }
  disconnect(u.id)
  res.json({ ok: true })
})
