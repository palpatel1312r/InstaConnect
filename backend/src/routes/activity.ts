import { Router } from 'express'
import { z } from 'zod'
import { rows, run } from '../config/db.js'
import { ensure, id, text, page, digest } from '../middleware/core.js'
import { blocked, userJoin } from '../services/access.js'
import { pushOn } from '../services/notify.js'
const r = Router()
export default r
r.get('/notifications', async (req, res) => {
  res.json(
    await rows(
      `SELECT n.*,u.username,pr.avatar FROM notifications n ${userJoin('n.actor_id')} WHERE n.user_id=? AND NOT ${blocked(req.uid)} AND u.state='active' ORDER BY n.id DESC LIMIT 60 OFFSET ${page(req.query.offset)}`,
      [req.uid],
    ),
  )
})
r.put('/notifications/read-all', async (req, res) => {
  await run('UPDATE notifications SET seen=1 WHERE user_id=?', [req.uid])
  res.json({ ok: true })
})
r.put('/notifications/:id/read', async (req, res) => {
  await run('UPDATE notifications SET seen=1 WHERE id=? AND user_id=?', [
    id.parse(req.params.id),
    req.uid,
  ])
  res.json({ ok: true })
})
r.delete('/notifications/:id', async (req, res) => {
  await run('DELETE FROM notifications WHERE id=? AND user_id=?', [id.parse(req.params.id), req.uid])
  res.json({ ok: true })
})
r.post('/push', async (req, res) => {
  ensure(pushOn, 503)
  const sub = z
    .object({
      endpoint: z.string().url().max(1500),
      keys: z.object({ auth: text(200), p256dh: text(200) }),
    })
    .parse(req.body)
  const url = new URL(sub.endpoint)
  ensure(
    url.protocol === 'https:' &&
      !url.port &&
      !url.username &&
      !url.password &&
      /^(fcm\.googleapis\.com|([a-z0-9-]+\.)*push\.services\.mozilla\.com|([a-z0-9-]+\.)*notify\.windows\.com|([a-z0-9-]+\.)*push\.apple\.com)$/.test(
        url.hostname,
      ),
    400,
    'Push provider unsupported',
  )
  await run(
    'INSERT INTO push_subscriptions(user_id,endpoint_hash,subscription) VALUES(?,?,?) ON DUPLICATE KEY UPDATE user_id=VALUES(user_id),subscription=VALUES(subscription)',
    [req.uid, digest(sub.endpoint), JSON.stringify(sub)],
  )
  res.json({ ok: true })
})
r.delete('/push', async (req, res) => {
  await run('DELETE FROM push_subscriptions WHERE user_id=?', [req.uid])
  res.json({ ok: true })
})
r.post('/reports', async (req, res) => {
  const b = z
    .object({
      kind: z.enum(['post', 'user', 'story', 'comment', 'reel', 'live']),
      target_id: id,
      reason: text(500),
    })
    .parse(req.body)
  await run('INSERT INTO reports(user_id,kind,target_id,reason) VALUES(?,?,?,?)', [
    req.uid,
    b.kind,
    b.target_id,
    b.reason,
  ])
  res.json({ ok: true })
})
