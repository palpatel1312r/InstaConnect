import { Router } from 'express'
import { z } from 'zod'
import { one, rows, run, tx, logAction, setting } from '../config/db.js'
import { ensure, handle, id, text, page } from '../middleware/core.js'
import {
  blocked,
  following,
  allowed,
  connected,
  person,
  profileJoin,
  userJoin,
  storyVisible,
} from '../services/access.js'
import { processFile, upload } from '../services/media.js'
import { notify, background, disconnect } from '../services/notify.js'
const r = Router()
export default r
const rel = (table: string, me: number) =>
  `EXISTS(SELECT 1 FROM ${table} x WHERE x.user_id=${me} AND x.target_id=u.id)`
const stats = (me: number) => `${following(me)} following,${rel('follow_requests', me)} requested,
 (SELECT COUNT(*) FROM follows a JOIN follows b ON a.target_id=b.user_id WHERE a.user_id=${me} AND b.target_id=u.id) mutual`
r.get('/directory', async (req, res) => {
  const me = req.uid,
    q = z.string().max(100).default('').parse(req.query.q)
  res.json(
    await rows(
      `SELECT ${person},${stats(me)},s.private FROM users u ${profileJoin} WHERE u.id<>? AND u.state='active' AND NOT ${blocked(me)}
 AND (u.username LIKE ? OR pr.full_name LIKE ?) ${req.query.suggest ? `AND NOT ${following(me)}` : ''}
 ORDER BY mutual DESC,u.verified DESC,u.id DESC LIMIT 24 OFFSET ${page(req.query.offset)}`,
      [me, q + '%', '%' + q + '%'],
    ),
  )
})
r.get('/settings', async (req, res) => {
  const lists: Record<string, unknown> = {}
  for (const table of ['blocks', 'muted_users', 'restricted_users', 'close_friends'])
    lists[table] = await rows(
      `SELECT ${person} FROM ${table} f ${userJoin('f.target_id')} WHERE f.user_id=?`,
      [req.uid],
    )
  res.json({ ...lists, guidelines: await setting('guidelines') })
})
r.put('/settings', async (req, res) => {
  const b = z
    .object({
      private: z.boolean(),
      messages: z.boolean(),
      social: z.boolean(),
      live: z.boolean(),
      email_news: z.boolean(),
    })
    .parse(req.body)
  await tx(async ({ run }) => {
    await run(
      'UPDATE user_settings SET private=?,messages=?,social=?,live=?,email_news=? WHERE user_id=?',
      [b.private, b.messages, b.social, b.live, b.email_news, req.uid],
    )
    if (!b.private) {
      await run(
        'INSERT IGNORE INTO follows(user_id,target_id) SELECT user_id,target_id FROM follow_requests WHERE target_id=?',
        [req.uid],
      )
      await run('DELETE FROM follow_requests WHERE target_id=?', [req.uid])
    }
  })
  res.json({ ok: true })
})
r.put('/profile', async (req, res) => {
  const b = z
    .object({
      username: handle,
      full_name: text(80),
      bio: z.string().max(240),
      website: z.union([
        z.literal(''),
        z
          .string()
          .url()
          .max(240)
          .regex(/^https?:\/\//),
      ]),
      kind: z.enum(['personal', 'creator', 'business']),
    })
    .parse(req.body)
  await tx(async ({ run }) => {
    await run('UPDATE users SET username=? WHERE id=?', [b.username, req.uid])
    await run('UPDATE user_profiles SET full_name=?,bio=?,website=?,kind=? WHERE user_id=?', [
      b.full_name,
      b.bio,
      b.website,
      b.kind,
      req.uid,
    ])
  })
  res.json({ ok: true })
})
r.post('/avatar', upload(), async (req, res) => {
  const { file } = await processFile((req.files as Express.Multer.File[])[0], 'avatar')
  await run('UPDATE user_profiles SET avatar=? WHERE user_id=?', [file, req.uid])
  res.json({ file })
})
r.get('/requests', async (req, res) => {
  res.json(
    await rows(
      `SELECT ${person} FROM follow_requests f ${userJoin('f.user_id')} WHERE f.target_id=? AND u.state='active' AND NOT ${blocked(req.uid)}`,
      [req.uid],
    ),
  )
})
r.get('/activity', async (req, res) => {
  res.json(
    await rows('SELECT * FROM user_activity_logs WHERE user_id=? ORDER BY id DESC LIMIT 100', [req.uid]),
  )
})
r.get('/:username', async (req, res) => {
  const me = req.uid
  const u = await one(
    `SELECT ${person},pr.bio,pr.website,s.private,${stats(me)},${allowed(me)} can_view,
 ${rel('muted_users', me)} muted,${rel('restricted_users', me)} restricted,${rel('close_friends', me)} close_friend,
 (SELECT COUNT(*) FROM follows WHERE target_id=u.id) followers_count,(SELECT COUNT(*) FROM follows WHERE user_id=u.id) following_count,
 (SELECT COUNT(*) FROM posts WHERE user_id=u.id AND deleted_at IS NULL AND removed=0 AND draft=0 AND publish_at<=NOW()) post_count,
 (SELECT body FROM notes WHERE user_id=u.id AND expires>NOW()) note
 FROM users u ${profileJoin} WHERE u.username=? AND u.state='active' AND NOT ${blocked(me)}`,
    [handle.parse(req.params.username)],
  )
  ensure(u)
  if (!u.can_view) delete u.note
  u.highlights = u.can_view
    ? await rows(
        `SELECT h.id,h.name,st.file,st.id story_id FROM story_highlights h JOIN story_highlight_items hi ON hi.highlight_id=h.id JOIN stories st ON hi.story_id=st.id ${userJoin('st.user_id')} WHERE h.user_id=? AND ${storyVisible(me)} ORDER BY hi.created_at DESC`,
        [u.id],
      )
    : []
  res.json(u)
})
r.get('/:id/:list', async (req, res) => {
  const me = req.uid,
    target = id.parse(req.params.id),
    list = z.enum(['followers', 'following', 'mutual']).parse(req.params.list)
  ensure(
    await one(`SELECT 1 FROM users u ${profileJoin} WHERE u.id=? AND ${allowed(me)}`, [target]),
    403,
  )
  const a = list === 'following'
  res.json(
    await rows(
      `SELECT ${person},${stats(me)} FROM follows f ${userJoin(a ? 'f.target_id' : 'f.user_id')} WHERE f.${a ? 'user_id' : 'target_id'}=? AND NOT ${blocked(me)} AND u.state='active' ${list === 'mutual' ? 'AND ' + following(me) : ''} ORDER BY f.created_at DESC LIMIT 50 OFFSET ${page(req.query.offset)}`,
      [target],
    ),
  )
})
r.route('/:id/:action').post(change).delete(change)
import type { Request, Response } from 'express'
async function change(req: Request, res: Response) {
  const me = req.uid,
    to = id.parse(req.params.id),
    add = req.method === 'POST',
    a = z
      .enum([
        'follow',
        'accept',
        'reject',
        'remove',
        'blocks',
        'muted_users',
        'restricted_users',
        'close_friends',
      ])
      .parse(req.params.action)
  ensure(me !== to, 400)
  if (a !== 'blocks') await connected(me, to)
  let kind = ''
  await tx(async ({ one, run }) => {
    const del = (table: string, x = me, y = to) =>
      run(`DELETE FROM ${table} WHERE user_id=? AND target_id=?`, [x, y])
    if (a === 'follow') {
      if (add) {
        const p = await one('SELECT private FROM user_settings WHERE user_id=? FOR UPDATE', [to])
        ensure(p)
        if (!(await one('SELECT 1 FROM follows WHERE user_id=? AND target_id=?', [me, to]))) {
          const result = await run(
            `INSERT IGNORE INTO ${p.private ? 'follow_requests' : 'follows'}(user_id,target_id) VALUES(?,?)`,
            [me, to],
          )
          if (result.affectedRows) kind = p.private ? 'requested to follow you' : 'followed you'
        }
      } else {
        await Promise.all([del('follows'), del('follow_requests')])
      }
    } else if (a === 'accept' || a === 'reject') {
      ensure((await del('follow_requests', to, me)).affectedRows)
      if (a === 'accept') {
        await run('INSERT IGNORE INTO follows(user_id,target_id) VALUES(?,?)', [to, me])
        kind = 'accepted your request'
      }
    } else if (a === 'remove') {
      await del('follows', to, me)
      await del('close_friends')
    } else if (!add) await del(a)
    else {
      if (a === 'blocks') {
        for (const table of ['follows', 'follow_requests', 'close_friends']) {
          await del(table)
          await del(table, to, me)
        }
        await run(
          'DELETE FROM notifications WHERE (user_id=? AND actor_id=?) OR (user_id=? AND actor_id=?)',
          [me, to, to, me],
        )
      }
      if (a === 'muted_users')
        await run(
          'INSERT INTO muted_users(user_id,target_id,stories_only) VALUES(?,?,?) ON DUPLICATE KEY UPDATE stories_only=VALUES(stories_only)',
          [me, to, !!req.body?.stories_only],
        )
      else await run(`INSERT IGNORE INTO ${a}(user_id,target_id) VALUES(?,?)`, [me, to])
    }
  })
  if (a === 'blocks' && add) {
    disconnect(to)
    disconnect(me)
  }
  if (kind) background(notify(to, me, kind, '/notifications'))
  await logAction(me, (add ? '' : 'Undo ') + a, String(to))
  res.json({ ok: true })
}
