import { env, origin, one, rows, run, setting, log, production } from '../config/db.js'
import { digest, random } from '../middleware/core.js'
import type { Server } from 'socket.io'
import nodemailer from 'nodemailer'
import push from 'web-push'
export let io: Server
export function bind(server: Server) {
  io = server
}
export const room = (uid: number) => 'user:' + uid
export function disconnect(uid: number) {
  io?.in(room(uid)).disconnectSockets(true)
}
export function signal(uid: number, type: string, data: any = {}) {
  io?.to(room(uid)).emit(type, data)
}
const transport = env.SMTP_URL
  ? nodemailer.createTransport({
      url: env.SMTP_URL,
      connectionTimeout: 10000,
      greetingTimeout: 10000,
      socketTimeout: 15000,
    })
  : null
export const pushOn = !!(env.VAPID_PUBLIC && env.VAPID_PRIVATE)
if (pushOn) push.setVapidDetails(env.VAPID_CONTACT!, env.VAPID_PUBLIC!, env.VAPID_PRIVATE!)
export async function mail(to: string, subject: string, body: string) {
  if ((await setting('email')) === 'off') return
  if (env.BREVO_API_KEY) {
    const match = (env.MAIL_FROM || '').match(/^(.*)<([^>]+)>$/)
    const sender = match
      ? { name: match[1].trim() || 'InstaConnect', email: match[2].trim() }
      : { name: 'InstaConnect', email: env.MAIL_FROM || 'palpatel1312r@gmail.com' }
    const r = await fetch('https://api.brevo.com/v3/smtp/email', {
      method: 'POST',
      headers: {
        'api-key': env.BREVO_API_KEY,
        'Content-Type': 'application/json',
        accept: 'application/json',
      },
      body: JSON.stringify({
        sender,
        to: [{ email: to }],
        subject,
        textContent: body,
      }),
    })
    if (!r.ok) {
      log.error({ status: r.status, body: await r.text().catch(() => '') }, 'Brevo mail failed')
    }
    return
  }
  if (transport) await transport.sendMail({ from: env.MAIL_FROM, to, subject, text: body })
  else if (!production) console.log('Local mail:', subject, body)
}
export async function tokenMail(uid: number, email: string, purpose: 'verify' | 'reset') {
  const token = random()
  await run(
    'INSERT INTO tokens(user_id,token_hash,purpose,expires) VALUES(?,?,?,NOW()+INTERVAL 30 MINUTE)',
    [uid, digest(token), purpose],
  )
  await mail(
    email,
    purpose === 'reset' ? 'Reset your password' : 'Verify your email',
    origin + '/#' + purpose + '=' + token,
  )
}
export async function notify(
  uid: number,
  actor: number,
  kind: string,
  link: string,
  detail = '',
  channel: 'messages' | 'live' | 'social' = 'social',
) {
  if (!uid || uid === actor) return
  const u = await one(
    `SELECT email,email_news FROM user_settings JOIN users ON users.id=user_id WHERE user_id=? AND ${channel}=1 AND state='active'
 AND NOT EXISTS(SELECT 1 FROM blocks WHERE (user_id=? AND target_id=?) OR (user_id=? AND target_id=?))
 AND NOT EXISTS(SELECT 1 FROM restricted_users WHERE user_id=? AND target_id=?)
 AND NOT EXISTS(SELECT 1 FROM muted_users WHERE user_id=? AND target_id=? AND stories_only=0)`,
    [uid, uid, actor, actor, uid, uid, actor, uid, actor],
  )
  if (!u || (await setting('notifications')) === 'off') return
  await run('INSERT INTO notifications(user_id,actor_id,kind,link,detail) VALUES(?,?,?,?,?)', [
    uid,
    actor,
    kind,
    link,
    detail.slice(0, 240),
  ])
  signal(uid, 'notification')
  if (u.email_news)
    void mail(u.email, 'New activity on InstaConnect', origin + link).catch(() =>
      log.warn('Email delivery failed'),
    )
  if (pushOn)
    for (const s of await rows('SELECT id,subscription FROM push_subscriptions WHERE user_id=?', [
      uid,
    ])) {
      void push.sendNotification(s.subscription, JSON.stringify({ link })).catch((err) => {
        if ([404, 410].includes(err.statusCode))
          void run('DELETE FROM push_subscriptions WHERE id=?', [s.id])
        else log.warn('Push delivery failed')
      })
    }
}
export const background = (promise: Promise<unknown>) => {
  void promise.catch((e) => log.warn({ code: e.code }, 'Background task failed'))
}
